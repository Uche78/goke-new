-- ─────────────────────────────────────────────────────────────────────────────
-- 006 — Lock billing / entitlement columns on profiles  (fixes GQ-001)
--
-- Problem: the "Users can update own profile" policy limited WHICH ROW a user
-- could update, but not WHICH COLUMNS. Because Supabase grants UPDATE on every
-- column to `anon` and `authenticated` by default, any signed-in user could call
-- PostgREST directly and set plan = 'pro' or reset the free_*_used flags.
--
-- Fix: column-level privileges. Signed-in users may update only the
-- self-service profile fields the app actually edits from the browser /
-- user-session client. Everything else (plan, free_*_used, stripe_customer_id,
-- id, timestamps) can only be written by the service role (Stripe webhook,
-- checkAndDeductCredits, invite acceptance), which bypasses these grants.
--
-- Columns users may still update, and where the app writes them:
--   first_name            onboarding-wizard.tsx, career-plan-view.tsx
--   last_name             onboarding-wizard.tsx
--   phone                 onboarding-wizard.tsx, profile-form.tsx
--   profile_email         onboarding-wizard.tsx, profile-form.tsx
--   bio                   profile-form.tsx, api/generate-bio (user-session client)
--   onboarding_completed  onboarding-wizard.tsx
--
-- When you add a new user-editable column to profiles, add it to the GRANT
-- below, or browser updates to it will fail with "permission denied".
--
-- Not affected:
--   * set_updated_at trigger — column privileges are checked only on the columns
--     named in the UPDATE's SET list, not on values a BEFORE trigger changes.
--   * handle_new_user — SECURITY DEFINER, so it still creates profile rows on
--     signup without users holding INSERT.
-- ─────────────────────────────────────────────────────────────────────────────

BEGIN;

-- 1. Remove the broad default table privileges.
--    (No INSERT or DELETE policy exists, so RLS already blocked those; revoking
--    them too is defence in depth. anon never needs profiles at all.)
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.profiles FROM authenticated;

-- 2. Grant back exactly what signed-in users need.
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
  first_name,
  last_name,
  phone,
  profile_email,
  bio,
  onboarding_completed
) ON TABLE public.profiles TO authenticated;

-- 3. Tighten the update policy: signed-in users only, and the row must still
--    belong to them after the update.
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 4. Same treatment for the read policy (anon has no rows to read anyway).
DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verification (run after applying; each should behave as noted)
--
-- -- a) Grants: authenticated should have UPDATE on exactly the 6 columns above.
-- SELECT grantee, privilege_type, column_name
--   FROM information_schema.column_privileges
--  WHERE table_schema = 'public' AND table_name = 'profiles'
--    AND grantee IN ('anon', 'authenticated')
--  ORDER BY grantee, privilege_type, column_name;
--
-- -- b) Exploit is closed (as a signed-in user via supabase-js):
-- --    supabase.from('profiles').update({ plan: 'pro' }).eq('id', uid)
-- --    -> error 42501 "permission denied for table profiles"
-- --    supabase.from('profiles').update({ free_career_analysis_used: false }).eq('id', uid)
-- --    -> error 42501
--
-- -- c) Normal edits still work:
-- --    supabase.from('profiles').update({ bio: 'hi' }).eq('id', uid)  -> ok
-- ─────────────────────────────────────────────────────────────────────────────
