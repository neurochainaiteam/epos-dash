import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Loader2, KeyRound, CheckCircle2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import BrandMark from '@/components/BrandMark'

// Landing page for the emailed invite / password-reset link. Supabase processes
// the token in the URL and establishes a short-lived session; the invitee then
// CHOOSES THEIR OWN password here. On success they go to sign-in.
export default function SetPassword() {
  const navigate = useNavigate()
  const [ready, setReady] = useState(false)   // is there a valid invite/recovery session?
  const [checking, setChecking] = useState(true)
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)

  // The supabase client (detectSessionInUrl) exchanges the invite token for a
  // session on load. Confirm one exists before showing the form.
  useEffect(() => {
    let active = true
    const settle = (session) => { if (!active) return; setReady(!!session); setChecking(false) }
    supabase.auth.getSession().then(({ data }) => settle(data?.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => { if (session) settle(session) })
    // Fail open after a moment if no auth event arrives (expired/!invalid link).
    const t = setTimeout(() => { if (active) setChecking(false) }, 4000)
    return () => { active = false; sub?.subscription?.unsubscribe(); clearTimeout(t) }
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) return setError('Use at least 8 characters.')
    if (pw !== confirm) return setError('Passwords don’t match.')
    setLoading(true)
    try {
      const { error: upErr } = await supabase.auth.updateUser({ password: pw })
      if (upErr) throw upErr
      setDone(true)
      // Sign out the temporary invite session so they sign in cleanly.
      await supabase.auth.signOut()
      setTimeout(() => navigate('/login', { replace: true }), 1800)
    } catch (err) {
      setError(err.message || 'Could not set your password. The link may have expired.')
    } finally {
      setLoading(false)
    }
  }

  const inputCls = (bad) => cn(
    'h-10 w-full rounded-lg border bg-card px-3.5 pr-10 text-sm text-foreground',
    'placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring',
    bad ? 'border-destructive' : 'border-border',
  )

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Brand panel */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-sidebar p-8 text-white lg:w-[42%] lg:p-12">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-cyan/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-brand-cyan/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/15">
            <BrandMark className="h-8 w-8" />
          </span>
          <div>
            <div className="text-lg font-bold tracking-tight">NeuroChain <span className="text-gradient">Ai</span></div>
            <div className="text-xs text-sidebar-foreground">Operations &amp; P&amp;L</div>
          </div>
        </div>
        <div className="relative my-10 max-w-md">
          <h1 className="text-3xl font-bold leading-tight tracking-tight lg:text-4xl">
            Welcome aboard.{' '}<span className="text-gradient">Set your password to get started.</span>
          </h1>
          <p className="mt-4 text-sidebar-foreground">
            You’ve been invited to your team’s NeuroChain Ai dashboard. Choose a password
            below — only you will know it — and you’ll be signed in with the right access.
          </p>
        </div>
        <div className="relative text-xs text-sidebar-foreground/70">
          NeuroChain Ai Group Ltd &copy; {new Date().getFullYear()}
        </div>
      </div>

      {/* Form panel */}
      <div className="flex flex-1 items-center justify-center bg-background p-6 sm:p-10">
        <div className="w-full max-w-sm">
          {checking ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Verifying your invite…
            </div>
          ) : done ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-foreground">
                <CheckCircle2 className="h-6 w-6 text-brand-cyan" />
                <h2 className="text-xl font-bold tracking-tight">Password set</h2>
              </div>
              <p className="text-sm text-muted-foreground">Taking you to sign in…</p>
            </div>
          ) : !ready ? (
            <div className="space-y-3">
              <h2 className="text-2xl font-bold tracking-tight">Link expired or invalid</h2>
              <p className="text-sm text-muted-foreground">
                This invite link isn’t valid anymore. Ask your manager to send a fresh invite.
              </p>
              <button onClick={() => navigate('/login')} className="text-sm font-semibold text-brand-cyan hover:underline">
                Go to sign in
              </button>
            </div>
          ) : (
            <>
              <div className="mb-8 flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-brand-cyan" />
                <h2 className="text-2xl font-bold tracking-tight">Choose your password</h2>
              </div>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="pw" className="text-sm font-medium text-foreground">New password</label>
                  <div className="relative">
                    <input id="pw" type={showPw ? 'text' : 'password'} autoComplete="new-password" required
                      value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters"
                      className={inputCls(error)} />
                    <button type="button" onClick={() => setShowPw((v) => !v)} tabIndex={-1}
                      className="absolute inset-y-0 right-3 flex items-center text-muted-foreground hover:text-foreground">
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="confirm" className="text-sm font-medium text-foreground">Confirm password</label>
                  <input id="confirm" type={showPw ? 'text' : 'password'} autoComplete="new-password" required
                    value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Re-enter password"
                    className={inputCls(error)} />
                </div>
                {error && (
                  <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">{error}</p>
                )}
                <button type="submit" disabled={loading || !pw || !confirm}
                  className={cn('flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all',
                    'bg-brand-gradient text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-60',
                    'hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {loading ? 'Setting password…' : 'Set password & continue'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
