import { describe, expect, it } from "vitest";
import { jsonInstruction, parseJsonText, toJsonSchema } from "@/utils/ai/schema";

describe("schema conversion", () => {
  it("turns Gemini schemas into strict JSON Schema", () => {
    const s = { type: "OBJECT", properties: { facts: { type: "ARRAY", items: { type: "OBJECT", properties: { kind: { type: "STRING", enum: ["a", "b"] } }, required: ["kind"] } } }, required: ["facts"] };
    expect(toJsonSchema(s)).toEqual({
      type: "object",
      properties: { facts: { type: "array", items: { type: "object", properties: { kind: { type: "string", enum: ["a", "b"] } }, required: ["kind"], additionalProperties: false } } },
      required: ["facts"],
      additionalProperties: false,
    });
    expect(jsonInstruction(s)).toContain('"type":"object"');
  });
  it("reads JSON from plain, fenced or chatty answers", () => {
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonText('Here it is: {"a":{"b":2}} hope that helps')).toEqual({ a: { b: 2 } });
    expect(parseJsonText("no json")).toBeUndefined();
  });
});
