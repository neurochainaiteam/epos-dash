import puppeteer from 'puppeteer-core'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = 'http://localhost:3000'
const OUT = join(homedir(), 'Downloads')
mkdirSync(OUT, { recursive: true })

const PAD = 16
const LOGIN_EMAIL = process.env.EPOS_LOGIN_EMAIL
const LOGIN_PASSWORD = process.env.EPOS_LOGIN_PASSWORD
if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
  console.error('Set EPOS_LOGIN_EMAIL and EPOS_LOGIN_PASSWORD env vars before running.')
  process.exit(1)
}

// target is { selector } (use element directly, optionally [nth]),
// or { text, card } (find the tightest element containing the text,
// optionally climb to its card)
const HEROES = [
  { file: 'epos-01-dashboard-key-margins',   path: '/dashboard',    wait: 2200, target: { text: 'Key margins', card: true } },
  { file: 'epos-02-dashboard-revenue-chart',  path: '/dashboard',    wait: 2200, target: { text: 'Revenue through the day', card: true } },
  { file: 'epos-03-dashboard-best-sellers',   path: '/dashboard',    wait: 2200, target: { text: 'Best sellers today', card: true } },
  { file: 'epos-04-pnl-statement',            path: '/pnl',          click: 'This month', wait: 900, target: { text: 'P&L statement', card: true } },
  { file: 'epos-05-pnl-margin-cards',         path: '/pnl',          click: 'This month', wait: 900, target: { selector: '[class*="sm:grid-cols-3"]' } },
  { file: 'epos-06-analytics-labour',         path: '/analytics',    wait: 2600, target: { text: 'Labour & food cost % of revenue', card: true } },
  { file: 'epos-07-analytics-peak-hour',      path: '/analytics',    wait: 2600, target: { text: 'Peak hour', card: true } },
  { file: 'epos-08-orders-summary',           path: '/orders',       wait: 1000, target: { text: 'Avg order', card: true } },
  { file: 'epos-09-orders-card-share',        path: '/orders',       wait: 1000, target: { text: 'Card share', card: true } },
  { file: 'epos-10-inventory-low-stock',      path: '/inventory',    wait: 900, target: { text: 'Low stock', card: true } },
  { file: 'epos-11-inventory-level-vs-par',   path: '/inventory',    wait: 900, target: { text: 'Level vs par', card: true } },
  { file: 'epos-12-recipes-foodcost',         path: '/recipes',      wait: 900, target: { text: 'Margherita (12")', card: true } },
  { file: 'epos-13-waste-cost',               path: '/waste',        wait: 800, target: { text: 'Waste cost', card: true } },
  { file: 'epos-14-waste-top-reason',         path: '/waste',        wait: 800, target: { text: 'Top reason', card: true } },
  { file: 'epos-15-staff-wage-bill',          path: '/staff',        wait: 800, target: { text: 'Est. weekly wage bill', card: true } },
  { file: 'epos-16-staff-team-size',          path: '/staff',        wait: 800, target: { text: 'Team size', card: true } },
  { file: 'epos-17-schedule-timeoff',         path: '/schedule',     wait: 800, target: { text: 'Time off this period', card: true } },
  { file: 'epos-18-checklists-today',         path: '/checklists',   wait: 800, target: { text: "Today's checklists", card: true } },
  { file: 'epos-19-bookings-reservations',    path: '/bookings',     wait: 800, target: { text: 'Reservations', card: true } },
  { file: 'epos-20-bookings-free-tables',     path: '/bookings',     wait: 800, target: { text: 'Free tables', card: true } },
  { file: 'epos-21-recommendations',          path: '/recommendations', wait: 800, target: { selector: '[class*="rounded-lg"]', nth: 0 } },
  { file: 'epos-22-forecasting-inventory',    path: '/forecasting',  wait: 800, target: { text: 'Inventory forecast', card: true } },
  { file: 'epos-23-forecasting-staffing',     path: '/forecasting',  wait: 800, target: { text: 'Staffing suggestions', card: true } },
  { file: 'epos-24-marketing-campaigns',      path: '/marketing',    wait: 800, target: { text: 'Campaigns', card: true } },
  { file: 'epos-25-billing-plan',             path: '/billing',      wait: 800, target: { text: 'Current plan', card: true } },
  { file: 'epos-26-billing-invoices',         path: '/billing',      wait: 800, target: { text: 'Invoice history', card: true } },
  { file: 'epos-27-expenses-by-category',     path: '/expenses',     wait: 800, target: { text: 'By category', card: true } },
  { file: 'epos-28-integrations-order-mix',   path: '/integrations', wait: 800, target: { text: "Today's order mix by channel", card: true } },
  { file: 'epos-29-permissions',              path: '/permissions',  wait: 800, target: { selector: '[class*="rounded-lg"]', nth: 0 } },
  { file: 'epos-30-settings-business',        path: '/settings',     wait: 800, target: { text: 'Business name', card: true } },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb'],
})

const failed = []

// Sign in once; the Supabase session lands in localStorage and is shared
// across all pages opened in this same browser profile.
{
  const login = await browser.newPage()
  await login.setViewport({ width: 1600, height: 1200, deviceScaleFactor: 2 })
  await login.goto(BASE + '/login', { waitUntil: 'networkidle0', timeout: 30000 })
  await login.type('#email', LOGIN_EMAIL)
  await login.type('#password', LOGIN_PASSWORD)
  await Promise.all([
    login.waitForFunction(() => !location.pathname.startsWith('/login'), { timeout: 15000 }),
    login.click('button[type="submit"]'),
  ])
  await login.close()
}

for (const hero of HEROES) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1600, height: 1200, deviceScaleFactor: 2 })

  try {
    await page.goto(BASE + hero.path, { waitUntil: 'networkidle0', timeout: 30000 })
  } catch {
    await page.goto(BASE + hero.path, { waitUntil: 'domcontentloaded', timeout: 30000 })
  }

  if (hero.click) {
    try {
      await page.evaluate((t) => {
        const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
        if (el) el.click()
      }, hero.click)
    } catch {}
  }

  await sleep(hero.wait)

  const rect = await page.evaluate((target) => {
    let el = null
    if (target.selector) {
      const all = [...document.querySelectorAll(target.selector)]
      el = all[target.nth ?? 0] || null
    } else if (target.text) {
      const all = [...document.querySelectorAll('body *')]
      const matches = all.filter((e) => e.textContent && e.textContent.includes(target.text))
      el = matches.find((e) => ![...e.children].some((c) => c.textContent && c.textContent.includes(target.text)))
        || matches[matches.length - 1]
      if (el && target.card) el = el.closest('[class*="rounded-lg"]') || el
    }
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  }, hero.target)

  if (!rect || rect.width < 4 || rect.height < 4) {
    console.log('✗', hero.file, '(target not found)')
    failed.push(hero.file)
    await page.close()
    continue
  }

  const clip = {
    x: Math.max(0, rect.x - PAD),
    y: Math.max(0, rect.y - PAD),
    width: Math.round(rect.width + PAD * 2),
    height: Math.round(rect.height + PAD * 2),
  }
  await page.screenshot({ path: join(OUT, `${hero.file}.png`), clip, captureBeyondViewport: true })
  console.log('✓', hero.file)
  await page.close()
}

await browser.close()
console.log('\nHero crops saved to:', OUT)
if (failed.length) console.log('Failed:', failed.join(', '))
