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
  orange: "#FFF1D6",
  blue: "#E6EEF5",
  purple: "#EDE9FE",
  violet: "#EDE9FE",
  white: "#FFFFFF",
  grey: "#F4F2EC",
  gray: "#F4F2EC",
};

const STROKE_COLOR_MAP: Record<string, string> = {
  green: "#2F8A86",
  red: "#C94F36",
  coral: "#C94F36",
  amber: "#B5771C",
  yellow: "#B5771C",
  blue: "#3B6B9B",
  black: "#252824",
  graphite: "#252824",
  grey: "#68665F",
  gray: "#68665F",
};

function cleanTargetName(phrase: string): string {
  return phrase
    .trim()
    .replace(/^(?:the|a|an)\s+/i, "")
    .replace(/['’]s$/i, "")
    .replace(/\s+(?:node|box|shape|element|item|component|block)s?$/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

function parseTargetPhrase(phrase: string, hasSelection: boolean): TargetQuery {
  const p = phrase.toLowerCase().trim();
  if (
    !p ||
    /^(this|that|it|selected|selection|these)(\s+(box|shape|node|element|item|boxes|shapes|nodes|elements))?$/.test(
      p,
    )
  ) {
    return { kind: "selection" };
  }

  if (p === "all" || p === "everything" || p === "all elements" || p === "all nodes") {
    return { kind: "all" };
  }

  if (p.includes("group")) {
    return { kind: "by_group" };
  }

  for (const [word, ord] of Object.entries(ORDINALS)) {
    if (p.includes(word)) {
      const elType =
        p.includes("connector") || p.includes("arrow")
          ? "connector"
          : p.includes("box") || p.includes("rect")
            ? "rectangle"
            : p.includes("circle") || p.includes("ellipse")
              ? "ellipse"
              : undefined;
      return { kind: "by_ordinal", ordinal: ord, elementType: elType };
    }
  }

  if (/\b(left|leftmost)\b/.test(p)) {
    return { kind: "by_spatial", spatial: "left", elementType: p.includes("box") ? "rectangle" : undefined };
  }
  if (/\b(right|rightmost)\b/.test(p)) {
    return { kind: "by_spatial", spatial: "right", elementType: p.includes("box") ? "rectangle" : undefined };
  }
  if (/\b(top|topmost)\b/.test(p)) return { kind: "by_spatial", spatial: "top" };
  if (/\b(bottom|bottommost)\b/.test(p)) return { kind: "by_spatial", spatial: "bottom" };

  const colorMatch = p.match(/\b(red|blue|green|yellow|black|grey|gray)\b/);
  if (colorMatch && /\b(shapes?|boxes?|nodes?|elements?|all)\b/.test(p)) {
    return {
      kind: "by_color",
      color: colorMatch[1],
      elementType: p.includes("shape") ? "shape" : undefined,
    };
  }

  const cleaned = cleanTargetName(phrase);
  if (cleaned) {
    return { kind: "by_name", name: cleaned };
  }

  return hasSelection ? { kind: "selection" } : { kind: "all" };
}

function extractColor(text: string, map: Record<string, string>): string | undefined {
  const hexMatch = text.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
  if (hexMatch) return hexMatch[0].toUpperCase();
  const words = text.toLowerCase().split(/\s+/);
  for (const w of words) {
    const cleanW = w.replace(/[^a-z]/g, "");
    if (map[cleanW]) return map[cleanW];
  }
  return undefined;
}

/**
 * Classifies whether a user utterance is a canvas editing/control command
 * vs. a brand-new diagram generation request.
 */
export function classifyPromptIntent(input: string): "EDIT_COMMAND" | "CREATE_DIAGRAM" {
  const low = input.trim().toLowerCase();
  if (
    /^(undo|redo|revert|go back|restore|rename|move|resize|rotate|align|distribute|delete|remove|erase|clear|duplicate|group|connect|color)\b/i.test(
      low,
    ) ||
    /^(change|set|make|update)\s+.+\b(color|fill|style|background|border|stroke|opacity|font|label|name|text|green|red|blue|yellow|amber|orange|purple|white|grey|gray|success|error|horizontal|vertical|same size|#[0-9a-f]{3,6})\b/i.test(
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

  // 2. Clear canvas
  if (/^(clear|reset|wipe|empty)\s+(the\s+)?canvas$/i.test(low)) {
    return { type: "clear_canvas" };
  }

  // 3. Remove all connectors
  if (/^(remove|delete|erase|get rid of)\s+(all\s+)?(the\s+)?(arrows|connectors|lines|edges)$/i.test(low)) {
    return { type: "delete_connectors" };
  }

  // 4. Delete group
  if (/^(delete|remove|erase)\s+(this|the|selected)?\s*group$/i.test(low)) {
    return { type: "delete_group", target: hasSelection ? { kind: "selection" } : { kind: "by_group" } };
  }

  // 5. Delete / erase target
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

  // 6. Creation, connection & insertion
  const betweenMatch = raw.match(
    /^(?:add|insert|create)\s+(?:a\s+|an\s+)?(.+?)\s+(?:node\s+)?between\s+(.+?)\s+and\s+(.+?)$/i,
  );
  if (betweenMatch) {
    return {
      type: "insert_node_between",
      label: cleanTargetName(betweenMatch[1]),
      from: parseTargetPhrase(betweenMatch[2], false),
      to: parseTargetPhrase(betweenMatch[3], false),
    };
  }

  const connectMatch = raw.match(
    /^connect\s+(.+?)\s+to\s+(.+?)(?:\s+(?:with\s+label|labeled)\s+["']?(.+?)["']?)?$/i,
  );
  if (connectMatch) {
    return {
      type: "create_connector",
      from: parseTargetPhrase(connectMatch[1], false),
      to: parseTargetPhrase(connectMatch[2], false),
      label: connectMatch[3]?.trim(),
    };
  }

  if (/^(create|add|draw)\s+(a\s+)?rectangle(\s+(?:called|labeled)\s+.+)?$/i.test(low)) {
    const lbl = raw.match(/(?:called|labeled)\s+["']?(.+?)["']?$/i)?.[1];
    return { type: "create_shape", shape: "rectangle", label: lbl };
  }
  if (/^(create|add|draw)\s+(a\s+)?(circle|ellipse)(\s+(?:called|labeled)\s+.+)?$/i.test(low)) {
    const lbl = raw.match(/(?:called|labeled)\s+["']?(.+?)["']?$/i)?.[1];
    return { type: "create_shape", shape: "ellipse", label: lbl };
  }
  if (/^(create|add|draw)\s+(a\s+)?diamond(\s+(?:called|labeled)\s+.+)?$/i.test(low)) {
    const lbl = raw.match(/(?:called|labeled)\s+["']?(.+?)["']?$/i)?.[1];
    return { type: "create_shape", shape: "diamond", label: lbl };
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

  // 7. Rename (supports "rename X to/as/into Y", "change label of X to Y", "change X label to Y")
  const renameMatch = raw.match(
    /^rename\s+(?:the\s+)?(?:label\s+of\s+)?(.+?)\s+(?:node\s+|box\s+)?(?:to|as|into)\s+["']?(.+?)["']?$/i,
  );
  if (renameMatch) {
    return {
      type: "rename_node",
      target: parseTargetPhrase(renameMatch[1], hasSelection),
      newLabel: renameMatch[2].trim(),
    };
  }
  const changeLabelMatch = raw.match(
    /^(?:change|set|update)\s+(?:the\s+)?(?:(?:label|text|name)\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+(?:label|text|name))\s+to\s+["']?(.+?)["']?$/i,
  );
  if (changeLabelMatch) {
    const targetText = changeLabelMatch[1] ?? changeLabelMatch[2] ?? "";
    return {
      type: "rename_node",
      target: parseTargetPhrase(targetText, hasSelection),
      newLabel: changeLabelMatch[3].trim(),
    };
  }

  // 8. Styling (fill, background, border/stroke, opacity)
  const parseOpacityValue = (rawVal: string): number | null => {
    const m = rawVal.trim().match(/^(\d+(?:\.\d+)?)\s*(%)?$/);
    if (!m) return null;
    const num = parseFloat(m[1]);
    if (!Number.isFinite(num)) return null;
    const hasPercent = Boolean(m[2]);
    const pct = !hasPercent && num > 0 && num < 1 ? Math.round(num * 100) : Math.round(num);
    return Math.max(0, Math.min(100, pct));
  };

  // Explicit opacity patterns BEFORE general styleTargetMatch so
  // "Make Error Message 50% opacity" doesn't split "Error" vs "Message 50% opacity".
  const explicitOpacityMatch =
    raw.match(
      /^(?:change|set|make|update|restore|reset)\s+(?:the\s+)?(.+?)\s+(?:(?:node|box|shape)\s+)?(?:opacity\s+(?:to\s+|at\s+)?|(?:to\s+|at\s+)?)(\d+(?:\.\d+)?\s*%?)\s*(?:opacity|transparent|transparency)$/i,
    ) ??
    raw.match(
      /^(?:change|set|make|update|restore|reset)\s+(?:the\s+)?(.+?)\s+(?:(?:node|box|shape)\s+)?opacity\s+(?:to\s+|at\s+)?(\d+(?:\.\d+)?\s*%?)$/i,
    );
  if (explicitOpacityMatch) {
    const rawTarget = explicitOpacityMatch[1].trim();
    const opacity = parseOpacityValue(explicitOpacityMatch[2]);
    if (opacity !== null && rawTarget && !/^(?:opacity|of)$/i.test(rawTarget)) {
      const cleanedTarget = rawTarget.replace(/\s+(?:to|at)$/i, "").trim();
      return {
        type: "style_elements",
        target: parseTargetPhrase(cleanedTarget, hasSelection),
        opacity,
      };
    }
  }

  // Pattern A: "change/set/update [the] [fill|color|background|border|stroke] of <target> to <val>"
  const styleOfMatch = raw.match(
    /^(?:change|set|update|restore|reset)\s+(?:the\s+)?(fill|color|background(?:\s+fill|\s+color)?|border|stroke|opacity)\s+of\s+(.+?)\s+to\s+(.+)$/i,
  );
  if (styleOfMatch) {
    const prop = styleOfMatch[1].toLowerCase();
    const target = parseTargetPhrase(styleOfMatch[2], hasSelection);
    const valText = styleOfMatch[3];
    if (prop === "opacity") {
      const opacity = parseOpacityValue(valText.replace(/\s*(?:opacity|transparent|transparency)\s*$/i, ""));
      if (opacity !== null) {
        return { type: "style_elements", target, opacity };
      }
    } else if (prop === "border" || prop === "stroke") {
      const stroke = extractColor(valText, STROKE_COLOR_MAP);
      if (stroke) return { type: "style_elements", target, stroke };
    } else {
      const fill = extractColor(valText, FILL_COLOR_MAP) ?? extractColor(fullRaw, FILL_COLOR_MAP);
      if (fill) return { type: "style_elements", target, fill };
    }
  }

  // Pattern B: "change/set/make/update <target> [fill|color|border|stroke] to <val>" OR "color <target> <val>"
  const styleTargetMatch = raw.match(
    /^(?:change|set|make|update|color)\s+(?:the\s+)?(.+?)\s+(?:(?:node|box|shape)\s+)?(?:(background\s+fill|background\s+color|background|fill|color|border|stroke|style)\s+)?(?:to\s+(?:a\s+)?|as\s+(?:a\s+)?)?(.+)$/i,
  );
  if (styleTargetMatch && !/same size|horizontal|vertical/i.test(low)) {
    const rawTarget = styleTargetMatch[1].trim();
    const prop = (styleTargetMatch[2] ?? "").toLowerCase();
    const valText = styleTargetMatch[3];
    // Avoid misparsing "make this box ..." or "change fill ..." without an "of"
    if (rawTarget && !/^(fill|color|background|border|stroke|opacity)$/i.test(rawTarget)) {
      const target = parseTargetPhrase(
        rawTarget.replace(/\s+(?:fill|color|background|border|stroke|style)$/i, ""),
        hasSelection,
      );
      if (prop === "border" || prop === "stroke") {
        const stroke = extractColor(valText, STROKE_COLOR_MAP);
        if (stroke) return { type: "style_elements", target, stroke };
      } else {
        const opacityMatch = valText.match(/^(\d{1,3})\s*%?\s*(?:opacity)?$/i);
        if (opacityMatch && /opacity/i.test(low)) {
          return {
            type: "style_elements",
            target,
            opacity: Math.max(10, Math.min(100, parseInt(opacityMatch[1], 10))),
          };
        }
        const fill = extractColor(valText, FILL_COLOR_MAP) ?? extractColor(fullRaw, FILL_COLOR_MAP);
        if (fill) return { type: "style_elements", target, fill };
      }
    }
  }

  // 9. Resize, rotate, align, distribute, move
  if (/make\s+(all\s+)?(these\s+)?(boxes|shapes|nodes|elements)\s+the\s+same\s+size/i.test(low)) {
    return {
      type: "resize_elements",
      target: hasSelection ? { kind: "selection" } : { kind: "all" },
      matchUniform: true,
    };
  }

  const rotateMatch = raw.match(/^rotate\s+(.+?)\s+(?:by\s+)?(-?\d+)\s*(?:deg|degrees|°)?$/i);
  if (rotateMatch) {
    return {
      type: "rotate_elements",
      target: parseTargetPhrase(rotateMatch[1], hasSelection),
      angleDeg: parseInt(rotateMatch[2], 10),
    };
  }

  const alignMatch = raw.match(/^align\s+(.+?)\s+(left|right|top|bottom|center(?:-h|-v)?)$/i);
  if (alignMatch) {
    const dir = alignMatch[2].toLowerCase();
    const axis =
      dir === "center" ? "center-h" : (dir as "left" | "center-h" | "right" | "top" | "center-v" | "bottom");
    return {
      type: "align_elements",
      target: parseTargetPhrase(alignMatch[1], hasSelection),
      axis,
    };
  }

  const distMatch = raw.match(/^distribute\s+(.+?)\s+(horizontally|horizontal|vertically|vertical)$/i);
  if (distMatch) {
    return {
      type: "distribute_elements",
      target: parseTargetPhrase(distMatch[1], hasSelection),
      axis: distMatch[2].toLowerCase().startsWith("h") ? "horizontal" : "vertical",
    };
  }

  const moveMatch = raw.match(
    /^move\s+(?:the\s+)?(.+?)\s+(?:node\s+|box\s+)?(?:to\s+the\s+)?(left|right|up|down|top|bottom)(?:\s+by\s+(\d+)\s*(?:px)?)?$/i,
  );
  if (moveMatch) {
    const dir = moveMatch[2].toLowerCase();
    const step = moveMatch[3] ? parseInt(moveMatch[3], 10) : 80;
    const dx = dir === "left" ? -step : dir === "right" ? step : 0;
    const dy = dir === "up" || dir === "top" ? -step : dir === "down" || dir === "bottom" ? step : 0;
    return {
      type: "move_elements",
      target: parseTargetPhrase(moveMatch[1], hasSelection),
      dx,
      dy,
    };
  }

  // 10. Diagram layout direction & reorganization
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
