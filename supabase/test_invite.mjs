#!/usr/bin/env node
// One-off: send a REAL Supabase invite through the now-configured Custom SMTP
// (Resend / neurochain.co.uk) so we can confirm the branded invite email lands.
// Uses the service-role key in .env.local. Recipient is passed as arg 1.
//
//   node supabase/test_invite.mjs ashrafusman272@gmail.com
//
// If the address already has an auth user (a prior test), it's deleted first so
// the invite can be re-sent cleanly.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
for (const line of readFileSync(join(ROOT, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const email = process.argv[2];
if (!email) { console.error('Usage: node supabase/test_invite.mjs <email>'); process.exit(1); }

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const redirectTo = 'https://epos-dash.vercel.app/set-password';

// If the user already exists, remove it so we can re-send a fresh invite.
const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
const existing = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
if (existing) {
  console.log(`Existing user ${existing.id} found — deleting so we can re-invite…`);
  const { error: delErr } = await admin.auth.admin.deleteUser(existing.id);
  if (delErr) console.warn('  delete warning:', delErr.message);
}

console.log(`Sending invite to ${email} via Custom SMTP…`);
const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
  redirectTo,
  data: { name: 'Ashraf Usman', role: 'staff', location_id: 'bham' },
});

if (error) {
  console.error('✗ Invite failed:', error.message);
  process.exit(1);
}
console.log('✓ Invite dispatched. New user id:', data?.user?.id);
console.log('  Email should arrive from info@neurochainai.co.uk, branded, with a "Set my password" button →', redirectTo);
