#!/usr/bin/env node
// Delete the auth user (and cascade its profile) for a given email so the
// address can be reused — e.g. to provision it as a brand-new client admin.
//   node supabase/free_email.mjs someone@example.com

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const line of readFileSync(join(ROOT, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const email = process.argv[2];
if (!email) { console.error('Usage: node supabase/free_email.mjs <email>'); process.exit(1); }

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
const u = list?.users?.find((x) => x.email?.toLowerCase() === email.toLowerCase());
if (!u) { console.log(`No auth user for ${email} — already free.`); process.exit(0); }

// Remove the profile row first (in case there's no ON DELETE CASCADE), then the user.
await admin.from('profiles').delete().eq('id', u.id);
const { error } = await admin.auth.admin.deleteUser(u.id);
if (error) { console.error('✗ delete failed:', error.message); process.exit(1); }
console.log(`✓ Deleted ${email} (uid ${u.id}). The address is now free to reuse.`);
