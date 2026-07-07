// ---------------------------------------------------------------------------
// Campaigns / promos store — the SINGLE source of truth for marketing
// campaigns + promo codes. Read by the Marketing page AND the Analytics
// promo-performance block (one system, not two). localStorage until migration
// 0011 is applied. Starts EMPTY → empty states, no demo data.
//
// Redemptions + ROI are computed from REAL orders that used a campaign's promo
// code (order.promoCode). Until Orders capture a promo code, redemptions read 0
// and the ROI block shows an empty state — never fabricated.
//
// HYBRID PERSISTENCE (migration 0011 applied 2026-07-02): saveCampaign /
// deleteCampaign write to Supabase `campaigns` (best-effort/background) AND
// localStorage; reads are sync from the cache; syncCampaigns() pulls DB truth in
// on Marketing.jsx mount (merges local-only).
// ---------------------------------------------------------------------------
import { supabase } from '@/lib/supabase'

const KEY = 'neurochain.campaigns'

export const SEGMENTS = ['All opted-in', 'Delivery customers', 'Dine-in regulars', 'Lapsed customers', 'New customers']
export const DEFAULT_SMS_RATE = 0.04 // £/SMS — configurable per campaign

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

function read() { try { const r = localStorage.getItem(KEY); const a = r ? JSON.parse(r) : []; return Array.isArray(a) ? a : [] } catch { return [] } }
function write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* quota */ } }
function id() { try { return crypto.randomUUID() } catch { return `c_${Date.now()}_${Math.round(Math.random() * 1e6)}` } }

const toDb = (c) => ({
  id: c.id, location_id: c.locationId, name: c.name, message: c.message || '',
  segment: c.segment || 'All opted-in', promo_code: c.promoCode || null, discount: c.discount || null,
  schedule_at: c.scheduleAt ? c.scheduleAt : null, sms_count: Number(c.smsCount) || 0,
  sms_rate: Number(c.smsRate) || DEFAULT_SMS_RATE, status: c.status || 'scheduled',
})
const fromDb = (r) => ({
  id: r.id, locationId: r.location_id, name: r.name, message: r.message || '',
  segment: r.segment || 'All opted-in', promoCode: r.promo_code || '', discount: r.discount || '',
  scheduleAt: r.schedule_at || '', smsCount: Number(r.sms_count) || 0,
  smsRate: Number(r.sms_rate) || DEFAULT_SMS_RATE, status: r.status || 'scheduled', createdAt: r.created_at,
})

export function loadCampaigns(locationId) {
  const all = read()
  return locationId && locationId !== 'all' ? all.filter((c) => c.locationId === locationId) : all
}
export function saveCampaign(c) {
  const all = read()
  const rec = { id: c.id || id(), status: c.status || 'scheduled', createdAt: c.createdAt || new Date().toISOString(), ...c }
  const i = all.findIndex((x) => x.id === rec.id)
  if (i >= 0) all[i] = rec; else all.push(rec)
  write(all)
  if (isUuid(rec.id) && rec.locationId && rec.locationId !== 'all') {
    supabase.from('campaigns').upsert(toDb(rec), { onConflict: 'id' })
      .then(({ error }) => { if (error) console.warn('[campaignsStore] saveCampaign → Supabase failed (kept locally):', error.message) })
  }
  return rec
}
export function deleteCampaign(cid) {
  write(read().filter((c) => c.id !== cid))
  if (isUuid(cid)) supabase.from('campaigns').delete().eq('id', cid).then(({ error }) => { if (error) console.warn('[campaignsStore] deleteCampaign → Supabase failed:', error.message) })
}

// Pull DB campaigns into the cache (merge local-only). Call on page mount.
export async function syncCampaigns() {
  try {
    const { data, error } = await supabase.from('campaigns').select('*').order('created_at', { ascending: false })
    if (error) throw error
    const dbRecs = (data || []).map(fromDb)
    const dbIds = new Set(dbRecs.map((r) => r.id))
    const localOnly = read().filter((c) => !dbIds.has(c.id))
    write([...dbRecs, ...localOnly])
  } catch (e) {
    console.warn('[campaignsStore] syncCampaigns failed — using local cache:', e?.message || e)
  }
}

// Integration point — plug a telephony provider (e.g. Twilio) here later. For
// now it only marks the campaign as queued; nothing is actually sent.
export async function sendSMS(/* campaign, recipients */) {
  return { sent: 0, queued: true, note: 'No telephony provider connected — will send once live.' }
}

// Redemption + ROI from REAL orders using the promo code. `orders` = ordersStore.
export function campaignStats(campaign, orders = []) {
  const code = (campaign.promoCode || '').toUpperCase()
  const redeemed = code ? orders.filter((o) => (o.promoCode || '').toUpperCase() === code) : []
  const revenue = redeemed.reduce((s, o) => s + (o.total || 0), 0)
  const smsCost = (Number(campaign.smsCount) || 0) * (Number(campaign.smsRate) || DEFAULT_SMS_RATE)
  const net = revenue - smsCost
  return { redeemed: redeemed.length, revenue, smsCost, net, hasData: redeemed.length > 0 }
}
