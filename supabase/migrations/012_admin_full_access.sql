-- ─────────────────────────────────────────────────────────────────────────────
-- 012: Full-access admins
--
-- An owner can tick "Full access" for one admin. That admin then sees and acts
-- like the owner: all clients, all admins, usage, intake links and branding.
-- They stay an admin (seat, own clients, client limit), and only the owner or a
-- platform admin can grant or remove full access.
--
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.organization_members
  ADD COLUMN IF NOT EXISTS full_access BOOLEAN NOT NULL DEFAULT FALSE;

-- Only admins can hold it (owners already have everything)
ALTER TABLE public.organization_members
  DROP CONSTRAINT IF EXISTS organization_members_full_access_admin_only;
ALTER TABLE public.organization_members
  ADD CONSTRAINT organization_members_full_access_admin_only
  CHECK (NOT full_access OR role = 'admin');

-- One full-access admin per organization, for now (drop this index to allow more)
CREATE UNIQUE INDEX IF NOT EXISTS organization_members_one_full_access_idx
  ON public.organization_members(organization_id)
  WHERE full_access;

-- ─── Access helpers ─────────────────────────────────────────────────────────

-- True when the calling user manages the whole org: the owner or a full-access admin
CREATE OR REPLACE FUNCTION public.org_is_manager(p_org UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_org
      AND user_id = auth.uid()
      AND (role = 'owner' OR full_access)
  );
$$;

REVOKE EXECUTE ON FUNCTION public.org_is_manager(UUID) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.org_is_manager(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_access_client(p_client UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_platform_admin() OR EXISTS (
    SELECT 1
    FROM public.clients c
    JOIN public.organization_members m
      ON m.organization_id = c.organization_id AND m.user_id = auth.uid()
    WHERE c.id = p_client
      AND (m.role = 'owner' OR m.full_access OR (m.role = 'admin' AND c.assigned_admin_id = auth.uid()))
  );
$$;

-- ─── Read policies: owner checks now include full-access admins ─────────────

DROP POLICY IF EXISTS "Members read own membership; owners read all" ON public.organization_members;
CREATE POLICY "Members read own membership; owners read all"
  ON public.organization_members FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.org_is_manager(organization_id)
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "Owners read invites" ON public.organization_invites;
CREATE POLICY "Owners read invites"
  ON public.organization_invites FOR SELECT
  USING (public.org_is_manager(organization_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "Owners read credit ledger" ON public.org_credit_ledger;
CREATE POLICY "Owners read credit ledger"
  ON public.org_credit_ledger FOR SELECT
  USING (public.org_is_manager(organization_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "Org access to intake links" ON public.client_intake_links;
CREATE POLICY "Org access to intake links"
  ON public.client_intake_links FOR SELECT
  USING (
    public.is_platform_admin()
    OR public.org_is_manager(organization_id)
    OR (public.org_role(organization_id) = 'admin' AND admin_id = auth.uid())
  );
