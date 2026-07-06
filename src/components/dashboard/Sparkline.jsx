import { cn } from '@/lib/utils'

// Tiny inline-SVG sparkline for the KPI tiles — no chart lib, cheap to render.
// `data` is an array of numbers (one per day/point). Needs ≥2 points to draw.
export default function Sparkline({ data, className, height = 30, muted = false }) {
  const vals = (data || []).map((v) => Number(v) || 0)
  if (vals.length < 2) return null

  const w = 100
  const h = height
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  const x = (i) => (i / (vals.length - 1)) * w
  const y = (v) => h - 2 - ((v - min) / span) * (h - 4)
  const line = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')
  const area = `0,${h} ${line} ${w},${h}`
  const stroke = muted ? 'hsl(var(--muted-foreground))' : 'hsl(var(--brand-cyan))'

  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn('w-full', className)} style={{ height }} aria-hidden>
      <polygon points={area} fill={stroke} opacity={muted ? 0.06 : 0.1} />
      <polyline points={line} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={muted ? 0.5 : 1} />
    </svg>
  )
}
