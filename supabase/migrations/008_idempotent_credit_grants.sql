-- ─────────────────────────────────────────────────────────────────────────────
-- 008 — Idempotent, atomic credit grants for Stripe payments  (fixes GQ-004)
--
-- Problem: the Stripe webhook granted credits by reading the balance and
-- writing back "old + n", with nothing recording which Checkout session had
-- already been credited. Stripe delivers webhooks at least once, so a retried
-- or resent event credited the same payment again, and a deduction running at
-- the same moment could be overwritten (lost update).
--
-- Fix:
--   1. A unique index on credit_transactions.stripe_session_id — a session can
--      be credited once, enforced by the database.
--   2. grant_credits(): records the ledger row and adds to the balance in one
--      transaction, using balance = balance + n (row-locked, no read-then-write).
--      A repeat call for the same session is a no-op that returns granted=false.
--      Callable by the service role only.
--
-- Depends on 007 (credit tables, RLS and grants).
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. One ledger row per Stripe Checkout session ───────────────────────────────
--    (Checked before writing this: no duplicate session ids exist.)
CREATE UNIQUE INDEX IF NOT EXISTS credit_transactions_stripe_session_id_key
  ON public.credit_transactions (stripe_session_id)
  WHERE stripe_session_id IS NOT NULL;

-- 2. Atomic, idempotent grant ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.grant_credits(
  p_user_id           UUID,
  p_amount            INTEGER,
  p_type              TEXT,
  p_stripe_session_id TEXT,
  p_credits_reset_at  TIMESTAMPTZ DEFAULT NULL,  -- Pro: when the next monthly reset is due
  p_plan              TEXT        DEFAULT NULL   -- Pro: set profiles.plan in the same transaction
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  new_balance INTEGER;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'missing_user';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('purchase', 'monthly_reset') THEN
    RAISE EXCEPTION 'invalid_type';
  END IF;
  IF p_stripe_session_id IS NULL OR length(p_stripe_session_id) = 0 THEN
    RAISE EXCEPTION 'missing_session';
  END IF;
  IF p_plan IS NOT NULL AND p_plan NOT IN ('free', 'pro') THEN
    RAISE EXCEPTION 'invalid_plan';
  END IF;

  -- Claim the session. A concurrent call for the same session waits on the
  -- unique index, then sees the conflict and does nothing.
  INSERT INTO public.credit_transactions (user_id, amount, type, stripe_session_id)
  VALUES (p_user_id, p_amount, p_type, p_stripe_session_id)
  ON CONFLICT (stripe_session_id) WHERE stripe_session_id IS NOT NULL DO NOTHING;

  IF NOT FOUND THEN
    SELECT balance INTO new_balance FROM public.user_credits WHERE user_id = p_user_id;
    RETURN jsonb_build_object('granted', false, 'balance', new_balance);
  END IF;

  -- Add (never overwrite) the credits; create the row if it doesn't exist yet.
  INSERT INTO public.user_credits (user_id, balance, credits_reset_at, updated_at)
  VALUES (p_user_id, p_amount, p_credits_reset_at, NOW())
  ON CONFLICT (user_id) DO UPDATE
    SET balance          = public.user_credits.balance + EXCLUDED.balance,
        credits_reset_at = COALESCE(EXCLUDED.credits_reset_at, public.user_credits.credits_reset_at),
        updated_at       = NOW()
  RETURNING balance INTO new_balance;

  IF p_plan IS NOT NULL THEN
    UPDATE public.profiles SET plan = p_plan WHERE id = p_user_id;
  END IF;

  RETURN jsonb_build_object('granted', true, 'balance', new_balance);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, TEXT, TIMESTAMPTZ, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.grant_credits(UUID, INTEGER, TEXT, TEXT, TIMESTAMPTZ, TEXT)
  TO service_role;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verification (run after applying)
--
-- SELECT indexname, indexdef FROM pg_indexes
--  WHERE tablename = 'credit_transactions' AND indexname = 'credit_transactions_stripe_session_id_key';
--
-- SELECT has_function_privilege('anon',          'public.grant_credits(uuid,integer,text,text,timestamptz,text)', 'execute') AS anon,
--        has_function_privilege('authenticated', 'public.grant_credits(uuid,integer,text,text,timestamptz,text)', 'execute') AS authed,
--        has_function_privilege('service_role',  'public.grant_credits(uuid,integer,text,text,timestamptz,text)', 'execute') AS service;
--   -> false, false, true
-- ─────────────────────────────────────────────────────────────────────────────
