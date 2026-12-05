"use client";

import {
  GitBranch,
  Image as ImageIcon,
  Layers,
  Network,
  RotateCcw,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@sketchdoc/ui/components/command";
import type { CanvasCommand } from "@sketchdoc/ai/commands/schema";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";

export interface AICommandPaletteProps {
  open: boolean;
  hasSelection: boolean;
  onOpenChange: (open: boolean) => void;
  onRunCommand: (mode: AIGenerationMode, presetPrompt?: string, switchSlides?: boolean) => void;
  onExecuteDirectCommand?: (command: CanvasCommand) => void;
}

export function AICommandPalette({
  open,
  onOpenChange,
  onRunCommand,
  onExecuteDirectCommand,
}: AICommandPaletteProps) {
  const trigger = (mode: AIGenerationMode, presetPrompt?: string) => {
    onOpenChange(false);
    onRunCommand(mode, presetPrompt, false);
  };

  const runDirect = (command: CanvasCommand) => {
    onOpenChange(false);
    onExecuteDirectCommand?.(command);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Make a diagram with SketchDoc…" />
      <CommandList>
        <CommandEmpty>No matching studio commands.</CommandEmpty>
        <CommandGroup heading="Create">
          <CommandItem onSelect={() => trigger("diagram")}>
            <Network className="size-4" />
            <span>Create a diagram</span>
          </CommandItem>
          <CommandItem onSelect={() => trigger("flowchart")}>
            <Layers className="size-4" />
            <span>Create a flowchart</span>
          </CommandItem>
          <CommandItem onSelect={() => trigger("mindmap")}>
            <GitBranch className="size-4" />
            <span>Create a mindmap</span>
          </CommandItem>
          <CommandItem onSelect={() => trigger("illustration")}>
            <ImageIcon className="size-4" />
            <span>Generate an illustration</span>
          </CommandItem>
        </CommandGroup>

        {onExecuteDirectCommand && (
          <CommandGroup heading="Generation">
            <CommandItem onSelect={() => runDirect({ type: "undo_last_ai" })}>
              <RotateCcw className="size-4" /> Undo last AI diagram
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
