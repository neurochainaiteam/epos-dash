-- =============================================================================
-- Migration 0003 — allow a director to change other users' roles
--
-- profiles has SELECT policies but no UPDATE policy, so role changes from the
-- User Permissions page can't persist to the DB (the app falls back to a local
-- role override until this is applied). This adds an UPDATE policy letting a
-- director update any profile row.
--
-- Reversible: drop the policy (see bottom). Non-destructive: policy only.
-- =============================================================================

create policy "profiles: director update"
  on public.profiles for update to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'director'));

-- ---- DOWN (reversible) ------------------------------------------------------
-- drop policy "profiles: director update" on public.profiles;
