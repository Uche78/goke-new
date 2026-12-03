import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { scrapeJobUrl, ScrapeError } from "@/lib/scraper/scrape-job-url";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const bodySchema = z.object({
  url: z.url("Please enter a valid URL").max(2048),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // 20 fetches per user per 10 minutes
  if (!(await rateLimit(`scrape:user:${user.id}`, 10 * 60, 20))) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a few minutes, or paste the job description instead." },
      { status: 429 }
    );
  }

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  try {
    const text = await scrapeJobUrl(parsed.data.url);
    return NextResponse.json({ text });
  } catch (err) {
    if (!(err instanceof ScrapeError)) console.error("scrape-job failed:", err);
    const message =
      err instanceof ScrapeError
        ? err.message
        : "We couldn't read that page. Paste the job description instead.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
