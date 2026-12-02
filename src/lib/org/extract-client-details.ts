import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { anthropic } from "@/lib/ai/client";

const EXTRACTION_MODEL = "claude-haiku-5-5";

export interface ExtractedClientDetails {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  current_location: string;
  country_of_origin: string;
  target_role: string;
}

const FIELDS = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "current_location",
  "country_of_origin",
  "target_role",
] as const;

const SCHEMA = {
  type: "object",
  properties: Object.fromEntries(FIELDS.map((f) => [f, { type: "string" }])),
  required: [...FIELDS],
  additionalProperties: false,
};

const SYSTEM = `You pre-fill a client intake form from the text of a resume. A caseworker reviews every value before saving.

Rules:
- Copy values exactly as written in the resume. Use an empty string for anything not stated.
- current_location: the city/region and country the person lists as where they live now (e.g. "Toronto, ON, Canada").
- country_of_origin: fill this ONLY if the resume explicitly states nationality, citizenship or country of origin. Never infer it from the person's name, languages, schools or past job locations.
- target_role: the role named in an objective or headline; if there is none, the job title of the most recent position.
- phone: keep the original formatting, including any country code.`;

/** Pulls intake-form fields out of resume text. Returns null if the model doesn't produce a usable result. */
export async function extractClientDetails(resumeText: string): Promise<ExtractedClientDetails | null> {
  // Contact details are on the first page; this keeps the call small for long resumes
  const text = resumeText.slice(0, 12_000);

  try {
    const response = await anthropic.messages.create({
      model: EXTRACTION_MODEL,
      max_tokens: 4000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `<resume>\n${text}\n</resume>` }],
    });

    if (response.stop_reason !== "end_turn") {
      console.warn("extractClientDetails: unexpected stop_reason", response.stop_reason);
      return null;
    }

    const block = response.content.find((b): b is Anthropic.TextBlock => b.type === "text");
    if (!block) return null;

    const parsed = JSON.parse(block.text) as Record<string, unknown>;
    return Object.fromEntries(
      FIELDS.map((f) => [f, typeof parsed[f] === "string" ? (parsed[f] as string).trim().slice(0, 200) : ""])
    ) as unknown as ExtractedClientDetails;
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error(`extractClientDetails API error ${e.status}:`, e.message);
    else console.error("extractClientDetails error:", e);
    return null;
  }
}
