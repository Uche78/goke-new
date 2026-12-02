-- ─────────────────────────────────────────────
-- Phase 3: spending the org credit pool
--
-- org_refresh_credits  resets the balance to the monthly allowance once
--                      credits_reset_at has passed (no rollover)
-- org_use_credits      refreshes, then deducts a tool's cost atomically
-- org_refund_credits   gives credits back when a tool run fails
--
-- All three are service role only. The app checks who may run a tool
-- for which client before calling them.
-- ─────────────────────────────────────────────

ALTER TABLE public.org_credit_ledger DROP CONSTRAINT IF EXISTS org_credit_ledger_type_check;
ALTER TABLE public.org_credit_ledger
  ADD CONSTRAINT org_credit_ledger_type_check
  CHECK (type IN ('usage', 'refund', 'monthly_reset', 'top_up', 'adjustment'));

CREATE INDEX IF NOT EXISTS org_credit_ledger_client_idx
  ON public.org_credit_ledger(client_id) WHERE client_id IS NOT NULL;

-- Resets the balance if the reset date has passed. Caller must hold the row lock.
CREATE OR REPLACE FUNCTION public.org_apply_monthly_reset(p_org UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org     public.organizations%ROWTYPE;
  v_balance INTEGER;
BEGIN
  SELECT * INTO v_org FROM public.organizations WHERE id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'org_not_found';
  END IF;

  IF v_org.credits_reset_at IS NOT NULL AND v_org.credits_reset_at > NOW() THEN
    RETURN v_org.credit_balance;
  END IF;

  UPDATE public.organizations
  SET credit_balance   = monthly_credit_allowance,
      credits_reset_at = (date_trunc('month', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC'
  WHERE id = p_org
  RETURNING credit_balance INTO v_balance;

  INSERT INTO public.org_credit_ledger (organization_id, amount, balance_after, type, note)
  VALUES (p_org, v_balance - v_org.credit_balance, v_balance, 'monthly_reset', 'Monthly reset');

  RETURN v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION public.org_refresh_credits(p_org UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM public.organizations WHERE id = p_org FOR UPDATE;
  RETURN public.org_apply_monthly_reset(p_org);
END;
$$;

CREATE OR REPLACE FUNCTION public.org_use_credits(
  p_org    UUID,
  p_amount INTEGER,
  p_tool   TEXT,
  p_client UUID,
  p_actor  UUID
)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_balance INTEGER;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_credit_amount';
  END IF;

  -- Lock the org row so concurrent runs are serialized
  PERFORM 1 FROM public.organizations WHERE id = p_org FOR UPDATE;
  v_balance := public.org_apply_monthly_reset(p_org);

  IF v_balance < p_amount THEN
    RAISE EXCEPTION 'insufficient_org_credits';
  END IF;

  UPDATE public.organizations
  SET credit_balance = credit_balance - p_amount
  WHERE id = p_org
  RETURNING credit_balance INTO v_balance;

  INSERT INTO public.org_credit_ledger (organization_id, amount, balance_after, type, tool, client_id, actor_id)
  VALUES (p_org, -p_amount, v_balance, 'usage', p_tool, p_client, p_actor);

  RETURN v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION public.org_refund_credits(
  p_org    UUID,
  p_amount INTEGER,
  p_tool   TEXT,
  p_client UUID,
  p_actor  UUID
)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_balance INTEGER;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_credit_amount';
  END IF;

  UPDATE public.organizations
  SET credit_balance = credit_balance + p_amount
  WHERE id = p_org
  RETURNING credit_balance INTO v_balance;

  IF v_balance IS NULL THEN
    RAISE EXCEPTION 'org_not_found';
  END IF;

  INSERT INTO public.org_credit_ledger (organization_id, amount, balance_after, type, tool, client_id, actor_id, note)
  VALUES (p_org, p_amount, v_balance, 'refund', p_tool, p_client, p_actor, 'Tool run failed');

  RETURN v_balance;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.org_apply_monthly_reset(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.org_refresh_credits(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.org_use_credits(UUID, INTEGER, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.org_refund_credits(UUID, INTEGER, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.org_apply_monthly_reset(UUID) TO service_role;
GRANT  EXECUTE ON FUNCTION public.org_refresh_credits(UUID) TO service_role;
GRANT  EXECUTE ON FUNCTION public.org_use_credits(UUID, INTEGER, TEXT, UUID, UUID) TO service_role;
GRANT  EXECUTE ON FUNCTION public.org_refund_credits(UUID, INTEGER, TEXT, UUID, UUID) TO service_role;
