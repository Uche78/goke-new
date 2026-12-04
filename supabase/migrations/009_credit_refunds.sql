-- ─────────────────────────────────────────────────────────────────────────────
-- 009 — Refund credits when a paid tool fails after charging  (GQ-012)
--
-- The personal tools charge before the AI call. When the AI call, parsing or
-- the save fails afterwards, the user used to lose the credits. The routes now
-- call refund_credits() in that case.
--
--   * credit_transactions.type gains 'refund' so refunds are visible in the
--     ledger (positive amount = credits returned; 0 = a free run returned).
--   * refund_credits() adds the credits back atomically (balance + n) and
--     records the ledger row in the same transaction. Service role only.
--
-- Depends on 007 (credit tables + grants).
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Allow 'refund' ledger rows ──────────────────────────────────────────────
ALTER TABLE public.credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_type_check;
ALTER TABLE public.credit_transactions
  ADD CONSTRAINT credit_transactions_type_check
  CHECK (type IN ('purchase', 'monthly_reset', 'usage', 'free_tier', 'refund'));

-- 2. Atomic refund ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.refund_credits(
  p_user_id UUID,
  p_amount  INTEGER,
  p_tool    TEXT
)
RETURNS INTEGER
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
  -- Largest single tool cost is 3; cap well above that but far below abuse.
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 100 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  INSERT INTO public.user_credits (user_id, balance, updated_at)
  VALUES (p_user_id, p_amount, NOW())
  ON CONFLICT (user_id) DO UPDATE
    SET balance    = public.user_credits.balance + EXCLUDED.balance,
        updated_at = NOW()
  RETURNING balance INTO new_balance;

  INSERT INTO public.credit_transactions (user_id, amount, type, tool)
  VALUES (p_user_id, p_amount, 'refund', p_tool);

  RETURN new_balance;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.refund_credits(UUID, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.refund_credits(UUID, INTEGER, TEXT) TO service_role;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verification (run after applying)
--
-- SELECT pg_get_constraintdef(oid) FROM pg_constraint
--  WHERE conname = 'credit_transactions_type_check';            -- includes 'refund'
--
-- SELECT has_function_privilege('anon',          'public.refund_credits(uuid,integer,text)', 'execute') AS anon,
--        has_function_privilege('authenticated', 'public.refund_credits(uuid,integer,text)', 'execute') AS authed,
--        has_function_privilege('service_role',  'public.refund_credits(uuid,integer,text)', 'execute') AS service;
--   -> false, false, true
-- ─────────────────────────────────────────────────────────────────────────────
