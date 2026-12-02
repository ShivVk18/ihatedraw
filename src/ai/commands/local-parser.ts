import type { CanvasCommand, TargetQuery } from "./schema";

const ORDINALS: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
};

function parseTargetPhrase(phrase: string, hasSelection: boolean): TargetQuery {
  const p = phrase.toLowerCase().trim();
  if (
    !p ||
    /^(this|that|it|selected|selection|these)(\s+(box|shape|node|element|item|boxes|shapes|nodes|elements))?$/.test(p)
  ) {
    return { kind: "selection" };
  }

  if (p.includes("group")) {
    return { kind: "by_group" };
  }

  // Ordinal + type: "the second connector"
  for (const [word, ord] of Object.entries(ORDINALS)) {
    if (p.includes(word)) {
      const elType = p.includes("connector") || p.includes("arrow")
        ? "connector"
        : p.includes("box") || p.includes("rect")
          ? "rectangle"
          : p.includes("circle") || p.includes("ellipse")
            ? "ellipse"
            : undefined;
      return { kind: "by_ordinal", ordinal: ord, elementType: elType };
    }
  }

  // Spatial: "box on the left" / "leftmost node"
  if (p.includes("left")) return { kind: "by_spatial", spatial: "left", elementType: p.includes("box") ? "rectangle" : undefined };
  if (p.includes("right")) return { kind: "by_spatial", spatial: "right", elementType: p.includes("box") ? "rectangle" : undefined };
  if (p.includes("top")) return { kind: "by_spatial", spatial: "top" };
  if (p.includes("bottom")) return { kind: "by_spatial", spatial: "bottom" };

  // Color + shapes: "all red shapes"
  const colorMatch = p.match(/\b(red|blue|green|yellow|black|grey|gray)\b/);
  if (colorMatch) {
    return {
      kind: "by_color",
      color: colorMatch[1],
      elementType: p.includes("shape") ? "shape" : undefined,
    };
  }

  // Named object: strip filler words
  const cleaned = phrase
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s+(node|box|shape|element|card|service)$/i, "")
    .trim();
  if (cleaned) {
    return { kind: "by_name", name: cleaned };
  }

  return hasSelection ? { kind: "selection" } : { kind: "all" };
}

const FILL_COLOR_MAP: Record<string, string> = {
  green: "#E5F1EC",
  success: "#E5F1EC",
  teal: "#E5F1EC",
  red: "#FCE9E5",
  error: "#FCE9E5",
  coral: "#FCE9E5",
  failure: "#FCE9E5",
  yellow: "#FFF1D6",
  amber: "#FFF1D6",
  warning: "#FFF1D6",
  decision: "#FFF1D6",
  blue: "#E6EEF5",
  white: "#FFFFFF",
  grey: "#F4F2EC",
  gray: "#F4F2EC",
};

/**
 * Classifies whether a user utterance is a canvas editing/control command
 * vs. a brand-new diagram generation request.
 */
export function classifyPromptIntent(input: string): "EDIT_COMMAND" | "CREATE_DIAGRAM" {
  const low = input.trim().toLowerCase();
  if (
    /^(undo|redo|revert|go back|restore|rename|move|resize|rotate|align|distribute|delete|remove|erase|clear|duplicate|group|connect)\b/i.test(
      low,
    ) ||
    /^(change|set|make|update)\s+.+\b(color|fill|style|background|stroke|opacity|font|green|red|blue|yellow|amber|success|error|horizontal|vertical|same size)\b/i.test(
      low,
    ) ||
    /^add\s+.+\s+between\s+.+\s+and\s+.+/i.test(low)
  ) {
    return "EDIT_COMMAND";
  }
  return "CREATE_DIAGRAM";
}

/**
 * Deterministic local parser for instant command execution without LLM latency.
 * Returns null if the utterance is a complex diagram/creative prompt requiring the LLM.
 */
