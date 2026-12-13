import { describe, expect, it } from "vitest";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { isArea, missingHeight, textLines } from "./container-text";

const el = (p: Partial<CanvasElement>) =>
  ({ id: "a", type: "rectangle", x: 0, y: 0, width: 140, height: 88, isDeleted: false, frameId: null, containerId: null, ...p }) as CanvasElement;
const label = (text: string, p: Partial<CanvasElement> = {}) =>
  el({ id: "t", type: "text", containerId: "a", width: 116, height: 64, fontSize: 16, lineHeight: 1.25, text, customData: { wrap: true }, ...p });

describe("text inside a shape", () => {
  it("wraps to the shape and keeps every word", () => {
    const text = "Customers pay here before the order ships";
    const lines = textLines(label(text));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(" ")).toBe(text);
  });

  it("keeps typed line breaks and blank lines", () => {
    expect(textLines(label("one\n\ntwo"))).toEqual(["one", "", "two"]);
  });

  it("leaves diagram labels and free text alone", () => {
    const text = "Customers pay here before the order ships";
    expect(textLines(label(text, { customData: { role: "label" } }))).toEqual([text]);
    expect(textLines(label(text, { containerId: null }))).toEqual([text]);
  });

  it("asks for height only when the text does not fit", () => {
    expect(missingHeight(label("Pay"))).toBe(0);
    expect(missingHeight(label("1\n2\n3\n4\n5"))).toBe(36);
  });

  it("knows a shape from a box that holds shapes", () => {
    const box = el({ id: "box", width: 600, height: 400 });
    expect(isArea(box, [box])).toBe(false);
    expect(isArea(box, [box, el({ id: "in", x: 40, y: 40 })])).toBe(true);
    expect(isArea(box, [box, el({ id: "out", x: 590, y: 40 })])).toBe(false);
    expect(isArea(el({ type: "frame" }), [])).toBe(true);
  });
});
