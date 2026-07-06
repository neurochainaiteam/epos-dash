#!/usr/bin/env node
// Uploads the rendered email header PNG to a PUBLIC Supabase Storage bucket and
// prints its public URL (for use as <img src> in the invite email template).
// Public bucket = stable, cacheable, no-auth URL — exactly what email needs.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const line of readFileSync(join(ROOT, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const BUCKET = 'public-assets';
const PATH = 'email/neurochain-email-header.png';
const FILE = '/tmp/neurochain-email-header.png';

// Ensure the public bucket exists.
const { data: buckets } = await admin.storage.listBuckets();
if (!buckets?.some((b) => b.name === BUCKET)) {
  const { error } = await admin.storage.createBucket(BUCKET, { public: true });
  if (error) { console.error('createBucket:', error.message); process.exit(1); }
  console.log('Created public bucket', BUCKET);
}

const { error: upErr } = await admin.storage.from(BUCKET).upload(PATH, readFileSync(FILE), {
  contentType: 'image/png', upsert: true, cacheControl: '31536000',
});
if (upErr) { console.error('upload:', upErr.message); process.exit(1); }

const { data } = admin.storage.from(BUCKET).getPublicUrl(PATH);
console.log('PUBLIC_URL=' + data.publicUrl);
