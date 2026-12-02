-- ─────────────────────────────────────────────
-- Phase 5: bulk import and intake links
-- ─────────────────────────────────────────────

-- Where a client record came from
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'
  CHECK (source IN ('manual', 'import', 'intake'));

CREATE INDEX IF NOT EXISTS clients_org_email_idx
  ON public.clients(organization_id, lower(email)) WHERE email IS NOT NULL;

-- ─────────────────────────────────────────────
-- INTAKE LINKS
-- A one-time link an admin sends to a prospective client. The client fills
-- in a public form (no account) and is added to that admin's list.
-- Only the SHA-256 of the token is stored.
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.client_intake_links (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  admin_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE,
  recipient_name  TEXT,
  recipient_email TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  client_id       UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  created_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS client_intake_links_org_idx
  ON public.client_intake_links(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS client_intake_links_admin_idx
  ON public.client_intake_links(admin_id, created_at DESC);

ALTER TABLE public.client_intake_links ENABLE ROW LEVEL SECURITY;

-- Reads only; all writes go through the service role after app checks
CREATE POLICY "Org access to intake links"
  ON public.client_intake_links FOR SELECT
  USING (
    public.is_platform_admin()
    OR public.org_role(organization_id) = 'owner'
    OR (public.org_role(organization_id) = 'admin' AND admin_id = auth.uid())
  );

-- ─────────────────────────────────────────────
-- RATE LIMITING (for public forms)
-- rate_limit_hit records a hit for a key and says whether it's within the limit.
-- Keys are hashed by the app (no raw IPs stored).
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rate_limit_hits (
  id         BIGSERIAL PRIMARY KEY,
  key        TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS rate_limit_hits_key_idx ON public.rate_limit_hits(key, created_at DESC);

ALTER TABLE public.rate_limit_hits ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role touches this table

CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key TEXT, p_window_seconds INTEGER, p_max INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INTEGER;
BEGIN
  -- Serialize hits for the same key
  PERFORM pg_advisory_xact_lock(hashtext(p_key));

  SELECT count(*) INTO v_count
  FROM public.rate_limit_hits
  WHERE key = p_key AND created_at > NOW() - make_interval(secs => p_window_seconds);

  IF v_count >= p_max THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.rate_limit_hits (key) VALUES (p_key);

  -- Occasional cleanup of old rows
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_hits WHERE created_at < NOW() - INTERVAL '1 day';
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) TO service_role;
