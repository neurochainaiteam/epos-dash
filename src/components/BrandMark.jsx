// ---------------------------------------------------------------------------
// NeuroChain Ai brand mark — the real logo asset (also used by the sidebar),
// not a placeholder.
// ---------------------------------------------------------------------------
import logoIcon from '@/assets/neurochain-logo-icon.png'

export default function BrandMark({ className = 'h-9 w-9', title = 'NeuroChain Ai' }) {
  return <img src={logoIcon} alt={title} className={`${className} object-contain`} />
}
