import { useCallback, useEffect, useRef, useState } from 'react'

// ---- Opt-in stale-while-revalidate cache --------------------------------------
// Keyed by an explicit cacheKey the caller passes. Entries are tagged with a
// "generation" that is bumped (and the whole cache cleared) on sign-out and on
// every client-switch — so a NeuroChain super-admin hopping between clients, or a
// new sign-in, can NEVER be shown another tenant's cached rows. Short TTL + always
// revalidating in the background keeps data live.
const _cache = new Map()
let _gen = 0
const TTL_MS = 20_000
export function bustQueryCache() { _gen += 1; _cache.clear() }

/**
 * Generic async-fetch hook.
 *   const { data, loading, error, refetch } = useQuery(() => db.fetchOrders(loc), [loc])
 * `fn` resolves to { data, error } (Supabase style) or throws.
 * Optional `cacheKey`: enables stale-while-revalidate — a fresh cached value shows
 * instantly (no spinner) while a background refetch keeps it current.
 */
export function useQuery(fn, deps, cacheKey) {
  const cached = cacheKey && _cache.get(cacheKey)
  const fresh = cached && cached.gen === _gen && (Date.now() - cached.ts) < TTL_MS
  const [data, setData] = useState(fresh ? cached.data : null)
  const [loading, setLoading] = useState(!fresh)
  const [error, setError] = useState(null)
  const fnRef = useRef(fn)
  fnRef.current = fn

  const run = useCallback(() => {
    let cancelled = false
    const hit = cacheKey && _cache.get(cacheKey)
    const isFresh = hit && hit.gen === _gen && (Date.now() - hit.ts) < TTL_MS
    if (isFresh) { setData(hit.data); setError(null); setLoading(false) }  // show cached now…
    else setLoading(true)
    fnRef.current()                                                        // …and always revalidate
      .then(({ data: d, error: e }) => {
        if (cancelled) return
        if (e) setError(e.message || 'Failed to load data')
        else { setData(d); setError(null); if (cacheKey) _cache.set(cacheKey, { data: d, ts: Date.now(), gen: _gen }) }
        setLoading(false)
      })
      .catch((err) => { if (!cancelled) { setError(err?.message || 'Failed to load data'); setLoading(false) } })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => run(), [run])

  const mutate = useCallback((updater) => {
    setData((prev) => (typeof updater === 'function' ? updater(prev) : updater))
  }, [])

  return { data, loading, error, refetch: run, mutate }
}
