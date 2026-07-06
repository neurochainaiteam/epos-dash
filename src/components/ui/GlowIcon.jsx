import { cn } from '@/lib/utils'

// ---------------------------------------------------------------------------
// GlowIcon — the single source of truth for the app's "glowing icon tile".
//
// Renders a lucide icon inside the pale-cyan, soft-neon-glow rounded square
// first used on the Recommendations cards. Centralised here so the glow lives
// in ONE place (the `.icon-glow` box-shadow token in index.css) rather than
// being copy-pasted across pages.
//
// Props:
//   icon        lucide-react component (required)
//   size        'xs' | 'sm' | 'md' | 'lg'   (default 'md')
//   glow        boolean — outer halo on/off  (default true)
//   tone        'cyan' (default) | 'success' | 'warning'  — for status tiles
//   className / iconClassName  escape hatches
//
// Use it for meaningful section / feature / stat icons — NOT tiny utility
// glyphs (chevrons, close X's, inline text icons); those stay bare.
// ---------------------------------------------------------------------------

const SIZES = {
  xs: { box: 'h-7 w-7 rounded-lg',   icon: 'h-3.5 w-3.5' },
  sm: { box: 'h-8 w-8 rounded-lg',   icon: 'h-4 w-4' },
  md: { box: 'h-11 w-11 rounded-xl', icon: 'h-[22px] w-[22px]' },
  lg: { box: 'h-12 w-12 rounded-2xl', icon: 'h-6 w-6' },
}

const TONES = {
  cyan:        'bg-brand-cyan/10 text-brand-cyanText ring-brand-cyan/25',
  success:     'bg-success/15 text-success ring-success/25',
  warning:     'bg-warning/15 text-warning ring-warning/25',
  destructive: 'bg-destructive/15 text-destructive ring-destructive/25',
}

export default function GlowIcon({
  icon: Icon,
  size = 'md',
  glow = true,
  tone = 'cyan',
  className,
  iconClassName,
  ...rest
}) {
  const s = SIZES[size] || SIZES.md
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center ring-1',
        s.box,
        TONES[tone] || TONES.cyan,
        glow && (tone === 'cyan' ? 'icon-glow' : 'icon-glow-soft'),
        className,
      )}
      {...rest}
    >
      {Icon && <Icon className={cn(s.icon, iconClassName)} />}
    </span>
  )
}
