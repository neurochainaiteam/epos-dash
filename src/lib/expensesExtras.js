// ---------------------------------------------------------------------------
// Expenses extras. Recurring expenses are now MATERIALISED as real rows in the
// DB (see db.insertRecurringExpense) — the localStorage recurring-template
// helpers below are retained only for backward compatibility and are no longer
// wired into the Expenses page.
//
// Receipts: kept as an instant local data-URL preview AND uploaded (best-effort)
// to the private Supabase Storage bucket `receipts`, with the object path
// recorded in expenses.receipt_url (migration 0010). Browser uploads need a
// storage.objects RLS policy for the bucket (see GO-LIVE-CHECKLIST §4) — until
// that's added the upload no-ops and the local preview is used.
// ---------------------------------------------------------------------------
import { supabase } from '@/lib/supabase'

const REC_KEY = 'neurochain.expenseRecurring'
const RCPT_KEY = 'neurochain.expenseReceipts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)
function dataUrlToBlob(dataUrl) {
  try {
    const [meta, b64] = String(dataUrl).split(',')
    const mime = (meta.match(/:(.*?);/) || [])[1] || 'application/octet-stream'
    const bin = atob(b64); const arr = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
    return new Blob([arr], { type: mime })
  } catch { return null }
}

function read(key, f) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : f } catch { return f } }
function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* quota */ } }
function id() { try { return crypto.randomUUID() } catch { return `e_${Date.now()}_${Math.round(Math.random() * 1e6)}` } }
const toStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const loadRecurring = () => read(REC_KEY, [])
export function addRecurring(t) { const all = read(REC_KEY, []); const rec = { id: id(), active: true, ...t }; all.push(rec); write(REC_KEY, all); return rec }
export function stopRecurring(rid) { write(REC_KEY, read(REC_KEY, []).map((t) => (t.id === rid ? { ...t, active: false } : t))) }
export function deleteRecurring(rid) { write(REC_KEY, read(REC_KEY, []).filter((t) => t.id !== rid)) }

// Generate virtual dated expense instances for a recurring template within
// [start,end] (both YYYY-MM-DD). period = 'monthly' | 'annual'.
export function generateInstances(template, startStr, endStr) {
  if (!template.active) return []
  const out = []
  const start = new Date(`${startStr}T00:00:00`)
  const end = new Date(`${endStr}T00:00:00`)
  const from = new Date(`${(template.startDate || startStr)}T00:00:00`)
  let d = new Date(Math.max(from.getTime(), new Date(start.getFullYear(), start.getMonth(), from.getDate()).getTime()))
  d = new Date(from)
  // walk forward from the template start to `end`, stepping by period
  let guard = 0
  while (d <= end && guard++ < 600) {
    if (d >= start) {
      out.push({ id: `${template.id}-${toStr(d)}`, date: toStr(d), category: template.category, vendor: template.vendor, amount: Number(template.amount) || 0, location: template.location, note: 'Recurring', recurring: true, recurrenceId: template.id })
    }
    if (template.period === 'annual') d.setFullYear(d.getFullYear() + 1)
    else d.setMonth(d.getMonth() + 1)
  }
  return out
}

export const loadReceipts = () => read(RCPT_KEY, {})
export function saveReceipt(expenseId, dataUrl) {
  const all = read(RCPT_KEY, {}); all[expenseId] = dataUrl; write(RCPT_KEY, all) // instant local preview
  // Best-effort durable upload to the private 'receipts' bucket + record path.
  const blob = dataUrlToBlob(dataUrl)
  if (blob && isUuid(expenseId)) {
    const ext = (blob.type.split('/')[1] || 'bin').split('+')[0]
    const path = `${expenseId}.${ext}`
    supabase.storage.from('receipts').upload(path, blob, { upsert: true, contentType: blob.type }).then(({ error }) => {
      if (error) { console.warn('[receipts] upload failed (kept local preview):', error.message); return }
      supabase.from('expenses').update({ receipt_url: path }).eq('id', expenseId).then(({ error: e2 }) => { if (e2) console.warn('[receipts] receipt_url update failed:', e2.message) })
    })
  }
}