export function parseDeterministicCommand(
  input: string,
  hasSelection: boolean,
): CanvasCommand | null {
  const fullRaw = input.trim().replace(/[.!?]+$/, "").trim();
  // Use the primary clause/sentence when users append safety constraints like ". Do not regenerate..."
  const raw = (fullRaw.split(/[.!?]+\s+/)[0] ?? fullRaw).trim();
  const low = raw.toLowerCase();

  // 1. History commands
  if (/^(undo|undo that|go back( one step)?|revert)$/i.test(low)) {
    return { type: "undo" };
  }
  if (/^(undo last( generated)? diagram|undo ai)$/i.test(low)) {
    return { type: "undo_last_ai" };
  }
  if (/^(redo|redo that)$/i.test(low)) {
    return { type: "redo" };
  }
  if (/^(restore previous( state| version)?|bring back( the)? previous version)$/i.test(low)) {
    return { type: "restore_previous" };
  }

  // 2. Clear canvas (requires confirmation)
  if (/^(clear( the)?( entire)? canvas|erase everything|delete everything|reset canvas)$/i.test(low)) {
    return { type: "clear_canvas", confirmed: false };
  }

  // 3. Remove all connectors / arrows
  if (/^(remove|delete|get rid of|erase)\s+(all\s+)?(the\s+)?(arrows|connectors|lines)$/i.test(low)) {
    return { type: "delete_connectors" };
  }

  // 4. Delete group
  if (/^(remove|delete|erase)\s+(this\s+|the\s+)?group$/i.test(low)) {
    return { type: "delete_group", target: { kind: "by_group" }, confirmed: false };
  }

  // 5. Delete / erase specific or selected object
  const delMatch = raw.match(/^(?:delete|remove|erase|get rid of)\s+(.+)$/i);
  if (delMatch) {
    const targetPhrase = delMatch[1].trim();
    const reconnect = /reconnect/i.test(raw);
    const cleanPhrase = targetPhrase.replace(/\s+and\s+reconnect.*$/i, "").trim();
    return {
      type: "delete_elements",
      target: parseTargetPhrase(cleanPhrase, hasSelection),
      reconnectEdges: reconnect,
    };
  }

  // 6. Creation & insertion
  const betweenMatch = raw.match(
    /^(?:add|insert|create)\s+(?:a\s+|an\s+)?(.+?)\s+(?:node\s+)?between\s+(.+?)\s+and\s+(.+?)$/i,
  );
  if (betweenMatch) {
    return {
      type: "insert_node_between",
      label: betweenMatch[1].replace(/^["']|["']$/g, "").trim(),
      from: parseTargetPhrase(betweenMatch[2], false),
      to: parseTargetPhrase(betweenMatch[3], false),
    };
  }

  if (/^(create|add|draw)\s+(a\s+)?rectangle(\s+called\s+.+)?$/i.test(low)) {
    const lbl = raw.match(/called\s+["']?(.+?)["']?$/i)?.[1];
    return { type: "create_shape", shape: "rectangle", label: lbl };
  }
  if (/^(create|add|draw)\s+(a\s+)?(circle|ellipse)(\s+called\s+.+)?$/i.test(low)) {
    const lbl = raw.match(/called\s+["']?(.+?)["']?$/i)?.[1];
    return { type: "create_shape", shape: "ellipse", label: lbl };
  }
  const textMatch = raw.match(/^(?:add|create)\s+text\s+["']?(.+?)["']?$/i);
  if (textMatch) {
    return { type: "create_text", text: textMatch[1] };
  }
  if (/^duplicate(\s+this|\s+selected|\s+object)?$/i.test(low)) {
    return { type: "duplicate_elements", target: { kind: "selection" } };
  }
  if (/^group(\s+selected|\s+these|\s+objects)?$/i.test(low)) {
    return { type: "group_elements", target: { kind: "selection" } };
  }

  // 7. Transformations (rename, style, resize, move)
  const renameMatch = raw.match(
    /^rename\s+(?:the\s+)?(.+?)\s+(?:node\s+|box\s+)?(?:to|as|into)\s+["']?(.+?)["']?$/i,
  );
  if (renameMatch) {
    return {
      type: "rename_node",
      target: parseTargetPhrase(renameMatch[1], hasSelection),
      newLabel: renameMatch[2].trim(),
    };
  }

  const styleMatch = raw.match(
    /^(?:change|set|make|update|color)\s+(?:the\s+)?(.+?)\s+(?:node\s+|box\s+)?(?:to\s+(?:a\s+)?|fill\s+(?:to\s+)?|color\s+(?:to\s+)?|style\s+(?:to\s+)?|)(.+)$/i,
  );
  if (styleMatch && !/same size|horizontal|vertical/i.test(low)) {
    const hexMatch = fullRaw.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
    let fill: string | undefined = hexMatch?.[0]?.toUpperCase();
    if (!fill) {
      const styleWords = styleMatch[2].toLowerCase().split(/\s+/);
      for (const w of styleWords) {
        const cleanW = w.replace(/[^a-z]/g, "");
        if (FILL_COLOR_MAP[cleanW]) {
          fill = FILL_COLOR_MAP[cleanW];
          break;
        }
      }
    }
    if (fill) {
      return {
        type: "style_elements",
        target: parseTargetPhrase(styleMatch[1], hasSelection),
        fill,
      };
    }
  }

  if (/make\s+(all\s+)?(these\s+)?(boxes|shapes|nodes|elements)\s+the\s+same\s+size/i.test(low)) {
    return {
      type: "resize_elements",
      target: hasSelection ? { kind: "selection" } : { kind: "all" },
      matchUniform: true,
    };
  }

  const moveMatch = raw.match(
    /^move\s+(?:the\s+)?(.+?)\s+(?:node\s+|box\s+)?(?:to\s+the\s+)?(left|right|up|down|top|bottom)$/i,
  );
  if (moveMatch) {
    const dir = moveMatch[2].toLowerCase();
    const dx = dir === "left" ? -80 : dir === "right" ? 80 : 0;
    const dy = dir === "up" || dir === "top" ? -80 : dir === "down" || dir === "bottom" ? 80 : 0;
    return {
      type: "move_elements",
      target: parseTargetPhrase(moveMatch[1], hasSelection),
      dx,
      dy,
    };
  }

  // 8. Diagram layout direction & reorganization
  if (/make\s+(this\s+)?(diagram\s+)?horizontal/i.test(low)) {
    return { type: "change_layout_direction", direction: "RIGHT" };
  }
  if (/make\s+(this\s+)?(diagram\s+)?vertical/i.test(low)) {
    return { type: "change_layout_direction", direction: "DOWN" };
  }
  if (/^(reorganize|clean up|auto[- ]?layout)(\s+diagram)?$/i.test(low)) {
    return { type: "reorganize_diagram" };
  }

  return null;
}
