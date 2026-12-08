/** Seeds everything the Drafts page needs: contacts, research, profile, sample, preferences, template, key. */
import { saveNewList } from "@/utils/contacts";
import type { ValidContact } from "@/utils/contactRules";
import { validateProfile } from "@/utils/profile";
import { confirmProfile, saveAboutYou, savePreferences, saveSample, saveTemplate } from "@/utils/profileStore";
import { saveOutcome } from "@/utils/researchStore";
import { saveGeminiKey } from "@/utils/settings";

export const AT = new Date().toISOString();

const contact = (email: string, over: Partial<ValidContact> = {}): ValidContact & { row: number } => ({ email, emailRaw: email, warnings: [], info: [], row: 2, ...over });

export async function seedDrafting(opts: { template?: boolean; key?: boolean } = {}) {
  await saveNewList({
    name: "Leads",
    fileName: "leads.csv",
    rejected: 0,
    contacts: [
      contact("ann@acme.example", { company: "Acme", firstName: "Ann", lastName: "Lee", title: "Engineering Manager" }),
      contact("bo@beta.example", { company: "Beta", firstName: "Bo" }),
      contact("cy@new.example", { company: "Newco", firstName: "Cy" }),
    ],
  });
  await saveOutcome({
    key: "acme.example",
    domain: "acme.example",
    name: "Acme",
    researchedAt: AT,
    pages: [],
    facts: [
      { kind: "product", text: "Builds warehouse robots.", quote: "Acme builds warehouse robots.", url: "https://acme.example/", label: "confirmed", origin: "research" },
      { kind: "technology", text: "Streams telemetry through Kafka.", quote: "We stream telemetry through Kafka.", url: "https://acme.example/eng", label: "confirmed", origin: "research" },
    ],
  });
  await saveOutcome({
    key: "beta.example",
    domain: "beta.example",
    name: "Beta",
    researchedAt: AT,
    pages: [],
    facts: [{ kind: "product", text: "Moves parcels across Europe.", quote: "We move parcels across Europe.", url: "https://beta.example/", label: "inferred", reason: "drawn indirectly from the page", origin: "research" }],
  });
  await seedProfile(opts);
}

/** Your email (resume, About you, sample, preferences, template) and the AI key: everything but contacts and research. */
export async function seedProfile(opts: { template?: boolean; key?: boolean } = {}) {
  await confirmProfile(
    validateProfile(
      {
        name: "Jane Doe",
        headline: "Backend engineer",
        skills: [{ name: "Kafka", evidence: "Kafka", check: "found" }],
        experience: [{ title: "Senior Engineer", company: "Luxoft", highlights: [{ text: "Built a streaming platform on Kafka", evidence: "Built a streaming platform on Kafka", check: "found" }] }],
      },
      "resume",
    ).profile,
  );
  await saveAboutYou({ role: "Backend engineer", years: 6, achievements: ["Built a streaming platform on Kafka at Luxoft"] });
  await saveSample({ text: "Hi Anna,\n\nI build streaming systems and would love to learn about your team.\n\nWould you be open to a short chat?\n\nBest regards,\nJane", greeting: "Hi {first_name},", closing: "Best regards,", callToAction: "Would you be open to a short chat?", tone: "friendly" });
  await savePreferences({
    yourName: "Jane Doe",
    targetRoles: ["Backend Engineer"],
    seniority: "senior",
    opportunityType: "speculative",
    locations: ["Berlin"],
    openToRelocation: false,
    remote: "hybrid",
    availability: { kind: "now" },
    signature: "Jane Doe\nhttps://jane.dev",
    optOutLine: "If the timing isn't right, just let me know and I'll hold off for now.",
    portfolioUrl: "https://jane.dev",
  });
  if (opts.template !== false) {
    await saveTemplate({
      subject: "Backend engineer interested in {company}",
      body: "Hi {first_name},\n\nI'm a backend engineer and I follow {company}'s work.\n{personal_line}\n\nWould you be open to a short chat?\n\nBest regards,",
      fallbacks: { first_name: { mode: "text", text: "there" }, company: { mode: "text", text: "your team" } },
    });
  }
  if (opts.key !== false) await saveGeminiKey("AIzaTestKey123");
}

/** Gemini's draft for the Acme contact (id from the prompt). */
export function acmeDraft(contactId: string, over: object = {}) {
  return {
    contact_id: contactId,
    subject: "Kafka telemetry at Acme",
    body: "I saw that Acme streams telemetry through Kafka. At Luxoft I built a streaming platform on Kafka.\n\nWould you be open to a short chat?",
    connections: [{ fact_id: "C1f2", profile_ids: ["a1"], why: "Kafka streaming" }],
    relevance: "Leads engineering.",
    location_fit: "unknown",
    unknowns: ["hiring status"],
    ...over,
  };
}
