import { useEffect, useState } from 'react'
import { Check, Sunrise, Moon, Sparkles, RotateCcw, Repeat, Bell, History, Building2, AlertCircle, Plus, Pencil, Trash2, Lock, ChevronDown, ChevronUp, ListChecks } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { CHECKLIST_TEMPLATE, RECURRENCE_OPTIONS, WEEK_DAYS } from '@/data/mockData'
import { ROLES } from '@/config/roles'
import { cn } from '@/lib/utils'
import { useQuery } from '@/hooks/useQuery'
import { useCanSee } from '@/hooks/useCanSee'
import * as db from '@/lib/db'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import GlowIcon from '@/components/ui/GlowIcon'
import { Skeleton } from '@/components/ui/skeleton'
import { Modal } from '@/components/ui/modal'

const SECTION_ICON = { Opening: Sunrise, Closing: Moon, Cleaning: Sparkles }
const STORAGE_KEY = 'neurochain.checklists'
const HISTORY_PREVIEW = 3

function key(id, i) {
  return `${id}:${i}`
}

// ---- localStorage helpers --------------------------------------------------
function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return { edits: parsed.edits || {}, custom: parsed.custom || [] }
  } catch {
    return { edits: {}, custom: [] }
  }
}

/**
 * Merge persisted edits/custom groups over the built-in CHECKLIST_TEMPLATE so
 * nothing is ever lost. Built-ins keep their section name as a stable id; custom
 * groups carry their own id + directorOnly visibility flag.
 */
function resolveChecklists(store) {
  const builtins = CHECKLIST_TEMPLATE.map((sec) => {
    const edit = store.edits[sec.section]
    return {
      id: sec.section,
      name: edit?.name ?? sec.section,
      tasks: edit?.tasks ?? sec.tasks,
      directorOnly: false,
      builtin: true,
    }
  })
  const custom = store.custom.map((c) => ({
    id: c.id,
    name: c.name,
    tasks: c.tasks || [],
    directorOnly: !!c.directorOnly,
    builtin: false,
  }))
  return [...builtins, ...custom]
}

