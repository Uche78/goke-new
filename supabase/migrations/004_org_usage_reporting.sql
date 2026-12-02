-- ─────────────────────────────────────────────
-- Phase 4: usage reporting
--
-- Credits "used" = usage charges minus refunds, so failed runs don't count.
-- Runs = usage rows minus refund rows.
-- Months are calendar months in UTC, matching the monthly reset.
-- Service role only: the app checks the caller is an owner / platform admin.
-- ─────────────────────────────────────────────

-- Usage in a period for one org, by who ran it and which tool
CREATE OR REPLACE FUNCTION public.org_usage_breakdown(p_org UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (actor_id UUID, tool TEXT, credits BIGINT, runs BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    l.actor_id,
    l.tool,
    -SUM(l.amount)::BIGINT AS credits,
    (COUNT(*) FILTER (WHERE l.type = 'usage') - COUNT(*) FILTER (WHERE l.type = 'refund'))::BIGINT AS runs
  FROM public.org_credit_ledger l
  WHERE l.organization_id = p_org
    AND l.type IN ('usage', 'refund')
    AND l.created_at >= p_from
    AND l.created_at < p_to
  GROUP BY l.actor_id, l.tool;
$$;

-- Usage per org per month, for invoicing
CREATE OR REPLACE FUNCTION public.platform_usage_by_month(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (organization_id UUID, month DATE, credits BIGINT, runs BIGINT, top_ups BIGINT, adjustments BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    l.organization_id,
    date_trunc('month', l.created_at AT TIME ZONE 'UTC')::DATE AS month,
    COALESCE(-SUM(l.amount) FILTER (WHERE l.type IN ('usage', 'refund')), 0)::BIGINT AS credits,
    (COUNT(*) FILTER (WHERE l.type = 'usage') - COUNT(*) FILTER (WHERE l.type = 'refund'))::BIGINT AS runs,
    COALESCE(SUM(l.amount) FILTER (WHERE l.type = 'top_up'), 0)::BIGINT AS top_ups,
    COALESCE(SUM(l.amount) FILTER (WHERE l.type = 'adjustment'), 0)::BIGINT AS adjustments
  FROM public.org_credit_ledger l
  WHERE l.created_at >= p_from
    AND l.created_at < p_to
  GROUP BY l.organization_id, 2;
$$;

REVOKE EXECUTE ON FUNCTION public.org_usage_breakdown(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.platform_usage_by_month(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.org_usage_breakdown(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT  EXECUTE ON FUNCTION public.platform_usage_by_month(TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
