-- ─────────────────────────────────────────────────────────────────────────────
-- 007 — Personal credits: bring into migrations + lock down  (fixes GQ-002)
--
-- Problem: deduct_credits(p_user_id, p_amount) is SECURITY DEFINER (bypasses
-- RLS), was executable by PUBLIC (so anon and authenticated via PostgREST
-- /rpc/deduct_credits), took any user id, and accepted negative amounts —
-- balance - (-500) = +500. Anyone holding the public anon key could mint
-- credits for any account or drain another user's balance, leaving no ledger.
--
-- The personal credits system was originally applied by hand from
-- supabase/credits_migration.sql and never tracked here. This migration is the
-- source of truth from now on; it is idempotent, so it is safe to run on the
-- live project (where everything already exists) and on a fresh database.
--
-- Only legitimate caller: src/lib/credits.ts → adminSupabase.rpc(...) using the
-- service role. All credit/ledger writes in the app use the service role
-- (credits.ts, api/stripe/webhook). The only user-session access is the read
-- in api/credits/balance, which keeps working via SELECT + RLS.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Schema (no-ops on the live project, which already has all of this) ──────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS free_career_analysis_used BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS free_1mo_plan_used BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS free_interview_prep_used BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS free_resume_optimization_used BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
-- (These columns are deliberately NOT granted to `authenticated` — see 006.)

CREATE TABLE IF NOT EXISTS public.user_credits (
  user_id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance          INTEGER NOT NULL DEFAULT 0,
  credits_reset_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount            INTEGER NOT NULL,
  type              TEXT NOT NULL CHECK (type IN ('purchase', 'monthly_reset', 'usage', 'free_tier')),
  tool              TEXT,
  reference_id      UUID,
  stripe_session_id TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

-- Balances can never go negative, whatever writes them.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.user_credits'::regclass
       AND conname  = 'user_credits_balance_non_negative'
  ) THEN
    ALTER TABLE public.user_credits
      ADD CONSTRAINT user_credits_balance_non_negative CHECK (balance >= 0);
  END IF;
END $$;

-- 2. RLS: users may read their own rows; there are no write policies ─────────

ALTER TABLE public.user_credits        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own credits" ON public.user_credits;
CREATE POLICY "Users can view own credits"
  ON public.user_credits FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own transactions" ON public.credit_transactions;
CREATE POLICY "Users can view own transactions"
  ON public.credit_transactions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 3. Table privileges: read-only for signed-in users, nothing for anon ───────
--    (RLS already blocked writes because no write policy exists; this is the
--    second layer, so a future permissive policy can't silently reopen it.)

REVOKE ALL ON TABLE public.user_credits        FROM anon, authenticated;
REVOKE ALL ON TABLE public.credit_transactions FROM anon, authenticated;
GRANT SELECT ON TABLE public.user_credits        TO authenticated;
GRANT SELECT ON TABLE public.credit_transactions TO authenticated;

-- 4. deduct_credits: hardened, and callable by the service role only ─────────

CREATE OR REPLACE FUNCTION public.deduct_credits(p_user_id UUID, p_amount INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  new_balance INTEGER;
BEGIN
  -- A "deduction" of zero or less would mint credits.
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  UPDATE public.user_credits
     SET balance    = balance - p_amount,
         updated_at = NOW()
   WHERE user_id = p_user_id
     AND balance >= p_amount
  RETURNING balance INTO new_balance;

  IF new_balance IS NULL THEN
    RAISE EXCEPTION 'insufficient_credits';
  END IF;

  RETURN new_balance;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.deduct_credits(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.deduct_credits(UUID, INTEGER) TO service_role;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verification (run after applying)
--
-- -- a) Function: should be false / false / true, with search_path set.
-- SELECT has_function_privilege('anon',          'public.deduct_credits(uuid,integer)', 'execute') AS anon,
--        has_function_privilege('authenticated', 'public.deduct_credits(uuid,integer)', 'execute') AS authed,
--        has_function_privilege('service_role',  'public.deduct_credits(uuid,integer)', 'execute') AS service,
--        (SELECT proconfig FROM pg_proc WHERE oid = 'public.deduct_credits(uuid,integer)'::regprocedure) AS config;
--
-- -- b) Tables: authenticated should have SELECT only; anon nothing.
-- SELECT table_name, grantee, string_agg(privilege_type, ',')
--   FROM information_schema.role_table_grants
--  WHERE table_schema = 'public' AND table_name IN ('user_credits', 'credit_transactions')
--    AND grantee IN ('anon', 'authenticated')
--  GROUP BY 1, 2;
--
-- -- c) Live: supabase.rpc('deduct_credits', { p_user_id, p_amount: -500 })
-- --    with the anon key or a user JWT -> 401/403 permission denied.
-- ─────────────────────────────────────────────────────────────────────────────
