#!/usr/bin/env node
// Renders the NeuroChain email header — brain logo + "NeuroChain Ai" wordmark in
// the neon magenta→cyan gradient — to a transparent PNG. Baked as an image so the
// gradient text renders in EVERY email client (Gmail strips CSS gradient-on-text).
// Uses the local Chrome via puppeteer-core (same as the capture scripts).
//
//   node supabase/render_email_header.mjs   ->  /tmp/neurochain-email-header.png

import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LOGO = "/Volumes/Usman's SSD/UAdesigns/Client Work/NeuroChain Ai/PNG JPEG/NeuroChain Logo-17.png";
const OUT = '/tmp/neurochain-email-header.png';

const logoSrc = `data:image/png;base64,${readFileSync(LOGO).toString('base64')}`;

const html = `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Raleway:wght@700;800&display=swap" rel="stylesheet">
<style>
  html,body{margin:0;padding:0;background:transparent;}
  #card{width:640px;padding:36px 0 40px;display:flex;flex-direction:column;align-items:center;gap:22px;background:transparent;}
  #logo{width:132px;height:auto;display:block;}
  #wm{font-family:'Raleway',Arial,sans-serif;font-weight:800;font-size:56px;letter-spacing:0.5px;line-height:1;
      background:linear-gradient(90deg,#EF36F5 0%,#A64CF4 50%,#05D7EE 100%);
      -webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;}
</style></head>
<body><div id="card">
  <img id="logo" src="${logoSrc}">
  <div id="wm">NeuroChain&nbsp;Ai</div>
</div></body></html>`;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 700, height: 400, deviceScaleFactor: 2 });
await page.setContent(html, { waitUntil: 'networkidle0' });
await page.evaluateHandle('document.fonts.ready');
const el = await page.$('#card');
await el.screenshot({ path: OUT, omitBackground: true });
await browser.close();
console.log('✓ Wrote', OUT);
