-- ─────────────────────────────────────────────────────────────────────────────
-- 011 — Pro subscription (GQ-017)
--
-- Pro was advertised but could not be bought, and a lazy timer in the app gave
-- any plan='pro' profile 50 credits every month without checking payment.
-- Pro is now a real Stripe subscription:
--
--   * profiles gains the subscription's id, status, period end and whether it
--     will cancel at period end. These are billing columns: like plan and
--     stripe_customer_id they are NOT granted to `authenticated` (see 006), so
--     only the server (Stripe webhook) can write them.
--   * Each PAID Stripe invoice tops the balance up to 50 credits
--     (balance = max(balance, 50)), exactly once per invoice:
--     credit_transactions.stripe_invoice_id is unique, and
--     grant_pro_credits() claims it before touching the balance.
--
-- Depends on 006 (profile column grants), 007 (credit tables), 008/009.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Subscription state on profiles ──────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stripe_subscription_id         TEXT,
  ADD COLUMN IF NOT EXISTS subscription_status            TEXT,
  ADD COLUMN IF NOT EXISTS subscription_current_period_end TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS subscription_cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_stripe_customer_id_key
  ON public.profiles (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- 2. One monthly grant per paid invoice ──────────────────────────────────────
ALTER TABLE public.credit_transactions
  ADD COLUMN IF NOT EXISTS stripe_invoice_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS credit_transactions_stripe_invoice_id_key
  ON public.credit_transactions (stripe_invoice_id) WHERE stripe_invoice_id IS NOT NULL;

ALTER TABLE public.credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_type_check;
ALTER TABLE public.credit_transactions
  ADD CONSTRAINT credit_transactions_type_check
  CHECK (type IN ('purchase', 'monthly_reset', 'usage', 'free_tier', 'refund', 'pro_monthly'));

-- 3. Top up to the Pro allowance, once per invoice ───────────────────────────
CREATE OR REPLACE FUNCTION public.grant_pro_credits(
  p_user_id    UUID,
  p_invoice_id TEXT,
  p_target     INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  old_balance INTEGER;
  new_balance INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_invoice_id IS NULL OR length(p_invoice_id) = 0 THEN
    RAISE EXCEPTION 'missing_input';
  END IF;
  IF p_target IS NULL OR p_target <= 0 OR p_target > 1000 THEN
    RAISE EXCEPTION 'invalid_target';
  END IF;

  -- Lock (creating if needed) the balance row so concurrent writes serialise
  INSERT INTO public.user_credits (user_id, balance, updated_at)
  VALUES (p_user_id, 0, NOW())
  ON CONFLICT (user_id) DO NOTHING;

  SELECT balance INTO old_balance FROM public.user_credits
   WHERE user_id = p_user_id FOR UPDATE;

  new_balance := GREATEST(old_balance, p_target);

  -- Claim the invoice; a repeat delivery finds it taken and changes nothing
  INSERT INTO public.credit_transactions (user_id, amount, type, stripe_invoice_id)
  VALUES (p_user_id, new_balance - old_balance, 'pro_monthly', p_invoice_id)
  ON CONFLICT (stripe_invoice_id) WHERE stripe_invoice_id IS NOT NULL DO NOTHING;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('granted', false, 'balance', old_balance);
  END IF;

  UPDATE public.user_credits
     SET balance = new_balance, updated_at = NOW()
   WHERE user_id = p_user_id;

  RETURN jsonb_build_object('granted', true, 'balance', new_balance, 'added', new_balance - old_balance);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.grant_pro_credits(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.grant_pro_credits(UUID, TEXT, INTEGER) TO service_role;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verification (run after applying)
--
-- SELECT column_name FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'profiles'
--    AND (column_name LIKE 'subscription%' OR column_name = 'stripe_subscription_id');
--
-- SELECT has_function_privilege('authenticated', 'public.grant_pro_credits(uuid,text,integer)', 'execute');  -- false
--
-- Users still cannot write any of the new profile columns:
-- SELECT column_name FROM information_schema.column_privileges
--  WHERE table_schema = 'public' AND table_name = 'profiles'
--    AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
--   -> only first_name, last_name, phone, profile_email, bio, onboarding_completed
-- ─────────────────────────────────────────────────────────────────────────────
