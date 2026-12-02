import "server-only";
import { anthropic, AI_MODEL, MAX_TOKENS } from "@/lib/ai/client";
import { buildCareerAnalysisPrompt } from "@/lib/ai/prompts/career-analysis";
import { buildCareerPlanPrompt } from "@/lib/ai/prompts/career-plan";
import { buildInterviewPrepPrompt } from "@/lib/ai/prompts/interview-prep";
import { buildResumeOptimizerPrompt } from "@/lib/ai/prompts/resume-optimizer";
import type {
  CareerAnalysisResult,
  CareerPlanResult,
  InterviewQuestionsResult,
  ResumeOptimizationResult,
} from "@/types/ai";

/**
 * Tool generation used by the org client routes. Same model, prompts and
 * settings as the personal routes. Each function throws when the model's
 * output can't be used, so the caller can refund credits.
 */

export class GenerationError extends Error {}

async function generateJson(prompt: string, opts: { maxTokens: number; temperature?: number }) {
  const response = await anthropic.messages.create({
    model: AI_MODEL,
    max_tokens: opts.maxTokens,
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    messages: [{ role: "user", content: prompt }],
  });

  if (response.stop_reason === "max_tokens") {
    throw new GenerationError("The response was cut off. Please try again.");
  }

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .replace(/\u0000/g, "");

  return parseJsonObject(text);
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // fall through to extracting the object (handles markdown fences)
  }
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0].replace(/\\u0000/g, ""));
    } catch {
      // fall through
    }
  }
  console.error("Could not parse model JSON. Start of output:", text.slice(0, 300));
  throw new GenerationError("The results came back in an unexpected format. Please try again.");
}

export async function generateCareerAnalysis(input: {
  firstName: string;
  stage: string;
  subStage: string;
  country: string;
  resumeText: string;
}): Promise<CareerAnalysisResult> {
  const json = await generateJson(
    buildCareerAnalysisPrompt({ ...input, resumeData: input.resumeText.slice(0, 3000) }),
    { maxTokens: MAX_TOKENS, temperature: 0.4 }
  );
  if (!Array.isArray(json.paths) || json.paths.length === 0) {
    throw new GenerationError("The analysis came back without career paths. Please try again.");
  }
  return json as unknown as CareerAnalysisResult;
}

export async function generateCareerPlan(input: {
  firstName: string;
  pathName: string;
  pathReasoning: string;
  timeframe: "1mo" | "3mo" | "6mo";
  country: string;
  resumeSummary: string;
}): Promise<CareerPlanResult> {
  const json = await generateJson(buildCareerPlanPrompt(input), { maxTokens: 4096, temperature: 0.3 });
  if (!Array.isArray(json.milestones) || json.milestones.length === 0) {
    throw new GenerationError("The plan came back without milestones. Please try again.");
  }
  return json as unknown as CareerPlanResult;
}

export async function generateInterviewPrep(input: {
  jobDescription: string;
  resumeText: string;
}): Promise<InterviewQuestionsResult> {
  const json = await generateJson(buildInterviewPrepPrompt(input), { maxTokens: 16000 });
  if (!Array.isArray(json.behavioral)) {
    throw new GenerationError("The questions came back in an unexpected format. Please try again.");
  }
  return json as unknown as InterviewQuestionsResult;
}

export async function generateResumeOptimization(input: {
  jobTitle: string;
  jobDescription: string;
  resumeText: string;
}): Promise<ResumeOptimizationResult> {
  const json = await generateJson(buildResumeOptimizerPrompt(input), { maxTokens: MAX_TOKENS, temperature: 0.3 });
  if (!Array.isArray(json.optimized_sections)) {
    throw new GenerationError("The optimization came back in an unexpected format. Please try again.");
  }
  return json as unknown as ResumeOptimizationResult;
}

/** Writes out the full optimized resume as plain text, for download. */
export async function generateOptimizedResumeText(input: {
  originalResumeText: string;
  result: ResumeOptimizationResult;
  jobTitle: string;
}): Promise<string> {
  const optimizationSummary = (input.result.optimized_sections ?? [])
    .map((s) => `**${s.section}**\nOptimized version:\n${s.optimized}`)
    .join("\n\n");
  const keywordsAdded = input.result.keywords_added?.join(", ") ?? "";

  const prompt = `You are a professional resume writer. Your task is to produce a complete, polished, ready-to-use resume in plain text format.

Original Resume:
${input.originalResumeText.slice(0, 4000)}

Optimized Sections (apply these improvements):
${optimizationSummary}

Keywords to include: ${keywordsAdded}

Job Title targeted: ${input.jobTitle}

Instructions:
- Produce the FULL resume (not just the changed sections)
- Apply all the optimized sections above, replacing the originals
- Keep all sections not mentioned in the optimizations exactly as they are
- Format as clean plain text with clear section headers in ALL CAPS
- Use bullet points starting with "• " for experience and skill items
- Do NOT include any commentary, explanations, or metadata — just the resume itself
- Do NOT use markdown formatting (no **, ##, etc.)`;

  const response = await anthropic.messages.create({
    model: AI_MODEL,
    max_tokens: 4096,
    messages: [{ role: "user", content: prompt }],
  });

  return response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}
