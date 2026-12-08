import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { geminiApiKeyItem } from "@/utils/settings";
import { aiProvidersItem, loadHealth, loadProviders, markModelChangeSeen, recordFailure, recordModelChange, recordSuccess, removeProvider, saveProvider } from "@/utils/ai/store";

beforeEach(() => fakeBrowser.reset());

describe("AI provider store", () => {
  it("shows the saved Gemini key as the Gemini provider", async () => {
    expect(await loadProviders()).toEqual([]);
    await geminiApiKeyItem.setValue("AIzaKEY");
    expect(await loadProviders()).toEqual([{ id: "gemini", key: "AIzaKEY", model: "auto", enabled: true }]);
  });

  it("saves providers in preset order; Gemini's key stays in its own item", async () => {
    await saveProvider({ id: "groq", key: " gsk_1 ", model: "openai/gpt-oss-120b", enabled: true });
    await saveProvider({ id: "gemini", key: "AIzaK", model: "auto", enabled: false });
    expect((await loadProviders()).map((p) => [p.id, p.key, p.enabled])).toEqual([
      ["gemini", "AIzaK", false],
      ["groq", "gsk_1", true],
    ]);
    expect((await aiProvidersItem.getValue()).find((p) => p.id === "gemini")!.key).toBe("");
    await removeProvider("gemini");
    expect(await geminiApiKeyItem.getValue()).toBe("");
    expect((await loadProviders()).map((p) => p.id)).toEqual(["groq"]);
  });

  it("keeps Mistral's training opt-out confirmation", async () => {
    await saveProvider({ id: "mistral", key: "m", model: "mistral-small-latest", enabled: true });
    expect((await loadProviders())[0]!.trainingOptOutConfirmed).toBeUndefined();
    await saveProvider({ id: "mistral", key: "m", model: "mistral-small-latest", enabled: true, trainingOptOutConfirmed: true });
    expect((await loadProviders())[0]!.trainingOptOutConfirmed).toBe(true);
  });

  it("Cloudflare needs a valid account ID, stored lowercased", async () => {
    await expect(saveProvider({ id: "cloudflare", key: "t", model: "@cf/openai/gpt-oss-120b", enabled: true, accountId: "nope" })).rejects.toThrow(/32/);
    await saveProvider({ id: "cloudflare", key: "t", model: "@cf/openai/gpt-oss-120b", enabled: true, accountId: "0123456789ABCDEF0123456789abcdef" });
    expect((await loadProviders())[0]!.accountId).toBe("0123456789abcdef0123456789abcdef");
  });

  it("records failures, successes and model changes", async () => {
    await saveProvider({ id: "groq", key: "k", model: "old", enabled: true });
    await recordFailure("groq", { cls: "outage" }, 1000);
    expect((await loadHealth()).groq?.backoff?.step).toBe(0);
    await recordSuccess("groq");
    expect((await loadHealth()).groq).toEqual({});
    await recordModelChange("groq", "old", "new", 0);
    expect((await loadProviders())[0]!.model).toBe("new");
    expect((await loadHealth()).groq?.modelChange).toMatchObject({ from: "old", to: "new" });
    await markModelChangeSeen("groq");
    expect((await loadHealth()).groq?.modelChange?.seen).toBe(true);
  });
});
