import { useEffect, useMemo, useState } from 'react'
import { Megaphone, Plus, Phone, Check, Trash2, Pencil, TrendingUp, PhoneIncoming } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import { gbp, cn } from '@/lib/utils'
import { loadOrders } from '@/lib/ordersStore'
import { loadCampaigns, saveCampaign, deleteCampaign, campaignStats, syncCampaigns, SEGMENTS, DEFAULT_SMS_RATE } from '@/lib/campaignsStore'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import GlowIcon from '@/components/ui/GlowIcon'
import EmptyState from '@/components/ui/EmptyState'

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

function CampaignModal({ locationId, editing, onClose, onSaved }) {
  const isAll = locationId === ALL_LOCATIONS_ID
  const [f, setF] = useState(editing || {
    name: '', message: '', segment: SEGMENTS[0], promoCode: '', discount: '',
    scheduleAt: '', smsCount: '', smsRate: DEFAULT_SMS_RATE,
    locationId: isAll ? LOCATIONS[0].id : locationId,
  })
  const [err, setErr] = useState(null)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const save = () => {
    if (!f.name.trim() || !f.message.trim()) { setErr('Name and message are required.'); return }
    saveCampaign({ ...f, smsCount: Number(f.smsCount) || 0, smsRate: Number(f.smsRate) || DEFAULT_SMS_RATE, status: 'scheduled' })
    onSaved()
  }
  return (
    <Modal title={editing ? 'Edit campaign' : 'New campaign'} onClose={onClose} wide>
      <div className="space-y-3">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Campaign name</label><input className={cn(INPUT, 'mt-1')} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Rainy Day 15% Off" /></div>
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Message</label><textarea className={cn(INPUT, 'mt-1 h-20 py-2')} value={f.message} onChange={(e) => set('message', e.target.value)} placeholder="Hi! 15% off today with code RAIN15…" /></div>
          <div><label className="text-xs text-muted-foreground">Audience segment</label><select className={cn(INPUT, 'mt-1')} value={f.segment} onChange={(e) => set('segment', e.target.value)}>{SEGMENTS.map((s) => <option key={s}>{s}</option>)}</select></div>
          {isAll && <div><label className="text-xs text-muted-foreground">Location</label><select className={cn(INPUT, 'mt-1')} value={f.locationId} onChange={(e) => set('locationId', e.target.value)}>{activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>}
          <div><label className="text-xs text-muted-foreground">Promo code</label><input className={cn(INPUT, 'mt-1 uppercase')} value={f.promoCode} onChange={(e) => set('promoCode', e.target.value.toUpperCase())} placeholder="RAIN15" /></div>
          <div><label className="text-xs text-muted-foreground">Discount</label><input className={cn(INPUT, 'mt-1')} value={f.discount} onChange={(e) => set('discount', e.target.value)} placeholder="15% or £5" /></div>
          <div><label className="text-xs text-muted-foreground">Schedule</label><input type="datetime-local" className={cn(INPUT, 'mt-1')} value={f.scheduleAt} onChange={(e) => set('scheduleAt', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Recipients (SMS count)</label><input type="number" min="0" className={cn(INPUT, 'mt-1')} value={f.smsCount} onChange={(e) => set('smsCount', e.target.value)} placeholder="0" /></div>
          <div><label className="text-xs text-muted-foreground">£ / SMS</label><input type="number" min="0" step="0.001" className={cn(INPUT, 'mt-1')} value={f.smsRate} onChange={(e) => set('smsRate', e.target.value)} /></div>
        </div>
        <div className="rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2 text-xs text-muted-foreground">Saving schedules the campaign. Actual SMS sending needs a telephony provider (e.g. Twilio) — until connected it shows <span className="font-medium text-foreground">“will send once live.”</span></div>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button><Button size="sm" onClick={save}><Check className="h-3.5 w-3.5" /> Save campaign</Button></div>
      </div>
    </Modal>
  )
}

export default function Marketing() {
  const { locationId } = useApp()
  const [modal, setModal] = useState(null)
  const [tick, setTick] = useState(0)
  const refresh = () => setTick((t) => t + 1)
  useEffect(() => { syncCampaigns().then(refresh) }, [])
  const campaigns = useMemo(() => loadCampaigns(locationId), [locationId, tick])
  const orders = useMemo(() => loadOrders(), [tick])
  const calls = [] // real call log comes from a telephony integration (empty until wired)

  const totals = useMemo(() => {
    let redeemed = 0, revenue = 0, cost = 0
    campaigns.forEach((c) => { const s = campaignStats(c, orders); redeemed += s.redeemed; revenue += s.revenue; cost += s.smsCost })
    return { count: campaigns.length, redeemed, revenue, cost, net: revenue - cost }
  }, [campaigns, orders])

  return (
    <div>
      <PageHeader title="Marketing" description="SMS campaigns, promos & caller-ID">
        <Button size="sm" onClick={() => setModal({})}><Plus className="h-3.5 w-3.5" /> New campaign</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Campaigns</span><GlowIcon icon={Megaphone} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{totals.count || <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Redeemed</span><GlowIcon icon={Check} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{totals.redeemed || <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Revenue driven</span><GlowIcon icon={TrendingUp} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{totals.revenue ? gbp(totals.revenue) : <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Net ROI</span><GlowIcon icon={TrendingUp} size="sm" tone={totals.net >= 0 ? 'success' : 'warning'} /></div><div className={cn('mt-2 text-2xl font-bold tabular-nums', totals.revenue ? (totals.net >= 0 ? 'text-success' : 'text-destructive') : '')}>{totals.revenue ? gbp(totals.net) : <span className="text-muted-foreground/60">—</span>}</div></Card>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Campaigns</h2>
          {campaigns.length === 0 ? (
            <Card className="p-4"><EmptyState icon={Megaphone} title="No campaigns yet" hint="Create a campaign — it schedules for real and sends once a telephony provider is connected." /></Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {campaigns.map((c) => {
                const s = campaignStats(c, orders)
                return (
                  <Card key={c.id} className="p-6">
                    <div className="flex items-start justify-between gap-2">
                      <div><h3 className="font-bold text-foreground">{c.name}</h3><p className="mt-0.5 text-xs text-muted-foreground">{c.segment}{c.promoCode ? ` · code ${c.promoCode}` : ''}{c.discount ? ` · ${c.discount}` : ''}</p></div>
                      <div className="flex items-center gap-1">
                        <Badge variant="warning">Will send once live</Badge>
                        <button onClick={() => setModal({ editing: c })} className="rounded-md p-1.5 text-muted-foreground hover:text-brand-cyanText"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => { deleteCampaign(c.id); refresh() }} className="rounded-md p-1.5 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm text-foreground/80">{c.message}</p>
                    <div className="mt-4 grid grid-cols-4 gap-2 border-t pt-3 text-center">
                      <div><div className="text-[10px] uppercase text-muted-foreground">Recipients</div><div className="text-sm font-bold tabular-nums">{c.smsCount || 0}</div></div>
                      <div><div className="text-[10px] uppercase text-muted-foreground">SMS cost</div><div className="text-sm font-bold tabular-nums">{gbp(s.smsCost, { decimals: 2 })}</div></div>
                      <div><div className="text-[10px] uppercase text-muted-foreground">Redeemed</div><div className="text-sm font-bold tabular-nums">{s.hasData ? s.redeemed : '—'}</div></div>
                      <div><div className="text-[10px] uppercase text-muted-foreground">Net ROI</div><div className={cn('text-sm font-bold tabular-nums', s.hasData ? (s.net >= 0 ? 'text-success' : 'text-destructive') : 'text-muted-foreground/60')}>{s.hasData ? gbp(s.net) : '—'}</div></div>
                    </div>
                    {!s.hasData && <p className="mt-2 text-[11px] text-muted-foreground">Redemptions + ROI appear once orders use code <span className="font-medium">{c.promoCode || '—'}</span>.</p>}
                  </Card>
                )
              })}
            </div>
          )}
        </div>

        <Card className="p-6">
          <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base"><PhoneIncoming className="h-4 w-4 text-brand-cyanText" /> Caller-ID · call log</CardTitle>
            <Badge variant="secondary">Telephony not connected</Badge>
          </CardHeader>
          {calls.length === 0 ? (
            <EmptyState icon={Phone} title="No calls yet — connect telephony" hint="Incoming caller number, matched customer, time and any linked order/booking appear here once a caller-ID / telephony provider is connected (integration point stubbed)." />
          ) : null}
        </Card>
      </div>

      {modal && <CampaignModal locationId={locationId} editing={modal.editing} onClose={() => setModal(null)} onSaved={() => { setModal(null); refresh() }} />}
    </div>
  )
}
