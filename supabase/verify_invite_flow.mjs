#!/usr/bin/env node
// Verifies the invite → /set-password flow actually works, headlessly:
//  1. generate a real invite action link (service-role, no email sent)
//  2. open it in headless Chrome exactly like a user clicking the email
//  3. report whether the "Choose your password" form loaded, or it errored
// Consumes the link (single-use), so send a FRESH invite for the real user after.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import puppeteer from 'puppeteer-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const line of readFileSync(join(ROOT, '.env.local'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const email = process.argv[2] || 'ashrafusman272@gmail.com';
const redirectTo = 'https://epos-dash.vercel.app/set-password';

const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Ensure the address is free (generateLink invite fails if the user exists).
const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
const existing = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
if (existing) { await admin.from('profiles').delete().eq('id', existing.id); await admin.auth.admin.deleteUser(existing.id); }

const { data, error } = await admin.auth.admin.generateLink({
  type: 'invite', email, options: { redirectTo },
});
if (error) { console.error('generateLink failed:', error.message); process.exit(1); }
const link = data?.properties?.action_link;
console.log('Action link host:', new URL(link).host + new URL(link).pathname);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto(link, { waitUntil: 'networkidle0', timeout: 30000 });
// give the SPA a moment to process the URL tokens
await new Promise((r) => setTimeout(r, 5000));
const finalUrl = page.url();
const bodyText = await page.evaluate(() => document.body.innerText);
await page.screenshot({ path: '/tmp/setpassword-flow.png' });
await browser.close();

console.log('Final URL:', finalUrl);
const ok = /Choose your password|New password/i.test(bodyText);
const expired = /expired|invalid/i.test(bodyText);
console.log('Outcome:', ok ? '✅ PASSWORD FORM LOADED (flow works)' : expired ? '❌ shows expired/invalid' : '⚠️ unclear');
console.log('--- page text (first 300 chars) ---');
console.log(bodyText.slice(0, 300).replace(/\n+/g, ' | '));

// Clean up the user this test created so the address stays free for the real test.
const { data: l2 } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
const created = l2?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
if (created) { await admin.from('profiles').delete().eq('id', created.id); await admin.auth.admin.deleteUser(created.id); console.log('(cleaned up test user; address free again)'); }
