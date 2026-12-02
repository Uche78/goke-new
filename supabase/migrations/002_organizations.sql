-- ============================================================
-- 002 — ORGANIZATIONS (B2B) — Phase 1
--
-- Roles:
--   platform admin  → rows in platform_admins (Goke staff)
--   org owner       → organization_members.role = 'owner'
--   org admin       → organization_members.role = 'admin' (counts toward seat limit)
--   client          → rows in clients (no login, managed by one admin)
--
-- All writes to these tables go through server code using the service role,
-- after explicit permission checks. RLS here only grants READ access, as a
-- second line of defence.
-- ============================================================

-- ─────────────────────────────────────────────
-- PLATFORM ADMINS
-- Kept in its own table (not a profiles column) because users can update
-- their own profiles row.
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Platform admins can see own row"
  ON public.platform_admins FOR SELECT USING (auth.uid() = user_id);

-- ─────────────────────────────────────────────
-- ORGANIZATIONS
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.organizations (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                     TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  slug                     TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 60),
  logo_url                 TEXT,
  brand_color              TEXT CHECK (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  admin_seat_limit         INTEGER NOT NULL DEFAULT 20 CHECK (admin_seat_limit > 0),
  clients_per_admin_limit  INTEGER NOT NULL DEFAULT 50 CHECK (clients_per_admin_limit > 0),
  monthly_credit_allowance INTEGER NOT NULL DEFAULT 57000 CHECK (monthly_credit_allowance >= 0),
  credit_balance           INTEGER NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  credits_reset_at         TIMESTAMPTZ, -- next time the balance resets to the allowance
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────
-- ORGANIZATION MEMBERS
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.organization_members (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS organization_members_user_idx ON public.organization_members(user_id);

-- ─────────────────────────────────────────────
-- ORGANIZATION INVITES
-- Only a SHA-256 hash of the token is stored; the raw token lives only in the
-- invite link.
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.organization_invites (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email           TEXT NOT NULL CHECK (email = lower(email)),
  first_name      TEXT,
  last_name       TEXT,
  role            TEXT NOT NULL CHECK (role IN ('owner', 'admin')),
  token_hash      TEXT NOT NULL UNIQUE,
  invited_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days',
  accepted_at     TIMESTAMPTZ,
  accepted_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One open invite per email per org
CREATE UNIQUE INDEX IF NOT EXISTS organization_invites_open_email_idx
  ON public.organization_invites(organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- ─────────────────────────────────────────────
-- CLIENTS (managed profiles — no login)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.clients (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  assigned_admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  first_name        TEXT NOT NULL,
  last_name         TEXT,
  email             TEXT,
  phone             TEXT,
  country_of_origin TEXT,
  current_location  TEXT,
  target_role       TEXT,
  notes             TEXT,
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  archived_at       TIMESTAMPTZ,
  created_by        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS clients_org_idx   ON public.clients(organization_id);
CREATE INDEX IF NOT EXISTS clients_admin_idx ON public.clients(assigned_admin_id, status);

CREATE TRIGGER clients_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────
-- ORG CREDIT LEDGER
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.org_credit_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  amount          INTEGER NOT NULL,
  balance_after   INTEGER NOT NULL,
  type            TEXT NOT NULL CHECK (type IN ('usage', 'monthly_reset', 'top_up', 'adjustment')),
  tool            TEXT,
  client_id       UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  actor_id        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  note            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS org_credit_ledger_org_idx
  ON public.org_credit_ledger(organization_id, created_at DESC);

-- ─────────────────────────────────────────────
-- RESULT TABLES — link rows to a client / org
-- client_id NULL  → the row belongs to user_id's personal account (as today)
-- client_id SET   → the row belongs to the client; user_id is who ran it
-- ─────────────────────────────────────────────
ALTER TABLE public.resumes              ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.resumes              ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.career_analyses      ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.career_analyses      ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.career_plans         ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.career_plans         ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.resume_optimizations ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.resume_optimizations ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.interview_preps      ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.interview_preps      ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS resumes_client_idx              ON public.resumes(client_id)              WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS career_analyses_client_idx      ON public.career_analyses(client_id)      WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS career_plans_client_idx         ON public.career_plans(client_id)         WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS resume_optimizations_client_idx ON public.resume_optimizations(client_id) WHERE client_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS interview_preps_client_idx      ON public.interview_preps(client_id)      WHERE client_id IS NOT NULL;

-- ─────────────────────────────────────────────
-- ACCESS HELPERS (used by RLS policies)
-- SECURITY DEFINER so policies don't recurse through each other's RLS.
-- They only answer questions about the calling user (auth.uid()).
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.org_role(p_org UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.organization_members
  WHERE organization_id = p_org AND user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.can_access_client(p_client UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_platform_admin() OR EXISTS (
    SELECT 1
    FROM public.clients c
    JOIN public.organization_members m
      ON m.organization_id = c.organization_id AND m.user_id = auth.uid()
    WHERE c.id = p_client
      AND (m.role = 'owner' OR (m.role = 'admin' AND c.assigned_admin_id = auth.uid()))
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_platform_admin()      FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.org_role(UUID)           FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_client(UUID)  FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.is_platform_admin()      TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.org_role(UUID)           TO authenticated, service_role;
GRANT  EXECUTE ON FUNCTION public.can_access_client(UUID)  TO authenticated, service_role;

-- ─────────────────────────────────────────────
-- LIMIT ENFORCEMENT
-- ─────────────────────────────────────────────

-- Admin seat limit (owners don't use a seat)
CREATE OR REPLACE FUNCTION public.enforce_admin_seat_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit INTEGER;
  v_count INTEGER;
BEGIN
  IF NEW.role <> 'admin' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'admin' AND OLD.organization_id = NEW.organization_id THEN
    RETURN NEW;
  END IF;

  -- Lock the org row so concurrent inserts can't both squeeze past the limit
  SELECT admin_seat_limit INTO v_limit
  FROM public.organizations WHERE id = NEW.organization_id FOR UPDATE;

  SELECT COUNT(*) INTO v_count
  FROM public.organization_members
  WHERE organization_id = NEW.organization_id AND role = 'admin' AND id <> NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'seat_limit_reached';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER organization_members_seat_limit
  BEFORE INSERT OR UPDATE OF role, organization_id ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_seat_limit();

-- A member can't be removed (or demoted from admin) while clients are assigned to them
CREATE OR REPLACE FUNCTION public.prevent_member_removal_with_clients()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.role = 'admin' AND (TG_OP = 'DELETE' OR NEW.role <> 'admin') THEN
    -- Skip when the whole org is being deleted (clients cascade away too)
    IF EXISTS (SELECT 1 FROM public.organizations WHERE id = OLD.organization_id)
       AND EXISTS (
         SELECT 1 FROM public.clients
         WHERE organization_id = OLD.organization_id AND assigned_admin_id = OLD.user_id
       ) THEN
      RAISE EXCEPTION 'member_has_clients';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER organization_members_client_guard
  BEFORE DELETE OR UPDATE OF role ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.prevent_member_removal_with_clients();

-- Clients: assigned admin must be an admin of the org, and has at most
-- clients_per_admin_limit ACTIVE clients. Archived clients don't count.
CREATE OR REPLACE FUNCTION public.enforce_client_limits()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit INTEGER;
  v_count INTEGER;
BEGIN
  -- Keep archived_at in step with status
  IF NEW.status = 'archived' AND NEW.archived_at IS NULL THEN
    NEW.archived_at := NOW();
  ELSIF NEW.status = 'active' THEN
    NEW.archived_at := NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.assigned_admin_id = NEW.assigned_admin_id
     AND OLD.organization_id = NEW.organization_id
     AND (NEW.status = 'archived' OR OLD.status = 'active') THEN
    RETURN NEW; -- nothing that affects the limit changed
  END IF;

  -- Lock the admin's membership row: serialises concurrent adds for this admin
  PERFORM 1 FROM public.organization_members
  WHERE organization_id = NEW.organization_id
    AND user_id = NEW.assigned_admin_id
    AND role = 'admin'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'assigned_admin_not_member';
  END IF;

  IF NEW.status <> 'active' THEN RETURN NEW; END IF;

  SELECT clients_per_admin_limit INTO v_limit
  FROM public.organizations WHERE id = NEW.organization_id;

  SELECT COUNT(*) INTO v_count
  FROM public.clients
  WHERE organization_id = NEW.organization_id
    AND assigned_admin_id = NEW.assigned_admin_id
    AND status = 'active'
    AND id <> NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'client_limit_reached';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clients_limits
  BEFORE INSERT OR UPDATE OF status, assigned_admin_id, organization_id ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.enforce_client_limits();

-- ─────────────────────────────────────────────
-- CREDIT ADJUSTMENT (top-ups, manual corrections)
-- Service role only. Usage deduction comes in phase 3.
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.org_adjust_credits(
  p_org    UUID,
  p_amount INTEGER,
  p_type   TEXT,
  p_actor  UUID,
  p_note   TEXT
)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_balance INTEGER;
BEGIN
  IF p_type NOT IN ('top_up', 'adjustment') THEN
    RAISE EXCEPTION 'invalid_adjustment_type';
  END IF;

  UPDATE public.organizations
  SET credit_balance = credit_balance + p_amount
  WHERE id = p_org AND credit_balance + p_amount >= 0
  RETURNING credit_balance INTO v_balance;

  IF v_balance IS NULL THEN
    RAISE EXCEPTION 'invalid_credit_adjustment';
  END IF;

  INSERT INTO public.org_credit_ledger (organization_id, amount, balance_after, type, actor_id, note)
  VALUES (p_org, p_amount, v_balance, p_type, p_actor, p_note);

  RETURN v_balance;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.org_adjust_credits(UUID, INTEGER, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.org_adjust_credits(UUID, INTEGER, TEXT, UUID, TEXT) TO service_role;

-- Look up an auth user by email (to spot invites to existing members). Service role only.
CREATE OR REPLACE FUNCTION public.get_user_id_by_email(p_email TEXT)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(p_email) LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_id_by_email(TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.get_user_id_by_email(TEXT) TO service_role;

-- Trigger functions never need to be called directly
REVOKE EXECUTE ON FUNCTION public.enforce_admin_seat_limit()            FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_member_removal_with_clients() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_client_limits()               FROM PUBLIC, anon, authenticated;

-- ─────────────────────────────────────────────
-- RLS — read access only (writes go through the service role)
-- ─────────────────────────────────────────────
ALTER TABLE public.organizations        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_credit_ledger    ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read their org"
  ON public.organizations FOR SELECT
  USING (public.org_role(id) IS NOT NULL OR public.is_platform_admin());

CREATE POLICY "Members read own membership; owners read all"
  ON public.organization_members FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.org_role(organization_id) = 'owner'
    OR public.is_platform_admin()
  );

CREATE POLICY "Owners read invites"
  ON public.organization_invites FOR SELECT
  USING (public.org_role(organization_id) = 'owner' OR public.is_platform_admin());

CREATE POLICY "Assigned admin and owners read clients"
  ON public.clients FOR SELECT
  USING (public.can_access_client(id));

CREATE POLICY "Owners read credit ledger"
  ON public.org_credit_ledger FOR SELECT
  USING (public.org_role(organization_id) = 'owner' OR public.is_platform_admin());

-- Result tables: the personal policy now covers personal rows only, so an
-- admin's own user_id doesn't give them access to client rows after a client
-- is reassigned. Client rows are readable via can_access_client().
DROP POLICY IF EXISTS "Users manage own resumes"       ON public.resumes;
DROP POLICY IF EXISTS "Users manage own analyses"      ON public.career_analyses;
DROP POLICY IF EXISTS "Users manage own plans"         ON public.career_plans;
DROP POLICY IF EXISTS "Users manage own optimizations" ON public.resume_optimizations;
DROP POLICY IF EXISTS "Users manage own preps"         ON public.interview_preps;

CREATE POLICY "Users manage own resumes" ON public.resumes
  FOR ALL USING (auth.uid() = user_id AND client_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND client_id IS NULL AND organization_id IS NULL);
CREATE POLICY "Users manage own analyses" ON public.career_analyses
  FOR ALL USING (auth.uid() = user_id AND client_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND client_id IS NULL AND organization_id IS NULL);
CREATE POLICY "Users manage own plans" ON public.career_plans
  FOR ALL USING (auth.uid() = user_id AND client_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND client_id IS NULL AND organization_id IS NULL);
CREATE POLICY "Users manage own optimizations" ON public.resume_optimizations
  FOR ALL USING (auth.uid() = user_id AND client_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND client_id IS NULL AND organization_id IS NULL);
CREATE POLICY "Users manage own preps" ON public.interview_preps
  FOR ALL USING (auth.uid() = user_id AND client_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND client_id IS NULL AND organization_id IS NULL);

CREATE POLICY "Org access to client resumes" ON public.resumes
  FOR SELECT USING (client_id IS NOT NULL AND public.can_access_client(client_id));
CREATE POLICY "Org access to client analyses" ON public.career_analyses
  FOR SELECT USING (client_id IS NOT NULL AND public.can_access_client(client_id));
CREATE POLICY "Org access to client plans" ON public.career_plans
  FOR SELECT USING (client_id IS NOT NULL AND public.can_access_client(client_id));
CREATE POLICY "Org access to client optimizations" ON public.resume_optimizations
  FOR SELECT USING (client_id IS NOT NULL AND public.can_access_client(client_id));
CREATE POLICY "Org access to client preps" ON public.interview_preps
  FOR SELECT USING (client_id IS NOT NULL AND public.can_access_client(client_id));

-- ─────────────────────────────────────────────
-- STORAGE — public bucket for org logos (uploads via service role only)
-- ─────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('org-logos', 'org-logos', true, 1048576, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
