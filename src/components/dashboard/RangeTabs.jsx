import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PNL_RANGES } from '@/lib/period'

// The app-wide time-range selector — ONE reusable dropdown (was pill buttons).
// Full range set (Today … Projected), driven by the shared period helper so
// every page stays consistent. Change it here, it updates everywhere.
// Kept the name/props (range, setRange) so existing imports keep working.
export default function RangeTabs({ range, setRange, className }) {
  return (
    <div className={cn('relative inline-flex', className)}>
      <select
        value={range}
        onChange={(e) => setRange(e.target.value)}
        className="h-9 appearance-none rounded-lg border border-border bg-card pl-3 pr-8 text-sm font-medium text-foreground transition-colors hover:border-brand-cyan/40 focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20"
      >
        {PNL_RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}
