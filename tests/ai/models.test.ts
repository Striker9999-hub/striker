import { describe, expect, it } from "vitest";
import { closestModel, familyWords } from "@/utils/ai/models";

describe("closestModel", () => {
  it("family words drop versions, sizes and suffixes", () => {
    expect(familyWords("openai/gpt-oss-120b")).toEqual(["openai", "gpt", "oss"]);
    expect(familyWords("meta-llama/llama-3.3-70b-instruct:free")).toEqual(["meta", "llama", "llama"]);
  });
  it("picks the same family, newest first, skipping previews and guards", () => {
    const available = ["llama-guard-4-12b", "llama-3.1-8b-instant", "llama-4-scout-preview", "llama-4-maverick", "qwen/qwen3.6-27b"];
    expect(closestModel("llama-3.3-70b-versatile", available)).toBe("llama-4-maverick");
  });
  it("prefers the preset's suggestions within the same family", () => {
    expect(closestModel("openai/gpt-oss-safe", ["openai/gpt-oss-20b", "openai/gpt-oss-120b"], ["openai/gpt-oss-120b"])).toBe("openai/gpt-oss-120b");
  });
  it("falls back to a suggestion when no family matches, else null", () => {
    expect(closestModel("old-thing", ["qwen/qwen3.6-27b"], ["qwen/qwen3.6-27b"])).toBe("qwen/qwen3.6-27b");
    expect(closestModel("old-thing", ["qwen/qwen3.6-27b"])).toBeNull();
    expect(closestModel("x", [])).toBeNull();
  });
});
