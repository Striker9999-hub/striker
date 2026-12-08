/**
 * Writes realistic extension storage (contacts, research, profile, a draft
 * batch) to the JSON file named by SEED_OUT, for scripts/screenshots.mjs.
 * Built with the same fixtures as the unit tests, so the data always
 * matches the current storage format. Skipped in the normal test run.
 */
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { included, loadCampaignData } from "@/screens/campaign/campaignData";
import { approveDraft, newBatch, saveBatch, setCurrentBatch, setUseTemplateMany, switchToTemplate } from "@/utils/draftStore";
import { seedDrafting, seedProfile } from "../helpers/draftFixtures";
import { loadSetupProgress, markSetupComplete } from "@/utils/setup";

it.skipIf(!process.env.SEED_OUT)("dumps seeded storage", async () => {
  fakeBrowser.reset();
  await seedDrafting({ key: false });
  await setUseTemplateMany(["acme.example", "beta.example", "new.example"], true);
  const d = await loadCampaignData();
  const made = newBatch(included(d), d.template);
  const drafts = made.drafts.map((x) => (x.mode === "ai" ? switchToTemplate(x, d.template) : x));
  // Bo approved; Cy's subject has a Must fix, so Review shows a warning at its spot.
  await saveBatch({ ...made, drafts: drafts.map((x, i) => (i === 1 ? approveDraft(x) : i === 2 ? { ...x, subject: "Re: quick question" } : x)) });
  await setCurrentBatch(made.id);
  writeFileSync(process.env.SEED_OUT!, JSON.stringify(await fakeBrowser.storage.local.get(null)));
});

/** For the Playwright click-through: setup done, Your email and the AI key filled in, no contacts yet. */
it.skipIf(!process.env.SEED_PROFILE_OUT)("dumps a profile-only seed", async () => {
  fakeBrowser.reset();
  await seedProfile();
  await markSetupComplete(await loadSetupProgress());
  writeFileSync(process.env.SEED_PROFILE_OUT!, JSON.stringify(await fakeBrowser.storage.local.get(null)));
});
