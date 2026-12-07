/**
 * Striker's response schemas are written in Gemini's format (uppercase
 * types: "OBJECT", "STRING" …). OpenAI-compatible and Anthropic models get
 * the same schema as JSON Schema in the instructions, and their JSON
 * answer is checked by the same code afterwards.
 */

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema; enum?: readonly string[]; required?: readonly string[] };

export function toJsonSchema(s: Schema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (s.type) out.type = s.type.toLowerCase();
  if (s.enum) out.enum = [...s.enum];
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toJsonSchema(v)]));
  if (s.items) out.items = toJsonSchema(s.items);
  if (s.required) out.required = [...s.required];
  if (out.type === "object") out.additionalProperties = false;
  return out;
}

/** Added to the system text for providers without native structured output. */
export function jsonInstruction(schema: object): string {
  return `Answer with one JSON object only, no other text and no code fences, matching this JSON Schema:\n${JSON.stringify(toJsonSchema(schema as Schema))}`;
}

/** The JSON in a model's text answer: the whole text, or the first {...} block (some models add fences or a sentence). */
export function parseJsonText(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}
