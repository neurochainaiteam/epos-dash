// ---------------------------------------------------------------------------
// parseReceipt — turn a captured EPOS "NEW ORDER" print job into a structured
// order object ready to insert into Supabase (orders + order_line_items +
// line_item_addons).
//
// The till prints labelled tickets over the network (raw ESC/POS on TCP :9100).
// This strips the ESC/POS control bytes and reads the labelled fields. The
// ticket carries a time but no date, so the capture date is stamped on.
//
// Tuned to the observed Smethwick format. If other receipts differ (multi-item,
// add-ons/modifiers, dine-in) send samples and adjust the ITEMS handling —
// everything else is label-driven and stable.
// ---------------------------------------------------------------------------

const MONEY = /£?\s*(\d+\.\d{2})/
const ITEM_LINE = /^\s*(\d+)\s*x\s+(.*?)\s*(?:£\s*(\d+\.\d{2}))?\s*$/i
const SEP = /^[-=_\s]*$/
const CHANNEL_MAP = { delivery: 'delivery', collection: 'takeaway', takeaway: 'takeaway', 'dine in': 'dine-in', 'dine-in': 'dine-in', 'eat in': 'dine-in', online: 'online' }

// Decode (ESC/POS default codepage) + strip control bytes, keep printable text.
function cleanLines(raw) {
  const text = (Buffer.isBuffer(raw) ? raw.toString('latin1') : String(raw)).replace(/\r\n?/g, '\n')
  return text.split('\n').map((line) =>
    [...line].filter((ch) => ch === '\t' || (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) < 127)).join('').replace(/\s+$/, ''),
  )
}
const field = (line) => (line.includes(':') ? line.slice(line.indexOf(':') + 1).trim() : '')

export function parseReceipt(raw, { captureDate = new Date(), locationId = 'smethwick' } = {}) {
  const pad = (n) => String(n).padStart(2, '0')
  const dateStr = `${captureDate.getFullYear()}-${pad(captureDate.getMonth() + 1)}-${pad(captureDate.getDate())}`

  const order = {
    location_id: locationId, reference: null, time: null, date: dateStr,
    channel: 'takeaway', status: 'new', payment: 'Card',
    customer_name: '', customer_phone: '', notes: '', total: 0, lines: [],
  }
  let address = '', inItems = false, cur = null

  for (const line of cleanLines(raw)) {
    const low = line.toLowerCase().trim()
    if (!low) continue

    if (low.startsWith('order #')) order.reference = field(line).replace(/[^0-9A-Za-z-]/g, '') || null
    else if (low.startsWith('time')) { const t = field(line); order.time = t.length >= 5 ? t.slice(0, 5) : t }
    else if (low.startsWith('name')) order.customer_name = field(line)
    else if (low.startsWith('phone')) order.customer_phone = field(line)
    else if (low.startsWith('type')) { const v = field(line).toLowerCase(); order.channel = CHANNEL_MAP[v] || v }
    else if (low.startsWith('address')) address = field(line)
    else if (low.startsWith('total')) { const m = line.match(MONEY); if (m) order.total = parseFloat(m[1]); inItems = false; cur = null }
    else if (low.startsWith('notes')) {
      const note = field(line)
      if (['card', 'cash'].includes(note.toLowerCase())) order.payment = note[0].toUpperCase() + note.slice(1).toLowerCase()
      else order.notes = note
      inItems = false; cur = null
    } else if (low.startsWith('items')) inItems = true
    else if (inItems) {
      if (SEP.test(line)) continue
      const qm = line.match(/^\s*(\d+)\s*x\s+(.*)$/i)
      if (qm) {
        const qty = parseInt(qm[1], 10)
        let rest = qm[2]
        const pm = rest.match(/(\d+\.\d{2})\s*$/)      // trailing amount (currency symbol already stripped)
        let price = null
        if (pm) { price = parseFloat(pm[1]); rest = rest.slice(0, pm.index) }
        const name = rest.replace(/[£\s]+$/, '').trim()
        cur = { item_name: name, qty, unit_price: price, line_total: price != null ? price * qty : null, addons: [] }
        order.lines.push(cur)
      } else if (cur) {
        // indented continuation line = a modifier / add-on
        const pm = line.match(/(\d+\.\d{2})\s*$/)
        const price = pm ? parseFloat(pm[1]) : 0
        const name = (pm ? line.slice(0, pm.index) : line).replace(/^[\s+\-\t]+|[£\s+\-\t]+$/g, '').trim()
        if (name) cur.addons.push({ name, price })
      }
    }
  }

  // "Address: Collection" means the customer collects → takeaway.
  if (address.trim().toLowerCase() === 'collection') order.channel = 'takeaway'
  else if (address.trim()) order.notes = (order.notes ? order.notes + ' | ' : '') + 'Addr: ' + address

  order.qty = order.lines.reduce((s, l) => s + l.qty, 0)
  if (order.customer_phone) order.notes = (order.notes ? order.notes + ' | ' : '') + 'Tel: ' + order.customer_phone
  return order
}

// --- self-test against the captured Smethwick receipt ------------------------
if (import.meta.url === `file://${process.argv[1]}`) {
  const SAMPLE = `
        *** NEW ORDER ***
        ------------------

Order #: 72
Time:    15:33:52
Name:    saved
Phone:   +447923696487
Type:    delivery
Address: Collection
--------------------------------

ITEMS:
  1x Tandoori Chicken (15")            £12.49
--------------------------------

TOTAL: £12.49
--------------------------------

Notes: card

        Thank you!
`
  console.log(JSON.stringify(parseReceipt(SAMPLE, { captureDate: new Date(2026, 6, 3, 15, 33) }), null, 2))
}
