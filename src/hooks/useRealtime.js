import { useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'

// Subscribe to live DB changes on one or more tables and run `onChange` whenever a
// row the current user can see is inserted/updated/deleted. The org walls (RLS)
// automatically scope events per client, and for a platform admin they follow
// whichever client is being viewed. The callback is held in a ref so ordinary
// re-renders don't tear down and rebuild the subscription. Bursts (e.g. an order
// plus its line items) are debounced into a single refresh.
export function useRealtime(tables, onChange) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = (Array.isArray(tables) ? tables : [tables]).join(',')
  useEffect(() => {
    const list = key.split(',')
    let timer = null
    const channel = supabase.channel(`rt:${key}:${Math.round(performance.now())}`)
    list.forEach((t) => channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => {
      clearTimeout(timer)
      timer = setTimeout(() => cb.current && cb.current(), 250)
    }))
    channel.subscribe()
    return () => { clearTimeout(timer); supabase.removeChannel(channel) }
  }, [key])
}