function Toggle({ on, onClick }) {
  return (
    <button type="button" onClick={onClick} className={cn('toggle-glow relative inline-flex h-5 w-9 items-center rounded-full', on ? 'bg-brand-gradient' : 'bg-muted')}>
      <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white shadow transition', on ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  )
}

// ---- Create / edit modal ---------------------------------------------------
function ChecklistEditor({ mode, initial, onSave, onClose, onDelete }) {
  const [name, setName] = useState(initial.name || '')
  const [tasks, setTasks] = useState(initial.tasks || [])
  const [directorOnly, setDirectorOnly] = useState(!!initial.directorOnly)
  const [newTask, setNewTask] = useState('')
  const builtin = !!initial.builtin
  const showVisibility = mode === 'create' || !builtin

  function addTask() {
    const t = newTask.trim()
    if (!t) return
    setTasks((p) => [...p, t])
    setNewTask('')
  }
  function updateTask(i, v) { setTasks((p) => p.map((t, idx) => (idx === i ? v : t))) }
  function removeTask(i) { setTasks((p) => p.filter((_, idx) => idx !== i)) }

  function save() {
    const cleaned = tasks.map((t) => t.trim()).filter(Boolean)
    if (!name.trim() || cleaned.length === 0) return
    onSave({ name: name.trim(), tasks: cleaned, directorOnly })
  }

  return (
    <Modal title={mode === 'create' ? 'Add checklist' : `Edit "${initial.name}"`} onClose={onClose} wide>
      <div className="space-y-5">
        <label className="block text-sm font-medium text-foreground">
          {mode === 'create' ? 'Heading' : 'Checklist name'}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Finances"
            className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground"
          />
        </label>

        {showVisibility && (
          <label className="block text-sm font-medium text-foreground">
            Who can see this?
            <select
              value={directorOnly ? 'director' : 'everyone'}
              onChange={(e) => setDirectorOnly(e.target.value === 'director')}
              className="mt-1.5 h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground"
            >
              <option value="everyone">Everyone (staff)</option>
              <option value="director">Director only</option>
            </select>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {directorOnly ? 'Only directors will see this checklist (e.g. Finances).' : 'Visible to all staff.'}
            </span>
          </label>
        )}

        <div>
          <div className="text-sm font-medium text-foreground">Tasks</div>
          <div className="mt-2 space-y-2">
            {tasks.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  value={t}
                  onChange={(e) => updateTask(i, e.target.value)}
                  className="h-9 flex-1 rounded-lg border bg-background px-3 text-sm text-foreground"
                />
                <Button variant="ghost" size="sm" onClick={() => removeTask(i)} className="text-destructive">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {tasks.length === 0 && <p className="text-xs text-muted-foreground">No tasks yet — add one below.</p>}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTask() } }}
              placeholder="Add a task…"
              className="h-9 flex-1 rounded-lg border bg-background px-3 text-sm text-foreground"
            />
            <Button variant="outline" size="sm" onClick={addTask}><Plus className="h-3.5 w-3.5" /> Add</Button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t pt-4">
          {mode === 'edit' && !builtin
            ? <Button variant="ghost" size="sm" onClick={onDelete} className="text-destructive"><Trash2 className="h-4 w-4" /> Delete checklist</Button>
            : <span />}
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={!name.trim() || tasks.filter((t) => t.trim()).length === 0}>Save</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default function Checklists() {
  const { role, locationId } = useApp()
  const isDirector = role === ROLES.DIRECTOR
  const canSeeDirectorChecklists = useCanSee('checklists.director')

  // Persisted edits + custom groups (localStorage, merged over the defaults).
  const [store, setStore] = useState(loadStore)
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)) } catch { /* ignore */ }
  }, [store])

  const allChecklists = resolveChecklists(store)
  const visibleChecklists = allChecklists.filter((c) => !c.directorOnly || canSeeDirectorChecklists)

  const [done, setDone] = useState(() => ({ 'Opening:0': true, 'Opening:1': true }))
  const [editor, setEditor] = useState(null) // { mode, target }
  const [showAllHistory, setShowAllHistory] = useState(false)

  const { data: schedulesData, loading: schLoading, error: schError } = useQuery(
    () => db.fetchChecklistSchedules(),
    [],
  )
  const { data: history, loading: histLoading, error: histError } = useQuery(
    () => db.fetchChecklistHistory(locationId),
    [locationId],
  )

  const [localSchedules, setLocalSchedules] = useState(null)
  const schedules = localSchedules ?? (schedulesData || [])

  function toggle(id, i) {
    const k = key(id, i)
    setDone((d) => ({ ...d, [k]: !d[k] }))
  }
  function resetAll() { setDone({}) }

  function updateSchedule(section, patch) {
    setLocalSchedules((prev) => {
      const base = prev ?? (schedulesData || [])
      return base.map((x) => x.section === section ? { ...x, ...patch } : x)
    })
    db.upsertChecklistSchedule(section, patch)
  }

  // ---- persistence handlers (Edit / Add Task / Delete) ---------------------
  function handleSave(payload) {
    if (!editor) return
    if (editor.mode === 'create') {
      const id = `custom-${Date.now()}`
      setStore((s) => ({ ...s, custom: [...s.custom, { id, ...payload }] }))
    } else if (editor.target.builtin) {
      // Built-in: persist only the override (name + tasks); stays visible to all.
      setStore((s) => ({ ...s, edits: { ...s.edits, [editor.target.id]: { name: payload.name, tasks: payload.tasks } } }))
    } else {
      setStore((s) => ({ ...s, custom: s.custom.map((c) => c.id === editor.target.id ? { ...c, ...payload } : c) }))
    }
    setEditor(null)
  }
  function handleDelete() {
    if (!editor || editor.target.builtin) return
    setStore((s) => ({ ...s, custom: s.custom.filter((c) => c.id !== editor.target.id) }))
    setEditor(null)
  }

  const totalTasks = visibleChecklists.reduce((s, c) => s + c.tasks.length, 0)
  const completed  = visibleChecklists.reduce((s, c) => s + c.tasks.filter((_, i) => done[key(c.id, i)]).length, 0)
  const overallPct = totalTasks ? Math.round((completed / totalTasks) * 100) : 0
  const histList   = history || []
  const shownHistory = showAllHistory ? histList : histList.slice(0, HISTORY_PREVIEW)
  const error      = schError || histError

  return (
    <div>
      <PageHeader title="Checklists" description="Opening, closing & cleaning: scheduled, recurring & logged">
        <Badge variant={overallPct === 100 ? 'success' : 'accent'}>{completed}/{totalTasks} done today</Badge>
        <Button variant="outline" size="sm" onClick={resetAll}><RotateCcw className="h-3.5 w-3.5" /> Reset</Button>
        {isDirector && (
          <Button size="sm" onClick={() => setEditor({ mode: 'create', target: { name: '', tasks: [], directorOnly: false } })}>
            <Plus className="h-3.5 w-3.5" /> Add Task
          </Button>
        )}
      </PageHeader>

      <div className="space-y-6 p-5 sm:p-8">
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {/* Today's run — pinned to the top */}
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">Today's checklists</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {visibleChecklists.map((c) => {
              const Icon = SECTION_ICON[c.id] || ListChecks
              const secDone = c.tasks.filter((_, i) => done[key(c.id, i)]).length
              const pct = c.tasks.length ? Math.round((secDone / c.tasks.length) * 100) : 0
              return (
                <Card key={c.id} className="flex flex-col">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <GlowIcon icon={Icon} size="sm" />
                        {c.name}
                        {c.directorOnly && <Badge variant="secondary" className="gap-1"><Lock className="h-3 w-3" /> Director</Badge>}
                      </CardTitle>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold tabular-nums text-muted-foreground">{pct}%</span>
                        {isDirector && (
                          <Button variant="ghost" size="sm" onClick={() => setEditor({ mode: 'edit', target: c })} className="h-7 px-1.5 text-muted-foreground">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className={cn('h-full rounded-full transition-all', pct === 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${pct}%` }} />
                    </div>
                  </CardHeader>
                  <CardContent className="flex-1 space-y-1">
                    {c.tasks.map((task, i) => {
                      const checked = !!done[key(c.id, i)]
                      return (
                        <button key={i} onClick={() => toggle(c.id, i)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/50">
                          <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card')}>
                            {checked && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <span className={cn('text-sm', checked ? 'text-muted-foreground line-through' : 'text-foreground')}>{task}</span>
                        </button>
                      )
                    })}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>

        {/* Schedule / recurrence */}
        <Card className="p-6">
          <CardTitle className="flex items-center gap-2 text-base"><Repeat className="h-4 w-4 text-brand-cyanText" /> Schedule & reminders</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">Set how often each checklist recurs and when the team is reminded.</p>
          {schLoading ? <Skeleton className="mt-4 h-48 w-full" /> : (
            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              {schedules.map((s) => {
                const Icon = SECTION_ICON[s.section] || Check
                return (
                  <div key={s.section} className="rounded-xl border border-border/70 bg-background/40 p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                        <GlowIcon icon={Icon} size="xs" />
                        {s.section}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn('text-[11px] font-medium', s.active ? 'text-brand-cyanText' : 'text-muted-foreground')}>{s.active ? 'Active' : 'Off'}</span>
                        <Toggle on={s.active} onClick={() => updateSchedule(s.section, { active: !s.active })} />
                      </div>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      <label className="block text-xs font-medium text-muted-foreground">Recurrence
                        <select value={s.recurrence || 'Daily'} onChange={(e) => updateSchedule(s.section, { recurrence: e.target.value })} className="mt-1 h-9 w-full rounded-lg border bg-background px-2.5 text-sm text-foreground">
                          {RECURRENCE_OPTIONS.map((r) => <option key={r}>{r}</option>)}
                        </select>
                      </label>
                      {s.recurrence !== 'Daily' && (
                        <label className="block text-xs font-medium text-muted-foreground">Day
                          <select value={s.day || 'Mon'} onChange={(e) => updateSchedule(s.section, { day: e.target.value })} className="mt-1 h-9 w-full rounded-lg border bg-background px-2.5 text-sm text-foreground">
                            {WEEK_DAYS.map((d) => <option key={d}>{d}</option>)}
                          </select>
                        </label>
                      )}
                      <label className="block text-xs font-medium text-muted-foreground">Reminder time
                        <div className="mt-1 flex items-center gap-2 rounded-lg border bg-background px-2.5">
                          <Bell className="h-3.5 w-3.5 text-muted-foreground" />
                          <input type="time" value={s.reminder || '08:00'} onChange={(e) => updateSchedule(s.section, { reminder: e.target.value })} className="h-9 w-full bg-transparent text-sm text-foreground focus:outline-none" />
                        </div>
                      </label>
                      <div className="text-[11px] text-muted-foreground">
                        {s.active ? <>Recurs <span className="font-medium text-foreground">{(s.recurrence || 'Daily').toLowerCase()}</span>{s.recurrence !== 'Daily' ? ` on ${s.day || 'Mon'}` : ''} · reminds at {s.reminder || '08:00'}</> : 'Paused'}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        {/* Completion history — collapsed to recent few, expandable */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 text-brand-cyanText" /> Completion history
              {isDirector && <Badge variant="secondary" className="gap-1"><Building2 className="h-3 w-3" /> All locations</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {histLoading ? <Skeleton className="h-48 w-full" /> : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="py-2">Date</th>
                        {locationId === 'all' && <th className="py-2">Location</th>}
                        <th className="py-2">Checklist</th>
                        <th className="py-2">Completed by</th>
                        <th className="py-2">At</th>
                        <th className="py-2 text-right">Tasks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownHistory.map((h, i) => (
                        <tr key={i} className="border-b last:border-0">
                          <td className="py-2.5 text-muted-foreground">{h.date}</td>
                          {locationId === 'all' && <td className="py-2.5 text-muted-foreground">{h.location}</td>}
                          <td className="py-2.5"><Badge variant="secondary">{h.section}</Badge></td>
                          <td className="py-2.5 font-medium text-foreground">{h.by}</td>
                          <td className="py-2.5 tabular-nums text-muted-foreground">{h.at}</td>
                          <td className="py-2.5 text-right">
                            <span className={cn('tabular-nums', h.done === h.total ? 'text-success' : 'text-warning')}>{h.done}/{h.total}</span>
                          </td>
                        </tr>
                      ))}
                      {histList.length === 0 && (
                        <tr><td colSpan={6} className="py-6 text-center text-muted-foreground">No completions recorded yet.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {histList.length > HISTORY_PREVIEW && (
                  <button
                    onClick={() => setShowAllHistory((v) => !v)}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-border/70 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                  >
                    {showAllHistory
                      ? <>Show less <ChevronUp className="h-3.5 w-3.5" /></>
                      : <>Show {histList.length - HISTORY_PREVIEW} more <ChevronDown className="h-3.5 w-3.5" /></>}
                  </button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {editor && (
        <ChecklistEditor
          mode={editor.mode}
          initial={editor.target}
          onSave={handleSave}
          onDelete={handleDelete}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  )
}
