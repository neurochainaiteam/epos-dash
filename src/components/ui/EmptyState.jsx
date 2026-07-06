import { cn } from '@/lib/utils'

// Shared, honest empty state — used wherever there's no real data yet (charts,
// lists, tiles). Keeps the frame tidy instead of showing a fabricated value or
// a broken/blank element. Matches the app's light-card + muted-text language.
export default function EmptyState({ title, hint, icon: Icon, className, height }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 bg-background/30 px-4 py-8 text-center',
        className,
      )}
      style={height ? { height } : undefined}
    >
      {Icon && <Icon className="mb-2 h-6 w-6 text-muted-foreground/40" />}
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-xs text-muted-foreground/70">{hint}</p>}
    </div>
  )
}
