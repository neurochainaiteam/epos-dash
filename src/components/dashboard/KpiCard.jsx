import { ArrowDownRight, ArrowUpRight, Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import Sparkline from '@/components/dashboard/Sparkline'

/**
 * Headline KPI tile with period-over-period trend + sparkline.
 *
 * Props:
 *   trend        % change vs the comparable previous period (number | null)
 *   favourable   is that change good? (bool | null) — colours the trend green
 *                when true / red when false, regardless of arrow direction, so
 *                a falling cost (down = good) reads green.
 *   comparison   short, single-line label e.g. "vs last week"
 *   sparkline    number[] trend across the selected range (optional)
 *   empty        true → no real data for this window: show "—" + "no prior
 *                data", no sparkline. Honest empty state, never a fake number.
 *   gated        true → hide the value behind a lock (role-restricted)
 *   navigates    show the box-arrow page-nav cue on hover
 *
 * The trend caption is forced onto ONE line (whitespace-nowrap) with the
 * comparison text truncating on narrow tiles, so the row stays even everywhere.
 */
export default function KpiCard({
  label, value, icon: Icon, highlight = false, navigates = false,
  trend = null, favourable = null, comparison, sparkline = null,
  empty = false, gated = false,
}) {
  const hasTrend = !empty && !gated && typeof trend === 'number' && isFinite(trend)
  const up = hasTrend && trend > 0
  const trendColor = favourable == null
    ? 'text-muted-foreground'
    : favourable ? 'text-success' : 'text-destructive'

  return (
    <Card className={cn('group p-6', highlight && 'ring-1 ring-primary/30')}>
      <div className="flex items-start justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        {Icon && <GlowIcon icon={Icon} size="sm" />}
      </div>

      <div className="mt-2">
        {gated ? (
          <span className="inline-flex items-center gap-1.5 text-2xl font-bold text-muted-foreground"><Lock className="h-4 w-4" /> —</span>
        ) : empty ? (
          <span className="text-2xl font-bold tabular-nums text-muted-foreground/60">—</span>
        ) : (
          <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">{value}</span>
        )}
      </div>

      {hasTrend && sparkline && sparkline.length >= 2 && (
        <div className="mt-2"><Sparkline data={sparkline} /></div>
      )}

      {/* Trend caption — single line, uniform, left-aligned across every tile. */}
      <div className="mt-1.5 flex h-4 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs">
        {gated ? (
          <span className="text-muted-foreground">Restricted</span>
        ) : hasTrend ? (
          <>
            <span className={cn('inline-flex shrink-0 items-center gap-0.5 font-semibold tabular-nums', trendColor)}>
              {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
              {Math.abs(trend).toFixed(1)}%
            </span>
            {comparison && <span className="truncate text-muted-foreground">{comparison}</span>}
          </>
        ) : (
          <span className="text-muted-foreground">no prior data</span>
        )}
        {navigates && !gated && (
          <GoToPageLink iconOnly className="ml-auto shrink-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        )}
      </div>
    </Card>
  )
}
