import { ExternalLink } from 'lucide-react'
import { cn } from '@/lib/utils'

// ---------------------------------------------------------------------------
// GoToPageLink — the ONE affordance for "this navigates to another page".
//
// Renders a short label followed by the Lucide `ExternalLink` icon (the
// box-with-outward-arrow, as first used on the "Open Orders" button). This is
// the single source of truth for the page-navigation icon: change it here and
// every nav button/link/section-card updates at once.
//
// Use it ONLY on things that route to a DIFFERENT page (nav buttons, "View X"
// links, section cards, clickable tiles that navigate). Do NOT use it on:
//   - modal/dialog openers (Add item, Add Recipe, detail popups)
//   - submit/save/cancel or inline-action buttons
//   - inline expanders / toggles
// Those keep their own styling; the box-arrow specifically means "leaves here".
//
// `iconOnly` drops the label (for compact stat tiles that navigate but have no
// room for text). Pair with `group` on the parent for the subtle hover nudge.
// ---------------------------------------------------------------------------
export default function GoToPageLink({ label = 'Go to page', iconOnly = false, className, iconClassName, ...rest }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-semibold text-brand-cyanText',
        className,
      )}
      {...rest}
    >
      {!iconOnly && label}
      <ExternalLink
        className={cn('h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5', iconClassName)}
      />
    </span>
  )
}
