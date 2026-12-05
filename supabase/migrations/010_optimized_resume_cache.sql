-- ─────────────────────────────────────────────────────────────────────────────
-- 010 — Generate the downloadable optimized resume once  (GQ-013 / GQ-014)
--
-- The "Download optimized resume" routes (personal and org) called the AI on
-- EVERY click — uncharged, uncached, unlimited — and built the resume from the
-- user's LATEST upload rather than the resume the optimization was based on.
--
--   source_resume_text            the resume text the optimization actually used
--                                 (written when the optimization is created)
--   optimized_resume_text         the full downloadable resume, generated on the
--                                 first download and reused afterwards
--   optimized_resume_generated_at when that happened
--
-- Older rows have NULLs: their first download falls back to the latest resume
-- (as before), generates once, and is cached from then on.
-- No policy changes: rows stay readable/writable only by their owner / org.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

ALTER TABLE public.resume_optimizations
  ADD COLUMN IF NOT EXISTS source_resume_text            TEXT,
  ADD COLUMN IF NOT EXISTS optimized_resume_text         TEXT,
  ADD COLUMN IF NOT EXISTS optimized_resume_generated_at TIMESTAMPTZ;

COMMIT;

-- Verification (run after applying):
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'resume_optimizations'
--    AND column_name IN ('source_resume_text', 'optimized_resume_text', 'optimized_resume_generated_at');
--   -> 3 rows
