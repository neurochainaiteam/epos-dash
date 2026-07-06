#!/usr/bin/env node
// Configure Supabase Auth email for the EPOS dashboard via the Management API.
// No browser login / Docker needed — uses the SUPABASE_ACCESS_TOKEN (sbp_...) in
// .env.local, the same token used to deploy the Edge Functions.
//
// What it does:
//   1. Always: brands the "Invite user" email (subject + HTML from
//      supabase/email_templates/invite.html).
//   2. If SMTP_* env vars are present: switches on Custom SMTP (Option B) and
//      raises the auth email rate limit so real client onboarding isn't throttled.
//
// Usage:
//   node supabase/apply_smtp.mjs                 # template branding only (safe anytime)
//   node supabase/apply_smtp.mjs --dry           # print the payload, change nothing
//   SMTP_HOST=smtp.resend.com SMTP_PORT=465 \
//   SMTP_USER=resend SMTP_PASS=re_xxx \
//   SMTP_SENDER_EMAIL=no-reply@yourdomain.com \
//   SMTP_SENDER_NAME="NeuroChain Ai" \
//   RATE_LIMIT_EMAIL=100 \
//   node supabase/apply_smtp.mjs                 # + enable Custom SMTP
//
// SMTP creds come from your provider (Resend/Postmark/SES) AFTER you verify the
// sending domain's SPF/DKIM DNS records — that part can't be scripted from here.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..');
const REF = 'yxspuowrbydzgqhdhohx';
const DRY = process.argv.includes('--dry');

// --- load SUPABASE_ACCESS_TOKEN from .env.local ---
function loadEnvLocal() {
  try {
    const txt = readFileSync(join(PROJECT_ROOT, '.env.local'), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* fall back to ambient env */ }
}
loadEnvLocal();

const TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
if (!TOKEN) {
  console.error('✗ SUPABASE_ACCESS_TOKEN not found (expected in .env.local).');
  process.exit(1);
}

const inviteHtml = readFileSync(
  join(__dirname, 'email_templates', 'invite.html'),
  'utf8',
);

// --- build the config payload ---
const payload = {
  mailer_subjects_invite: "You're invited to your NeuroChain Ai dashboard",
  mailer_templates_invite_content: inviteHtml,
};

const {
  SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS,
  SMTP_SENDER_EMAIL, SMTP_SENDER_NAME, RATE_LIMIT_EMAIL,
} = process.env;

const wantSmtp = SMTP_HOST || SMTP_USER || SMTP_PASS || SMTP_SENDER_EMAIL;
if (wantSmtp) {
  const missing = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SENDER_EMAIL']
    .filter((k) => !process.env[k]);
  if (missing.length) {
    console.error('✗ Custom SMTP requested but missing: ' + missing.join(', '));
    process.exit(1);
  }
  Object.assign(payload, {
    external_email_enabled: true,
    smtp_host: SMTP_HOST,
    smtp_port: String(SMTP_PORT),
    smtp_user: SMTP_USER,
    smtp_pass: SMTP_PASS,
    smtp_admin_email: SMTP_SENDER_EMAIL,        // "sender email"
    smtp_sender_name: SMTP_SENDER_NAME || 'NeuroChain Ai',
    // built-in default is 60s between mails per address; keep it modest.
    smtp_max_frequency: 5,
    // built-in default rate limit is 2/hour — far too low for onboarding.
    rate_limit_email_sent: Number(RATE_LIMIT_EMAIL || 100),
  });
}

// --- summary ---
console.log(`Project: ${REF}`);
console.log(`Mode:    ${wantSmtp ? 'Custom SMTP (Option B) + branded template' : 'branded template only (Option A)'}`);
if (wantSmtp) {
  console.log(`SMTP:    ${SMTP_USER}@${SMTP_HOST}:${SMTP_PORT}  sender=${SMTP_SENDER_EMAIL} (${payload.smtp_sender_name})`);
  console.log(`Rate:    ${payload.rate_limit_email_sent} emails/hour`);
}
console.log(`Invite subject: ${payload.mailer_subjects_invite}`);
console.log(`Invite HTML:    ${inviteHtml.length} bytes`);

if (DRY) {
  console.log('\n--dry: no changes sent.');
  const redacted = { ...payload, smtp_pass: payload.smtp_pass ? '***' : undefined };
  console.log(JSON.stringify(redacted, null, 2));
  process.exit(0);
}

// --- PATCH ---
const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
  method: 'PATCH',
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(payload),
});

if (!res.ok) {
  console.error(`\n✗ Management API returned ${res.status}`);
  console.error(await res.text());
  process.exit(1);
}

console.log('\n✓ Applied.');
if (wantSmtp) {
  console.log('  Send a test invite to a fresh inbox and confirm it arrives from your domain.');
} else {
  console.log('  Template branded. Re-run with SMTP_* env vars to switch on Custom SMTP.');
}
