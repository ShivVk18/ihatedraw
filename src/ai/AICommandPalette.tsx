"use client";

import {
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Minimize2,
  Network,
  Presentation,
  Wand2,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { AIGenerationMode } from "./schema";

export interface AICommandPaletteProps {
  open: boolean;
  hasSelection: boolean;
  onOpenChange: (open: boolean) => void;
  onRunCommand: (mode: AIGenerationMode, presetPrompt?: string, switchSlides?: boolean) => void;
}

export function AICommandPalette({
  open,
  hasSelection,
  onOpenChange,
  onRunCommand,
}: AICommandPaletteProps) {
  const trigger = (mode: AIGenerationMode, presetPrompt?: string, switchSlides = false) => {
    onOpenChange(false);
    onRunCommand(mode, presetPrompt, switchSlides);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Type an AI action or diagram command…" />
      <CommandList>
        <CommandEmpty>No matching studio commands.</CommandEmpty>
        <CommandGroup heading="Create">
          <CommandItem onSelect={() => trigger("diagram")}>
            <Network className="size-4" />
            <span>Create a diagram</span>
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

        {hasSelection && (
          <CommandGroup heading="Selection">
            <CommandItem onSelect={() => trigger("explain", "Explain the selected diagram")}>
              <FileText className="size-4" />
              <span>Explain selection</span>
            </CommandItem>
            <CommandItem onSelect={() => trigger("expand", "Expand selection with related nodes")}>
              <Wand2 className="size-4" />
              <span>Expand selection</span>
            </CommandItem>
            <CommandItem onSelect={() => trigger("edit", "Simplify this diagram into fewer, clearer nodes")}>
              <Minimize2 className="size-4" />
              <span>Simplify diagram</span>
            </CommandItem>
          </CommandGroup>
        )}

        <CommandGroup heading="Transform">
          <CommandItem onSelect={() => trigger("flowchart", "Convert into a clear step-by-step flowchart")}>
            <Layers className="size-4" />
            <span>Convert to flowchart</span>
          </CommandItem>
          <CommandItem
            onSelect={() =>
              trigger("diagram", "Organize canvas concepts into structured presentation slide frames", true)
            }
          >
            <Presentation className="size-4" />
            <span>Turn canvas into slides</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
