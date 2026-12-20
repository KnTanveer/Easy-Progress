import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3,
  GripVertical, LayoutGrid, ListChecks, LogOut, Monitor, Moon, Pause, Pencil, Play, Plus, Search, Settings, Sun,
  Target, Trash2, X, UserRound
} from 'lucide-react'
import {
  acknowledgeUserDataSave, arePersistedValuesEqual, getChangedPersistedKeys, getUserStorageKey,
  readUserSyncState, saveUserData, writeUserSyncState, type CloudDataSnapshot, type PersistedData,
  type SaveUserDataResult,
  type PersistedDataKey, type UserSyncState,
} from './cloudData'
import './App.css'
import './design.css'

type Priority = 'High' | 'Medium' | 'Low'
type ThemePreference = 'light' | 'dark' | 'auto'
const goalCategories = ['Learning', 'Education', 'Career', 'Fitness', 'Personal'] as const
type Task = { id: number; title: string; duration: number; done: boolean; completedAt?: string; priority: Priority; today: boolean }
type TaskDraft = { title: string; duration: number; priority: Priority; today: boolean }
type Milestone = { id: number; title: string; done: boolean }
type Goal = { id: number; title: string; category: string; milestones: Milestone[] }
type GoalDraft = Omit<Goal, 'id'>
type Session = { id: number; task: string; seconds: number; date: string; source?: 'timer' | 'manual' }
type EventItem = { id: number; title: string; startsAt: string; location: string; notes: string }
type EventDraft = Omit<EventItem, 'id'>
type SearchResult =
  | { kind: 'Task'; item: Task }
  | { kind: 'Event'; item: EventItem }
  | { kind: 'Goal'; item: Goal }
type HomeWidgets = { progress: boolean; tasks: boolean; focus: boolean; events: boolean }

const defaultHomeWidgets: HomeWidgets = { progress: true, tasks: true, focus: true, events: true }
const homeWidgetOptions: Array<{ key: keyof HomeWidgets; label: string }> = [
  { key: 'progress', label: "Today's progress" },
  { key: 'tasks', label: "Today's tasks" },
  { key: 'focus', label: 'Focus timer' },
  { key: 'events', label: 'Upcoming events' },
]

function toLocalDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function isTaskForDate(task: Task, dateKey: string) {
  if (!task.done) return task.today
  if (!task.completedAt) return false
  const completedDate = new Date(task.completedAt)
  return !Number.isNaN(completedDate.getTime()) && toLocalDateKey(completedDate) === dateKey
}

function formatCompletionDate(completedAt: string) {
  const date = new Date(completedAt)
  if (Number.isNaN(date.getTime())) return null
  return `Completed ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
}

function priorityFromShortcut(code: string, key: string): Priority | null {
  const priorityKey = code === 'Digit1' || code === 'Numpad1' ? '1'
    : code === 'Digit2' || code === 'Numpad2' ? '2'
      : code === 'Digit3' || code === 'Numpad3' ? '3'
        : /^[1-3]$/.test(key) ? key : null
  return priorityKey === '1' ? 'High' : priorityKey === '2' ? 'Medium' : priorityKey === '3' ? 'Low' : null
}

function isGoalComplete(goal: Goal) {
  return goal.milestones.length > 0 && goal.milestones.every((milestone) => milestone.done)
}

const initialTasks: Task[] = [
  { id: 1, title: 'Review priorities', duration: 15, done: false, priority: 'High', today: true },
  { id: 2, title: 'Make progress on a project', duration: 60, done: false, priority: 'High', today: true },
  { id: 3, title: 'Organize notes and ideas', duration: 30, done: false, priority: 'Medium', today: true },
  { id: 4, title: 'Take a short break', duration: 15, done: false, priority: 'Low', today: true },
  { id: 5, title: 'Plan next steps', duration: 20, done: false, priority: 'Medium', today: true },
]

const initialGoals: Goal[] = [
  {
    id: 1, title: 'Build a consistent routine', category: 'Personal', milestones: [
      { id: 101, title: 'Choose a daily schedule', done: false },
      { id: 102, title: 'Set aside time for priorities', done: false },
      { id: 103, title: 'Review progress each week', done: false },
    ]
  },
  {
    id: 2, title: 'Learn something new', category: 'Learning', milestones: [
      { id: 201, title: 'Choose a topic', done: false },
      { id: 202, title: 'Create a learning plan', done: false },
      { id: 203, title: 'Practice and review', done: false },
    ]
  },
  {
    id: 3, title: 'Complete a personal project', category: 'Personal', milestones: [
      { id: 301, title: 'Define the project scope', done: false },
      { id: 302, title: 'Break the work into tasks', done: false },
      { id: 303, title: 'Finish and review the project', done: false },
    ]
  },
]

function migrateTasks(value: unknown): Task[] {
  if (!Array.isArray(value)) return initialTasks
  return value.map((entry) => {
    const task = { ...(entry as Task & { category?: string }) }
    delete task.category
    return task
  })
}

function migrateSessions(value: unknown): Session[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => {
    const session = { ...(entry as Session & { category?: string }) }
    delete session.category
    return session
  })
}

function migrateEvents(value: unknown): EventItem[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is EventItem => {
    if (!isRecord(entry)) return false
    return typeof entry.id === 'number'
      && typeof entry.title === 'string'
      && typeof entry.startsAt === 'string'
      && typeof entry.location === 'string'
      && typeof entry.notes === 'string'
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function migrateHomeWidgets(value: unknown): HomeWidgets {
  if (!isRecord(value)) return defaultHomeWidgets
  return {
    progress: typeof value.progress === 'boolean' ? value.progress : defaultHomeWidgets.progress,
    tasks: typeof value.tasks === 'boolean' ? value.tasks : defaultHomeWidgets.tasks,
    focus: typeof value.focus === 'boolean' ? value.focus : defaultHomeWidgets.focus,
    events: typeof value.events === 'boolean' ? value.events : defaultHomeWidgets.events,
  }
}

const navItems = [
  { label: 'Today', icon: LayoutGrid, shortcut: 'h' },
  { label: 'Tasks', icon: ListChecks, shortcut: 't' },
  { label: 'Events', icon: CalendarDays, shortcut: 'v' },
  { label: 'Goals', icon: Target, shortcut: 'g' },
  { label: 'Focus', icon: Clock3, shortcut: 'f' },
]

function useStoredState<T>(key: string, initial: T, migrate?: (value: unknown) => T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? (migrate ? migrate(JSON.parse(saved)) : JSON.parse(saved)) : initial
    } catch { return initial }
  })
  useLayoutEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue] as const
}

function migrateGoals(value: unknown): Goal[] {
  if (!Array.isArray(value)) return initialGoals
  return value.map((entry, index) => {
    const goal = entry as Partial<Goal> & { target?: number; completed?: number; period?: string }
    if (Array.isArray(goal.milestones)) {
      const migratedGoal = { ...goal }
      delete migratedGoal.period
      return migratedGoal as Goal
    }
    const target = Math.max(1, Number(goal.target) || 1)
    const completed = Math.min(target, Math.max(0, Number(goal.completed) || 0))
    return {
      id: Number(goal.id) || Date.now() + index,
      title: typeof goal.title === 'string' ? goal.title : 'Untitled goal',
      category: typeof goal.category === 'string' ? goal.category : 'Learning',
      milestones: Array.from({ length: target }, (_, milestoneIndex) => ({
        id: Date.now() + index * 100 + milestoneIndex,
        title: `Milestone ${milestoneIndex + 1}`,
        done: milestoneIndex < completed,
      })),
    }
  })
}

export function ProgressApp({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const [activeView, setActiveView] = useState('Today')
  const [tasks, setTasks] = useStoredState<Task[]>(getUserStorageKey(user.id, 'ep-tasks'), initialTasks, migrateTasks)
  const [goals, setGoals] = useStoredState<Goal[]>(getUserStorageKey(user.id, 'ep-goals'), initialGoals, migrateGoals)
  const [events, setEvents] = useStoredState<EventItem[]>(getUserStorageKey(user.id, 'ep-events'), [])
  const [sessions, setSessions] = useStoredState<Session[]>(getUserStorageKey(user.id, 'ep-sessions'), [], migrateSessions)
  const capacityStorageKey = getUserStorageKey(user.id, 'ep-capacity')
  const [capacity, setCapacity] = useStoredState(capacityStorageKey, 180)
  const [profileName, setProfileName] = useStoredState(getUserStorageKey(user.id, 'ep-profile-name'), 'Alex')
  const [workspaceName, setWorkspaceName] = useStoredState(getUserStorageKey(user.id, 'ep-workspace-name'), 'Easy Progress')
  const [homeWidgets, setHomeWidgets] = useStoredState<HomeWidgets>(getUserStorageKey(user.id, 'ep-home-widgets'), defaultHomeWidgets)
  const [theme, setTheme] = useStoredState<ThemePreference>(getUserStorageKey(user.id, 'ep-theme'), 'dark')
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(() => (
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  ))
  const resolvedTheme = theme === 'auto' ? systemTheme : theme
  const [accent, setAccent] = useStoredState<'Blue' | 'Green' | 'Purple' | 'Amber'>(getUserStorageKey(user.id, 'ep-accent'), 'Blue')
  const persistedSnapshot = useMemo<PersistedData>(() => ({
    'ep-tasks': tasks,
    'ep-goals': goals,
    'ep-events': events,
    'ep-sessions': sessions,
    'ep-capacity': capacity,
    'ep-profile-name': profileName,
    'ep-workspace-name': workspaceName,
    'ep-home-widgets': homeWidgets,
    'ep-theme': theme,
    'ep-accent': accent,
  }), [tasks, goals, events, sessions, capacity, profileName, workspaceName, homeWidgets, theme, accent])
  const initialSyncState = useMemo(() => readUserSyncState(user.id), [user.id])
  const syncStateRef = useRef<UserSyncState>(initialSyncState)
  const [syncStatus, setSyncStatus] = useState<'saving' | 'saved' | 'error' | 'conflict'>(() => (
    initialSyncState.pendingData ? 'saving' : 'saved'
  ))
  const persistedSnapshotRef = useRef(persistedSnapshot)
  const inFlightSyncRef = useRef<{ submittedData: PersistedData } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncConflict, setSyncConflict] = useState<{ snapshot: CloudDataSnapshot; keys: PersistedDataKey[] } | null>(null)
  const syncConflictRef = useRef<{ snapshot: CloudDataSnapshot; keys: PersistedDataKey[] } | null>(null)
  const [syncRetry, setSyncRetry] = useState(0)
  const [accountError, setAccountError] = useState<string | null>(null)
  const syncQueue = useRef<Promise<void>>(Promise.resolve())
  const mountedRef = useRef(true)
  const applyPersistedSnapshot = useCallback((data: PersistedData) => {
    setTasks(migrateTasks(data['ep-tasks']))
    setGoals(migrateGoals(data['ep-goals']))
    setEvents(migrateEvents(data['ep-events']))
    setSessions(migrateSessions(data['ep-sessions']))
    setCapacity(typeof data['ep-capacity'] === 'number' && Number.isFinite(data['ep-capacity']) ? data['ep-capacity'] : 180)
    setProfileName(typeof data['ep-profile-name'] === 'string' ? data['ep-profile-name'] : 'Alex')
    setWorkspaceName(typeof data['ep-workspace-name'] === 'string' ? data['ep-workspace-name'] : 'Easy Progress')
    setHomeWidgets(migrateHomeWidgets(data['ep-home-widgets']))
    setTheme(data['ep-theme'] === 'dark' || data['ep-theme'] === 'auto' || data['ep-theme'] === 'light' ? data['ep-theme'] : 'dark')
    setAccent(data['ep-accent'] === 'Green' || data['ep-accent'] === 'Purple' || data['ep-accent'] === 'Amber' ? data['ep-accent'] : 'Blue')
  }, [
    setAccent, setCapacity, setEvents, setGoals, setHomeWidgets, setProfileName, setSessions, setTasks, setTheme, setWorkspaceName,
  ])
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerPaused, setTimerPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [missedSessionMinutes, setMissedSessionMinutes] = useState(25)
  const [deletedSession, setDeletedSession] = useState<Session | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState(initialTasks[2].id)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [showGoalForm, setShowGoalForm] = useState(false)
  const [showEventForm, setShowEventForm] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null)
  const [editingGoalId, setEditingGoalId] = useState<number | null>(null)
  const [editingEventId, setEditingEventId] = useState<number | null>(null)
  const [shortcutRepeatKey, setShortcutRepeatKey] = useState<string | null>(null)
  const [keyboardTaskId, setKeyboardTaskId] = useState<number | null>(null)
  const [keyboardEventId, setKeyboardEventId] = useState<number | null>(null)
  const [expandedGoalIds, setExpandedGoalIds] = useState<number[]>([])
  const [showInsights, setShowInsights] = useState(true)
  const [insightPeriod, setInsightPeriod] = useState<'week' | 'month' | 'year'>('week')
  const [insightPeriodOffset, setInsightPeriodOffset] = useState(0)
  const taskRowRefs = useRef(new Map<number, HTMLDivElement>())
  const previousTaskPositions = useRef(new Map<number, number>())
  const [showSearch, setShowSearch] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [ultraFocus, setUltraFocus] = useStoredState(getUserStorageKey(user.id, 'ep-ultra-focus'), false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const desktopProfileMenuRef = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [taskFilter, setTaskFilter] = useState<'All' | 'Today' | 'Backlog' | 'Completed'>('All')
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null)
  const [dropTaskId, setDropTaskId] = useState<number | null>(null)
  const [goalCategoryFilter, setGoalCategoryFilter] = useState<string>('All')
  const [showCompletedGoals, setShowCompletedGoals] = useState(true)
  const [eventsView, setEventsView] = useState<'List' | 'Calendar'>('List')
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [openCalendarDate, setOpenCalendarDate] = useState<string | null>(null)
  const [taskDraft, setTaskDraft] = useState<TaskDraft>({ title: '', duration: 30, priority: 'Medium', today: false })
  const [goalDraft, setGoalDraft] = useState<GoalDraft>({ title: '', category: 'Learning', milestones: [{ id: 0, title: '', done: false }] })
  const [eventDraft, setEventDraft] = useState<EventDraft>({ title: '', startsAt: '', location: '', notes: '' })
  const [currentTime, setCurrentTime] = useState(() => Date.now())
  const todayDateKey = toLocalDateKey(new Date(currentTime))
  const [todayLabel] = useState(() => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }))
  const greeting = (() => {
    const hour = new Date(currentTime).getHours()

    if (hour < 12) return 'Good morning'
    if (hour < 17) return 'Good afternoon'
    if (hour < 21) return 'Good evening'
    return 'Good night'
  })()
  const upcomingEvents = events
    .filter((item) => new Date(item.startsAt).getTime() > currentTime)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
  const openCalendarEvents = openCalendarDate
    ? events.filter((item) => item.startsAt.slice(0, 10) === openCalendarDate)
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
    : []

  useEffect(() => {
    if (!timerRunning || timerPaused) return
    const interval = window.setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(interval)
  }, [timerRunning, timerPaused])

  useEffect(() => {
    if (!ultraFocus) return
    if (activeView !== 'Goals') setActiveView('Goals')
    setShowTaskForm(false)
    setShowEventForm(false)
    setShowSearch(false)
    setShowProfileMenu(false)
    setOpenCalendarDate(null)
  }, [ultraFocus, activeView])

  useEffect(() => {
    if (activeView !== 'Events' && activeView !== 'Today') return
    const interval = window.setInterval(() => setCurrentTime(Date.now()), 30_000)
    return () => window.clearInterval(interval)
  }, [activeView])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      const priority = priorityFromShortcut(event.code, event.key)
      if (showTaskForm && priority && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault()
        setTaskDraft((draft) => ({ ...draft, priority }))
        return
      }
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return

      const key = event.key.toLowerCase()
      const command = event.metaKey || event.ctrlKey
      if (command) {
        if (key === 'k') {
          event.preventDefault()
          setShowSearch(true)
          setSearch('')
        } else if (key === 's' && event.shiftKey) {
          event.preventDefault()
          setShowSettings(true)
        } else if (/^[1-9]$/.test(key) && Number(key) <= navItems.length && !event.shiftKey) {
          event.preventDefault()
          setActiveView(navItems[Number(key) - 1].label)
        }
        return
      }

      const hasOpenPanel = showTaskForm || showEventForm || showGoalForm || showSearch || showSettings || showProfileMenu || openCalendarDate !== null
      const shortcutView = event.shiftKey || hasOpenPanel ? undefined : navItems.find((item) => item.shortcut === key)
      if (shortcutView) {
        event.preventDefault()
        setActiveView(shortcutView.label)
        if (shortcutView.label === 'Tasks') setTaskFilter('Backlog')
        return
      }

      if (!hasOpenPanel && (key === 'q' || key === 'n') && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        if (key === 'n') {
          setEditingEventId(null)
          setEventDraft({ title: '', startsAt: '', location: '', notes: '' })
          setActiveView('Events')
          setShowEventForm(true)
        } else {
          setEditingTaskId(null)
          setTaskDraft({ title: '', duration: 30, priority: 'Medium', today: false })
          setShowTaskForm(true)
        }
        return
      }

      const onActionControl = target instanceof HTMLElement && target.closest('button, a, [role="button"]')
      const eventShortcut = activeView === 'Events' && ['j', 'k', 'arrowdown', 'arrowup', 'e', 'delete'].includes(key)
      const editShortcut = key === 'e' && !event.shiftKey
      if (onActionControl && !['Escape', '?', '/'].includes(event.key) && !eventShortcut && !editShortcut) return

      if (event.key === 'Escape') {
        setShowTaskForm(false)
        setShowGoalForm(false)
        setShowEventForm(false)
        setShowSearch(false)
        setShowSettings(false)
        setShowProfileMenu(false)
        setOpenCalendarDate(null)
        setEditingTaskId(null)
        setEditingGoalId(null)
        setEditingEventId(null)
      } else if (event.key === '?') {
        setShowSettings(true)
      } else if (key === '/') {
        event.preventDefault()
        setShowSearch(true)
        setSearch('')
      } else if ((key === 'j' || key === 'k' || event.key === 'ArrowDown' || event.key === 'ArrowUp') && activeView === 'Events') {
        const keyboardEvents = eventsView === 'List'
          ? events.filter((item) => new Date(item.startsAt).getTime() > currentTime)
            .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
          : [...events].sort((a, b) => {
            const aTime = new Date(a.startsAt).getTime()
            const bTime = new Date(b.startsAt).getTime()
            const aUpcoming = aTime > currentTime
            const bUpcoming = bTime > currentTime
            if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1
            return aUpcoming ? aTime - bTime : bTime - aTime
          })
        if (keyboardEvents.length) {
          const currentIndex = keyboardEvents.findIndex((item) => item.id === keyboardEventId)
          const nextEvent = key === 'j' || event.key === 'ArrowDown'
          const nextIndex = currentIndex < 0
            ? (nextEvent ? 0 : keyboardEvents.length - 1)
            : Math.min(keyboardEvents.length - 1, Math.max(0, currentIndex + (nextEvent ? 1 : -1)))
          event.preventDefault()
          const selectedEvent = keyboardEvents[nextIndex]
          setKeyboardEventId(selectedEvent.id)
          if (eventsView === 'Calendar') {
            const date = new Date(selectedEvent.startsAt)
            setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1))
            setOpenCalendarDate(toLocalDateKey(date))
          }
        }
      } else if (activeView === 'Events' && (event.key === 'Enter' || (key === 'e' && !event.shiftKey)) && keyboardEventId !== null) {
        const selectedEvent = events.find((item) => item.id === keyboardEventId)
        if (selectedEvent) {
          event.preventDefault()
          setShortcutRepeatKey('e')
          setOpenCalendarDate(null)
          setEditingEventId(selectedEvent.id)
          setEventDraft({ title: selectedEvent.title, startsAt: selectedEvent.startsAt, location: selectedEvent.location, notes: selectedEvent.notes })
          setShowEventForm(true)
        }
      } else if (activeView === 'Events' && event.key === 'Delete' && keyboardEventId !== null) {
        event.preventDefault()
        setEvents((items) => items.filter((item) => item.id !== keyboardEventId))
        setKeyboardEventId(null)
      } else if ((key === 'j' || key === 'k' || event.key === 'ArrowDown' || event.key === 'ArrowUp') && (activeView === 'Today' || activeView === 'Tasks')) {
        const visibleTasks = tasks.filter((task) =>
          (activeView === 'Today'
            ? isTaskForDate(task, todayDateKey)
            : (taskFilter === 'All'
              || (taskFilter === 'Today' && isTaskForDate(task, todayDateKey))
              || (taskFilter === 'Backlog' && !task.done && !task.today)
              || (taskFilter === 'Completed' && task.done)))
          && task.title.toLowerCase().includes(search.toLowerCase())
        ).sort((a, b) => Number(a.done) - Number(b.done))
        if (visibleTasks.length) {
          const currentIndex = visibleTasks.findIndex((task) => task.id === keyboardTaskId)
          const nextTask = key === 'j' || event.key === 'ArrowDown'
          const nextIndex = currentIndex < 0
            ? (nextTask ? 0 : visibleTasks.length - 1)
            : Math.min(visibleTasks.length - 1, Math.max(0, currentIndex + (nextTask ? 1 : -1)))
          event.preventDefault()
          setKeyboardTaskId(visibleTasks[nextIndex].id)
        }
      } else if (event.key === 'Enter' && keyboardTaskId !== null && (activeView === 'Today' || activeView === 'Tasks')) {
        event.preventDefault()
        setTasks((items) => items.map((task) => task.id === keyboardTaskId
          ? { ...task, done: !task.done, completedAt: task.done ? undefined : new Date().toISOString() }
          : task))
      } else if (key === 'e' && !event.shiftKey && keyboardTaskId !== null && (activeView === 'Today' || activeView === 'Tasks')) {
        const task = tasks.find((item) => item.id === keyboardTaskId)
        if (task && !task.done) {
          event.preventDefault()
          setShortcutRepeatKey('e')
          setEditingTaskId(task.id)
          setTaskDraft({ title: task.title, duration: task.duration, priority: task.priority, today: task.today })
          setShowTaskForm(true)
        }
      } else if (event.code === 'Space' && !event.repeat && activeView !== 'Goals' && activeView !== 'Tasks' && !(target instanceof HTMLElement && target.closest('button, a, [role="button"]'))) {
        event.preventDefault()
        if (!timerRunning) {
          const availableTasks = tasks.filter((task) => !task.done && (activeView !== 'Today' || isTaskForDate(task, todayDateKey)))
          const focusedTask = availableTasks.find((task) => task.id === selectedTaskId) ?? availableTasks[0]
          if (!focusedTask) return
          setSelectedTaskId(focusedTask.id)
          setTimerRunning(true)
          setTimerPaused(false)
        } else {
          setTimerPaused((paused) => !paused)
        }
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'e') setShortcutRepeatKey(null)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [activeView, currentTime, events, eventsView, keyboardEventId, keyboardTaskId, openCalendarDate, search, selectedTaskId, setEvents, setTasks, showEventForm, showGoalForm, showProfileMenu, showSearch, showSettings, showTaskForm, taskFilter, tasks, timerPaused, timerRunning, todayDateKey])

  useEffect(() => {
    if (!showProfileMenu) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node
        && !profileMenuRef.current?.contains(event.target)
        && !desktopProfileMenuRef.current?.contains(event.target)) {
        setShowProfileMenu(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [showProfileMenu])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.dataset.accent = accent.toLowerCase()
  }, [resolvedTheme, accent])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useLayoutEffect(() => {
    persistedSnapshotRef.current = persistedSnapshot
    const currentState = syncStateRef.current
    const pendingKeys = new Set(getChangedPersistedKeys(currentState.baseData, persistedSnapshot))
    const inFlight = inFlightSyncRef.current
    if (inFlight) {
      currentState.pendingKeys.forEach((key) => pendingKeys.add(key))
      for (const key of getChangedPersistedKeys(inFlight.submittedData, persistedSnapshot)) pendingKeys.add(key)
    }
    const nextPendingKeys = [...pendingKeys]
    const pendingData = nextPendingKeys.length ? persistedSnapshot : null
    if (arePersistedValuesEqual(currentState.pendingData, pendingData)
      && arePersistedValuesEqual(currentState.pendingKeys, nextPendingKeys)) return
    const nextState = { ...currentState, pendingData, pendingKeys: nextPendingKeys }
    syncStateRef.current = nextState
    writeUserSyncState(user.id, nextState)
  }, [user.id, persistedSnapshot])

  useEffect(() => {
    if (syncConflictRef.current) return
    if (!syncStateRef.current.pendingData) {
      setSyncStatus('saved')
      setSyncError(null)
      return
    }

    const timeout = window.setTimeout(() => {
      setSyncStatus('saving')
      setSyncError(null)
      syncQueue.current = syncQueue.current.then(async () => {
        if (syncConflictRef.current) return
        const stateToSave = syncStateRef.current
        const submittedData = stateToSave.pendingData
        if (!submittedData) return

        inFlightSyncRef.current = { submittedData }
        let result: SaveUserDataResult
        try {
          result = await saveUserData(user.id, stateToSave)
        } finally {
          inFlightSyncRef.current = null
        }
        if (result.status === 'conflict') {
          const conflict = { snapshot: result.snapshot, keys: result.keys }
          syncConflictRef.current = conflict
          if (mountedRef.current) {
            setSyncConflict(conflict)
            setSyncStatus('conflict')
            const fields = result.keys.map((key) => key.replace(/^ep-/, '').replaceAll('-', ' '))
            setSyncError(`Cloud data changed in ${fields.join(', ')} while you were editing.`)
          }
          return
        }

        const nextState = acknowledgeUserDataSave(user.id, submittedData, persistedSnapshotRef.current, result.snapshot)
        syncStateRef.current = nextState
        if (mountedRef.current) {
          applyPersistedSnapshot(nextState.pendingData ?? nextState.baseData)
          setSyncError(null)
          setSyncStatus(nextState.pendingData ? 'saving' : 'saved')
          if (nextState.pendingData) setSyncRetry((count) => count + 1)
        }
      }).catch((error: unknown) => {
        if (mountedRef.current) {
          setSyncStatus('error')
          setSyncError(error instanceof Error ? error.message : 'Could not save your cloud data.')
        }
      })
    }, 500)

    return () => window.clearTimeout(timeout)
  }, [user.id, persistedSnapshot, syncRetry, applyPersistedSnapshot])

  const resolveSyncConflict = (choice: 'cloud' | 'local') => {
    const conflict = syncConflictRef.current
    if (!conflict) return

    const currentState = syncStateRef.current
    if (choice === 'cloud') {
      const nextState: UserSyncState = {
        baseData: conflict.snapshot.data,
        revision: conflict.snapshot.revision,
        pendingData: null,
        pendingKeys: [],
      }
      syncStateRef.current = nextState
      writeUserSyncState(user.id, nextState)
      applyPersistedSnapshot(conflict.snapshot.data)
    } else {
      const localData = currentState.pendingData ?? persistedSnapshot
      const locallyChangedKeys = [...new Set([
        ...currentState.pendingKeys,
        ...getChangedPersistedKeys(currentState.baseData, localData),
      ])]
      const mergedData = { ...conflict.snapshot.data }
      for (const key of locallyChangedKeys) {
        if (Object.hasOwn(localData, key)) mergedData[key] = localData[key]
        else delete mergedData[key]
      }
      const nextState: UserSyncState = {
        baseData: conflict.snapshot.data,
        revision: conflict.snapshot.revision,
        pendingData: getChangedPersistedKeys(conflict.snapshot.data, mergedData).length ? mergedData : null,
        pendingKeys: getChangedPersistedKeys(conflict.snapshot.data, mergedData),
      }
      syncStateRef.current = nextState
      writeUserSyncState(user.id, nextState)
      applyPersistedSnapshot(mergedData)
    }

    syncConflictRef.current = null
    setSyncConflict(null)
    setSyncError(null)
    const hasPendingChanges = Boolean(syncStateRef.current.pendingData)
    setSyncStatus(hasPendingChanges ? 'saving' : 'saved')
    if (hasPendingChanges) setSyncRetry((count) => count + 1)
  }

  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const updateSystemTheme = () => setSystemTheme(preference.matches ? 'dark' : 'light')
    updateSystemTheme()
    preference.addEventListener('change', updateSystemTheme)
    return () => preference.removeEventListener('change', updateSystemTheme)
  }, [])

  useEffect(() => {
    if (!showSettings) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [showSettings])

  useEffect(() => {
    if (keyboardTaskId === null || (activeView !== 'Today' && activeView !== 'Tasks')) return
    document.getElementById(`task-row-${keyboardTaskId}`)?.focus()
  }, [keyboardTaskId, activeView])

  useEffect(() => {
    if (keyboardEventId === null || activeView !== 'Events') return
    const selectedEvent = events.find((item) => item.id === keyboardEventId)
    if (!selectedEvent) return
    if (eventsView === 'List' || openCalendarDate === toLocalDateKey(new Date(selectedEvent.startsAt))) {
      document.getElementById(`event-row-${keyboardEventId}`)?.focus()
    }
  }, [activeView, events, eventsView, keyboardEventId, openCalendarDate])

  useLayoutEffect(() => {
    if (activeView !== 'Today') return
    const rowElements = taskRowRefs.current
    const positions = previousTaskPositions.current
    for (const [id, element] of rowElements) {
      const previousTop = positions.get(id)
      if (previousTop === undefined) continue
      const deltaY = previousTop - element.getBoundingClientRect().top
      if (deltaY) {
        element.animate(
          [{ transform: `translateY(${deltaY}px)` }, { transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
        )
      }
    }
    positions.clear()
    return () => {
      if (activeView !== 'Today') return
      positions.clear()
      for (const [id, element] of rowElements) {
        positions.set(id, element.getBoundingClientRect().top)
      }
    }
  }, [tasks, activeView])

  const sortTasks = (items: Task[]) => [...items].sort((a, b) => Number(a.done) - Number(b.done))
  const todayTasks = sortTasks(tasks.filter((task) => isTaskForDate(task, todayDateKey)))
  const homeTodayTasks = [...todayTasks].sort((a, b) => {
  // Keep completed tasks at the bottom
  if (a.done !== b.done) return Number(a.done) - Number(b.done)

  // Preserve the existing order of completed tasks
  if (a.done && b.done) return 0

  const priorityOrder = { High: 1, Medium: 2, Low: 3 }

  // Sort by priority first
  const priorityDifference =
    priorityOrder[a.priority] - priorityOrder[b.priority]

  if (priorityDifference !== 0) return priorityDifference

  // Then sort by shorter duration
  return a.duration - b.duration
})
  const completed = todayTasks.filter((task) => task.done).length
  const progress = todayTasks.length ? Math.round((completed / todayTasks.length) * 100) : 0
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? tasks[0]
  const focusTasks = [...tasks.filter((task) => !task.done)].sort((a, b) => Number(isTaskForDate(b, todayDateKey)) - Number(isTaskForDate(a, todayDateKey)))
  const focusSelectedTask = focusTasks.find((task) => task.id === selectedTaskId) ?? focusTasks[0]
  const homeFocusTasks = todayTasks.filter((task) => !task.done)
  const homeFocusTask = homeFocusTasks.find((task) => task.id === selectedTaskId) ?? homeFocusTasks[0]
  const formatTime = (value: number) => `${String(Math.floor(value / 3600)).padStart(2, '0')}:${String(Math.floor((value % 3600) / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
  const formatDuration = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`

  const toggleTask = (id: number) => setTasks((items) => items.map((task) => task.id === id
    ? { ...task, done: !task.done, completedAt: task.done ? undefined : new Date().toISOString() }
    : task))
  const deleteTask = (id: number) => setTasks((items) => items.filter((task) => task.id !== id))

  const addTask = () => {
    if (!taskDraft.title.trim()) return
    if (editingTaskId !== null) {
      setTasks((items) => items.map((task) => task.id === editingTaskId && !task.done
        ? { ...task, title: taskDraft.title.trim(), duration: Number(taskDraft.duration), priority: taskDraft.priority, today: taskDraft.today }
        : task))
      setEditingTaskId(null)
    } else {
      setTasks((items) => [...items, { id: Date.now(), title: taskDraft.title.trim(), duration: Number(taskDraft.duration), priority: taskDraft.priority, done: false, today: taskDraft.today }])
    }
    setTaskDraft({ title: '', duration: 30, priority: 'Medium', today: false })
    setShowTaskForm(false)
  }

  const startEditTask = (task: Task) => {
    if (task.done) return

    setEditingTaskId(task.id)
    setTaskDraft({
      title: task.title,
      duration: task.duration,
      priority: task.priority,
      today: task.today
    })
    setShowTaskForm(true)
  }

  const startNewTask = () => {
    setEditingTaskId(null)
    setTaskDraft({ title: '', duration: 30, priority: 'Medium', today: false })
    setShowTaskForm(true)
  }

  const cancelTaskForm = () => {
    setEditingTaskId(null)
    setTaskDraft({ title: '', duration: 30, priority: 'Medium', today: false })
    setShowTaskForm(false)
  }

  const saveEvent = () => {
    const title = eventDraft.title.trim()
    if (!title || !eventDraft.startsAt || Number.isNaN(new Date(eventDraft.startsAt).getTime())) return
    if (editingEventId !== null) {
      setEvents((items) => items.map((item) => item.id === editingEventId
        ? { ...item, ...eventDraft, title }
        : item))
    } else {
      setEvents((items) => [...items, { id: Date.now(), ...eventDraft, title }])
    }
    setEventDraft({ title: '', startsAt: '', location: '', notes: '' })
    setEditingEventId(null)
    setShowEventForm(false)
  }

  const openNewEventForm = (startsAt = '') => {
    setEditingEventId(null)
    setEventDraft({ title: '', startsAt, location: '', notes: '' })
    setShowEventForm(true)
  }

  const startNewEvent = () => openNewEventForm()
  const startNewEventOnDate = (dateKey: string) => openNewEventForm(`${dateKey}T09:00`)

  const startEditEvent = (item: EventItem) => {
    setEditingEventId(item.id)
    setEventDraft({ title: item.title, startsAt: item.startsAt, location: item.location, notes: item.notes })
    setShowEventForm(true)
  }

  const cancelEventForm = () => {
    setEditingEventId(null)
    setEventDraft({ title: '', startsAt: '', location: '', notes: '' })
    setShowEventForm(false)
  }

  const openSearchResult = (result: SearchResult) => {
    setShowSearch(false)
    setSearch('')
    if (result.kind === 'Task') {
      setActiveView('Tasks')
      setTaskFilter('All')
      setKeyboardTaskId(result.item.id)
    } else if (result.kind === 'Event') {
      const date = new Date(result.item.startsAt)
      setActiveView('Events')
      setEventsView('Calendar')
      setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1))
      setKeyboardEventId(result.item.id)
      setOpenCalendarDate(toLocalDateKey(date))
    } else {
      setActiveView('Goals')
      setGoalCategoryFilter('All')
      setExpandedGoalIds((ids) => ids.includes(result.item.id) ? ids : [...ids, result.item.id])
    }
  }

  const addGoal = () => {
    const milestones = goalDraft.milestones
      .filter((milestone) => milestone.title.trim())
      .map((milestone) => ({ ...milestone, title: milestone.title.trim() }))
    if (!goalDraft.title.trim() || milestones.length === 0) return
    if (editingGoalId !== null) {
      setGoals((items) => items.map((goal) => goal.id === editingGoalId
        ? { ...goal, title: goalDraft.title.trim(), category: goalDraft.category, milestones }
        : goal))
      setEditingGoalId(null)
    } else {
      setGoals((items) => [...items, { id: Date.now(), title: goalDraft.title.trim(), category: goalDraft.category, milestones: milestones.map((milestone, index) => ({ ...milestone, id: Date.now() + index, done: false })) }])
    }
    setGoalDraft({ title: '', category: 'Learning', milestones: [{ id: 0, title: '', done: false }] })
    setShowGoalForm(false)
  }

  const startEditGoal = (goal: Goal) => {
    setEditingGoalId(goal.id)
    setGoalDraft({ title: goal.title, category: goal.category, milestones: goal.milestones.map((milestone) => ({ ...milestone })) })
    setShowGoalForm(true)
  }

  const stopSession = () => {
    if (timerRunning && selectedTask && seconds > 0) {
      setSessions((items) => [{ id: Date.now(), task: selectedTask.title, seconds, date: new Date().toISOString().slice(0, 10), source: 'timer' }, ...items])
    }
    setTimerRunning(false)
    setTimerPaused(false)
    setSeconds(0)
  }

  const startTimer = (taskId = selectedTaskId) => {
    const task = tasks.find((item) => item.id === taskId)
    if (!task || task.done) return
    setSelectedTaskId(taskId)
    setTimerRunning(true)
    setTimerPaused(false)
  }
  const startHomeTimer = () => {
    if (!homeFocusTask) return
    startTimer(homeFocusTask.id)
  }

  const pauseTimer = () => setTimerPaused(true)
  const resumeTimer = () => setTimerPaused(false)
  const changeFocusedTask = (taskId: number) => {
    setSelectedTaskId(taskId)
    setTimerRunning(false)
    setTimerPaused(false)
    setSeconds(0)
  }

  const logMissedSession = () => {
    if (!focusSelectedTask || !Number.isFinite(missedSessionMinutes) || missedSessionMinutes < 1 || missedSessionMinutes > 240) return
    setSessions((items) => [{
      id: Date.now(), task: focusSelectedTask.title, seconds: missedSessionMinutes * 60,
      date: toLocalDateKey(new Date()), source: 'manual',
    }, ...items])
  }

  const undoSessionDelete = () => {
    if (!deletedSession) return
    setSessions((items) => items.some((session) => session.id === deletedSession.id) ? items : [deletedSession, ...items])
    setDeletedSession(null)
  }


  type Energy = 'High' | 'Medium' | 'Low'

  function estimateEnergy(title: string, duration: number): Energy {
    const text = title.toLowerCase()

    const highEnergyTerms = [
      'complex', 'deep work', 'build', 'implement', 'debug',
      'architecture', 'difficult', 'advanced', 'challenging',
      'hard problems', 'new feature', 'algorithm',
    ]

    const lowEnergyTerms = [
      'organize', '整理', 'review notes', 'read', 'reading',
      'revise', 'revision', 'plan', 'planning', '整理',
      'email', 'cleanup', 'clean up', '整理 files',
    ]

    if (highEnergyTerms.some((term) => text.includes(term))) {
      return 'High'
    }

    if (lowEnergyTerms.some((term) => text.includes(term))) {
      return 'Low'
    }

    // Longer tasks generally require more sustained concentration.
    if (duration >= 90) return 'High'
    if (duration <= 20) return 'Low'

    return 'Medium'
  }



  const regenerateToday = () => {
    // Count the estimated duration of tasks completed today.
    const completedTodayMinutes = tasks
      .filter((task) => task.done && isTaskForDate(task, todayDateKey))
      .reduce((total, task) => total + task.duration, 0)

    // Capacity is the TOTAL daily limit, including completed work.
    const remainingCapacity = Math.max(
      0,
      Math.floor(capacity - completedTodayMinutes)
    )

    const eligibleTasks = tasks
      .filter((task) => !task.done)
      .map((task) => ({
        ...task,
        duration: Math.ceil(task.duration),
        energy: estimateEnergy(task.title, task.duration),
        priorityScore:
          task.priority === 'High' ? 100 :
            task.priority === 'Medium' ? 60 : 30,
      }))
      .filter(
        (task) =>
          Number.isFinite(task.duration) &&
          task.duration > 0 &&
          task.duration <= remainingCapacity
      )

    type Plan = {
      score: number
      minutes: number
      taskCount: number
      highEnergyCount: number
      energyMask: number
      selectedIds: number[]
    }

    // Each energy level has a bit:
    // High = 1, Medium = 2, Low = 4.
    const energyBit = {
      High: 1,
      Medium: 2,
      Low: 4,
    } as const

    const states = new Map<string, Plan>()

    const stateKey = (
      minutes: number,
      count: number,
      highCount: number,
      mask: number
    ) => `${minutes}|${count}|${highCount}|${mask}`

    const initialPlan: Plan = {
      score: 0,
      minutes: 0,
      taskCount: 0,
      highEnergyCount: 0,
      energyMask: 0,
      selectedIds: [],
    }

    states.set(stateKey(0, 0, 0, 0), initialPlan)

    for (const task of eligibleTasks) {
      // Snapshot prevents selecting the same task more than once.
      const previousStates = [...states.values()]

      for (const previous of previousStates) {
        const minutes = previous.minutes + task.duration

        if (minutes > remainingCapacity) continue

        const taskCount = previous.taskCount + 1
        const highEnergyCount =
          previous.highEnergyCount + Number(task.energy === 'High')

        const energyMask =
          previous.energyMask | energyBit[task.energy]

        const candidate: Plan = {
          score: previous.score + task.priorityScore,
          minutes,
          taskCount,
          highEnergyCount,
          energyMask,
          selectedIds: [...previous.selectedIds, task.id],
        }

        const key = stateKey(
          minutes,
          taskCount,
          highEnergyCount,
          energyMask
        )

        const current = states.get(key)

        if (!current || candidate.score > current.score) {
          states.set(key, candidate)
        }
      }
    }

    const getBalancedScore = (plan: Plan) => {
      if (plan.taskCount === 0) return 0

      // Prefer a varied energy mix, without requiring one.
      const energyTypes = [
        Number((plan.energyMask & 1) !== 0),
        Number((plan.energyMask & 2) !== 0),
        Number((plan.energyMask & 4) !== 0),
      ].reduce((sum, value) => sum + value, 0)

      // Soft target: roughly 40% of tasks can be High energy.
      const highEnergyTarget = Math.ceil(plan.taskCount * 0.4)
      const excessHighEnergy = Math.max(
        0,
        plan.highEnergyCount - highEnergyTarget
      )

      const varietyBonus = Math.max(0, energyTypes - 1) * 10
      const highEnergyPenalty = excessHighEnergy * 25

      return plan.score + varietyBonus - highEnergyPenalty
    }

    let bestPlan = initialPlan
    let bestScore = getBalancedScore(initialPlan)

    for (const plan of states.values()) {
      const score = getBalancedScore(plan)

      if (
        score > bestScore ||
        (score === bestScore && plan.minutes > bestPlan.minutes)
      ) {
        bestPlan = plan
        bestScore = score
      }
    }

    const selectedIds = new Set(bestPlan.selectedIds)

    setTasks((items) =>
      items.map((task) => {
        // Preserve completed tasks exactly as they are.
        if (task.done) return task

        // Replace the unfinished task selection completely.
        return {
          ...task,
          today: selectedIds.has(task.id),
        }
      })
    )
  }

  const filteredTasks = sortTasks(tasks.filter((task) =>
    (taskFilter === 'All'
      || (taskFilter === 'Today' && isTaskForDate(task, todayDateKey))
      || (taskFilter === 'Backlog' && !task.done && !task.today)
      || (taskFilter === 'Completed' && task.done))
    && task.title.toLowerCase().includes(search.toLowerCase())
  ))
  const moveVisibleTask = (fromId: number, toId: number, after = false) => {
    const fromIndex = filteredTasks.findIndex((task) => task.id === fromId)
    const toIndex = filteredTasks.findIndex((task) => task.id === toId)
    if (fromIndex < 0 || toIndex < 0 || fromId === toId) return

    const taskToMove = filteredTasks[fromIndex]
    if (taskToMove.done !== filteredTasks[toIndex].done) return

    const reorderedTasks = [...filteredTasks]
    const [movedTask] = reorderedTasks.splice(fromIndex, 1)
    const insertionIndex = toIndex + (after ? 1 : 0)
    reorderedTasks.splice(insertionIndex > fromIndex ? insertionIndex - 1 : insertionIndex, 0, movedTask)
    const visibleTaskIds = new Set(filteredTasks.map((task) => task.id))

    setTasks((items) => {
      const visiblePositions = items.flatMap((task, index) => visibleTaskIds.has(task.id) ? [index] : [])
      const nextTasks = [...items]
      visiblePositions.forEach((position, index) => {
        nextTasks[position] = reorderedTasks[index]
      })
      return nextTasks
    })
  }
  const filteredGoals = goalCategoryFilter === 'All' ? goals : goals.filter((goal) => goal.category === goalCategoryFilter)
  const activeGoals = filteredGoals.filter((goal) => !isGoalComplete(goal))
  const completedGoals = filteredGoals.filter(isGoalComplete)
  const renderGoalCard = (goal: Goal) => {
    const completedMilestones = goal.milestones.filter((milestone) => milestone.done).length
    const percent = goal.milestones.length ? Math.round(completedMilestones / goal.milestones.length * 100) : 0
    const expanded = expandedGoalIds.includes(goal.id)
    const nextMilestone = goal.milestones.find((milestone) => !milestone.done)
    const visibleMilestones = expanded ? goal.milestones : nextMilestone ? [nextMilestone] : []

    return <article className={isGoalComplete(goal) ? 'goal-card complete' : 'goal-card'} key={goal.id}>
      <div className="goal-title-row">
        <h2>{goal.title}</h2>
        <span className={`goal-category ${goal.category.toLowerCase()}`}>{goal.category}</span>
      </div>
      <div className="goal-progress-label"><span>{completedMilestones} of {goal.milestones.length} milestones</span><strong>{percent}%</strong></div>
      <div className="goal-track"><div style={{ width: `${percent}%` }} /></div>
      <div className="goal-status">{isGoalComplete(goal) ? 'Completed' : percent >= 50 ? 'On track' : 'In progress'}</div>
      <ul className="goal-milestones">{visibleMilestones.map((milestone) => <li key={milestone.id}>
        <button className={milestone.done ? 'milestone-toggle done' : 'milestone-toggle'} aria-label={`${milestone.done ? 'Mark incomplete' : 'Complete'} ${milestone.title}`} onClick={() => setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, milestones: item.milestones.map((entry) => entry.id === milestone.id ? { ...entry, done: !entry.done } : entry) } : item))}>{milestone.done && <Check size={12} />}</button>
        <span className={milestone.done ? 'milestone-title done' : 'milestone-title'}>{milestone.title}</span>
      </li>)}
        {!expanded && !nextMilestone && <li className="all-milestones-done">All milestones complete</li>}
      </ul>
      <div className={goal.milestones.length > 1 ? 'goal-card-footer' : 'goal-card-footer actions-only'}>
        {goal.milestones.length > 1 && <button className="milestone-expand" onClick={() => setExpandedGoalIds((ids) => expanded ? ids.filter((id) => id !== goal.id) : [...ids, goal.id])}>{expanded ? 'Hide milestones' : `View all ${goal.milestones.length} milestones`}</button>}
        <div className="goal-actions">
          <button type="button" className="goal-edit" onClick={() => startEditGoal(goal)} aria-label={`Edit ${goal.title}`} title={`Edit ${goal.title}`}><Pencil size={14} /></button>
          <button type="button" className="goal-delete" onClick={() => setGoals((items) => items.filter((item) => item.id !== goal.id))} aria-label={`Delete ${goal.title}`} title={`Delete ${goal.title}`}><Trash2 size={14} /></button>
        </div>
      </div>
    </article>
  }
  const todaySessionDate = new Date(currentTime).toISOString().slice(0, 10)
  const todaySessions = sessions.filter((session) => session.date === todaySessionDate && session.source !== 'manual')
  const todaySeconds = todaySessions.reduce((sum, session) => sum + session.seconds, 0)
  const currentSessionSeconds = timerRunning ? seconds : 0
  const totalProductiveSeconds = todaySeconds + currentSessionSeconds
  const homeEventsEndTime = currentTime + 10 * 24 * 60 * 60 * 1000
  const upcomingHomeEvents = upcomingEvents
    .filter((item) => new Date(item.startsAt).getTime() <= homeEventsEndTime)
    .slice(0, 3)
  const monthStart = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1)
  const daysInCalendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate()
  const calendarCellCount = Math.ceil((monthStart.getDay() + daysInCalendarMonth) / 7) * 7
  const calendarWeekCount = calendarCellCount / 7
  const calendarPreviewLimit = 2
  const calendarCells = Array.from({ length: calendarCellCount }, (_, index) => index < monthStart.getDay() || index >= monthStart.getDay() + daysInCalendarMonth ? null : index - monthStart.getDay() + 1)
  const currentUtcDate = new Date(currentTime)
  let insightStart: Date
  let insightEnd: Date
  if (insightPeriod === 'week') {
    insightStart = new Date(Date.UTC(currentUtcDate.getUTCFullYear(), currentUtcDate.getUTCMonth(), currentUtcDate.getUTCDate()))
    insightStart.setUTCDate(insightStart.getUTCDate() - (insightStart.getUTCDay() + 6) % 7 + insightPeriodOffset * 7)
    insightEnd = new Date(insightStart)
    insightEnd.setUTCDate(insightEnd.getUTCDate() + 7)
  } else if (insightPeriod === 'month') {
    insightStart = new Date(Date.UTC(currentUtcDate.getUTCFullYear(), currentUtcDate.getUTCMonth() + insightPeriodOffset, 1))
    insightEnd = new Date(Date.UTC(insightStart.getUTCFullYear(), insightStart.getUTCMonth() + 1, 1))
  } else {
    insightStart = new Date(Date.UTC(currentUtcDate.getUTCFullYear() + insightPeriodOffset, 0, 1))
    insightEnd = new Date(Date.UTC(insightStart.getUTCFullYear() + 1, 0, 1))
  }
  const insightStartKey = insightStart.toISOString().slice(0, 10)
  const insightEndKey = insightEnd.toISOString().slice(0, 10)
  const periodSessions = sessions.filter((session) => session.source !== 'manual' && session.date >= insightStartKey && session.date < insightEndKey)
  const periodTasksCompleted = tasks.filter((task) => (
    task.done && task.completedAt
    && task.completedAt.slice(0, 10) >= insightStartKey
    && task.completedAt.slice(0, 10) < insightEndKey
  )).length
  const periodFocusSeconds = periodSessions.reduce((sum, session) => sum + session.seconds, 0)
  const periodAverageSessionMinutes = periodSessions.length
    ? Math.round(periodFocusSeconds / periodSessions.length / 60)
    : 0
  const periodLongestSessionSeconds = Math.max(0, ...periodSessions.map((session) => session.seconds))
  const periodDays = Math.max(1, Math.ceil((Math.min(currentTime + 1, insightEnd.getTime()) - insightStart.getTime()) / 86_400_000))
  const periodAverageDailyMinutes = Math.floor(periodFocusSeconds / periodDays / 60)
  const periodSecondsByBucket = new Map<string, number>()
  periodSessions.forEach((session) => {
    const bucket = insightPeriod === 'week'
      ? session.date
      : insightPeriod === 'month'
        ? String(Math.floor((Number(session.date.slice(-2)) - 1) / 7))
        : session.date.slice(5, 7)
    periodSecondsByBucket.set(bucket, (periodSecondsByBucket.get(bucket) ?? 0) + session.seconds)
  })
  const periodBars = insightPeriod === 'week'
    ? Array.from({ length: 7 }, (_, index) => {
      const date = new Date(insightStart)
      date.setUTCDate(date.getUTCDate() + index)
      const dateKey = date.toISOString().slice(0, 10)
      return {
        label: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        seconds: periodSecondsByBucket.get(dateKey) ?? 0,
      }
    })
    : insightPeriod === 'month'
      ? Array.from({ length: Math.ceil((insightEnd.getTime() - insightStart.getTime()) / 86_400_000 / 7) }, (_, index) => {
        const firstDay = index * 7 + 1
        const lastDay = Math.min(firstDay + 6, new Date(Date.UTC(insightStart.getUTCFullYear(), insightStart.getUTCMonth() + 1, 0)).getUTCDate())
        return {
          label: `${firstDay}-${lastDay}`,
          seconds: periodSecondsByBucket.get(String(index)) ?? 0,
        }
      })
      : Array.from({ length: 12 }, (_, index) => {
        const month = new Date(Date.UTC(insightStart.getUTCFullYear(), index, 1))
        return {
          label: month.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
          seconds: periodSecondsByBucket.get(String(index + 1).padStart(2, '0')) ?? 0,
        }
      })
  const maxPeriodBarSeconds = Math.max(0, ...periodBars.map((bar) => bar.seconds))
  const periodLabel = insightPeriod === 'week'
    ? `${insightStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} – ${new Date(insightEnd.getTime() - 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
    : insightPeriod === 'month'
      ? insightStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      : String(insightStart.getUTCFullYear())
  const searchResults = useMemo<SearchResult[]>(() => {
    const query = search.trim().toLowerCase()
    const matches = (...values: Array<string | number>) => !query || values.some((value) => String(value).toLowerCase().includes(query))
    return [
      ...tasks.filter((task) => matches(task.title, task.priority, task.duration)).map((item) => ({ kind: 'Task' as const, item })),
      ...events.filter((item) => matches(item.title, item.startsAt, item.location, item.notes)).map((item) => ({ kind: 'Event' as const, item })),
      ...goals.filter((goal) => matches(goal.title, goal.category, ...goal.milestones.map((milestone) => milestone.title))).map((item) => ({ kind: 'Goal' as const, item })),
    ]
  }, [tasks, events, goals, search])
  const hasHomeLeftWidgets = homeWidgets.progress || homeWidgets.tasks
  const hasHomeRightWidgets = homeWidgets.focus || homeWidgets.events
  const homeLayoutClass = !hasHomeLeftWidgets ? 'right-only' : !hasHomeRightWidgets ? 'left-only' : ''
  const removeEvent = (id: number) => {
    setEvents((items) => items.filter((item) => item.id !== id))
    if (keyboardEventId === id) setKeyboardEventId(null)
  }
  const renderEventCard = (item: EventItem) => {
    const date = new Date(item.startsAt)
    const isPast = date.getTime() <= currentTime
    const today = new Date(currentTime)
    today.setHours(0, 0, 0, 0)

    const eventDay = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate()
    )

    const daysLeft = Math.round(
      (eventDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    )
    return <article
      id={`event-row-${item.id}`}
      data-event-id={item.id}
      tabIndex={0}
      aria-label={`${item.title}, ${isPast ? 'past' : 'upcoming'}. Press Enter or E to edit.`}
      onFocus={() => setKeyboardEventId(item.id)}
      className={`event-card${isPast ? ' past' : ''}${keyboardEventId === item.id ? ' keyboard-selected' : ''}`}
      key={item.id}
    >
      <div className="event-date-block">
        <span>{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
        <strong>{date.toLocaleDateString('en-US', { day: '2-digit' })}</strong>
        <small>{date.toLocaleDateString('en-US', { month: 'short' })}</small>
      </div>
      <div className="event-details">
        <div className="event-time-row"><time dateTime={item.startsAt}>{date.toLocaleDateString('en-US', { weekday: 'short' })} · {date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time>{isPast && <span className="event-past-label">Past</span>}</div>
        <h2 className="event-title">
          {item.title}
          {!isPast && (
            <span className="event-days-left"> · {daysLeft === 0
              ? 'Today'
              : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</span>
          )}
        </h2>
        {item.location && <p className="event-location">{item.location}</p>}
        {item.notes && <p className="event-notes">{item.notes}</p>}
      </div>
      <div className="event-actions">
        <button className="edit-button" onClick={() => startEditEvent(item)} aria-label={`Edit ${item.title}`} title="Edit event"><Pencil size={14} /></button>
        <button className="delete-button" onClick={() => removeEvent(item.id)} aria-label={`Delete ${item.title}`} title="Delete event"><Trash2 size={15} /></button>
      </div>
    </article>
  }
  const renderAccountMenu = () => showProfileMenu && <div className="profile-menu" role="dialog" aria-label="Account">
    <div className="profile-menu-heading">
      <strong>{profileName}</strong>
      <span>{user.email ?? workspaceName}</span>
    </div>
    <button className="profile-menu-action" onClick={() => {
      setShowProfileMenu(false)
      void onSignOut().catch((error: unknown) => {
        setAccountError(error instanceof Error ? error.message : 'Could not sign out.')
      })
    }}><LogOut size={15} /> Sign out</button>
  </div>

  return (
    <div className={`app-shell${activeView === 'Events' && eventsView === 'Calendar' ? ' calendar-app-shell' : ''}${ultraFocus ? ' ultra-focus-app-shell' : ''}`}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Check size={15} strokeWidth={3} /></div><span>{workspaceName}</span></div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon; return (
              <button key={item.label} title={item.label} aria-label={item.label} className={activeView === item.label ? 'nav-item active' : 'nav-item'} onClick={() => setActiveView(item.label)}>
                <Icon size={17} /><span>{item.label}</span>
              </button>
            )
          })}
          <button className="mobile-settings-button nav-item" aria-label="Settings" onClick={() => setShowSettings(true)}>
            <Settings size={17} />
            <span>Settings</span>
          </button>
          <div className="account-menu-anchor mobile-account-menu-anchor" ref={profileMenuRef}>
            <button
              className="mobile-account-button nav-item"
              aria-label="Account"
              aria-expanded={showProfileMenu}
              aria-haspopup="dialog"
              onClick={() => setShowProfileMenu((open) => !open)}
            >
              <UserRound size={17} />
              <span>Account</span>
            </button>
            {renderAccountMenu()}
          </div>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" title="Search" aria-label="Search" onClick={() => { setShowSearch(true); setSearch('') }}><Search size={17} /><span>Search</span></button>
          <button className="nav-item theme-toggle" title={resolvedTheme === 'light' ? 'Dark mode' : 'Light mode'} onClick={() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light')}>
            {resolvedTheme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            <span>{resolvedTheme === 'light' ? 'Dark mode' : 'Light mode'}</span>
          </button>
          <button className="nav-item" title="Settings" aria-label="Settings" onClick={() => setShowSettings(true)}><Settings size={17} /><span>Settings</span></button>
          {(syncStatus === 'error' || syncStatus === 'conflict') && <div className={`cloud-sync-status ${syncStatus}`}>
            <span role="status">{syncStatus === 'conflict' ? 'Sync conflict' : syncError}</span>
            {syncStatus === 'error' && <button onClick={() => setSyncRetry((count) => count + 1)}>Retry</button>}
            {syncStatus === 'conflict' && syncConflict && <>
              <button onClick={() => resolveSyncConflict('cloud')} title="Discard local pending edits and use the cloud copy">Use cloud</button>
              <button onClick={() => resolveSyncConflict('local')} title="Keep your edits and apply them over the latest cloud copy">Keep mine</button>
            </>}
          </div>}
          {(syncStatus === 'error' || syncStatus === 'conflict') && syncError && <p className="cloud-sync-error" role="alert">{syncError}</p>}
          {accountError && <p className="cloud-sync-error" role="alert">{accountError}</p>}
          <div className="account-menu-anchor desktop-account-menu-anchor" ref={desktopProfileMenuRef}>
            <button
              className="nav-item account-menu-button"
              aria-label="Account"
              aria-expanded={showProfileMenu}
              aria-haspopup="dialog"
              onClick={() => setShowProfileMenu((open) => !open)}
            >
              <UserRound size={17} />
              <span>Account</span>
            </button>
            {renderAccountMenu()}
          </div>
        </div>
      </aside>

      <main className={activeView === 'Events' && eventsView === 'Calendar' ? 'main calendar-main' : 'main'}>
        {activeView === 'Today' && (
          <>
            <header className="topbar">
              <div><p className="eyebrow">{todayLabel}</p><h1>{greeting}, {profileName}</h1></div>
              <div className="header-status-pill"><span className="status-dot" aria-hidden="true" /><span>{workspaceName}</span></div>
            </header>
            {!hasHomeLeftWidgets && !hasHomeRightWidgets && <div className="home-widgets-empty"><p>All widgets are hidden.</p><button className="text-button" onClick={() => setShowSettings(true)}>Choose widgets in Settings</button></div>}
            <div className={`dashboard-grid ${homeLayoutClass}`}>
              <section className="left-column">
                {homeWidgets.progress && <div className="progress-card">
                  <div className="progress-heading"><span>Today's progress</span><button className="progress-date" onClick={regenerateToday}><CalendarDays size={14} /> Regenerate plan</button></div>
                  <div className="progress-content">
                    <div className="metric"><strong>{formatDuration(Math.floor(totalProductiveSeconds / 60))}</strong><span>productive time</span></div>
                    <div className="metric"><strong>{completed} of {todayTasks.length}</strong><span>tasks completed</span></div>
                    <div className="ring" style={{ '--progress': `${progress * 3.6}deg` } as React.CSSProperties}><div>{progress}%</div></div>
                  </div>
                </div>}
                {homeWidgets.tasks && <section className="home-tasks-widget">
                  <div className="section-heading"><div><h2>Today's tasks</h2><span>{todayTasks.length - completed} remaining</span></div><button className="text-button" onClick={startNewTask}><Plus size={16} /> Add task</button></div>
                  <div className="task-list">
                    {homeTodayTasks.map((task) => (
                      <div id={`task-row-${task.id}`} tabIndex={0} aria-label={`${task.title}, ${task.done ? 'completed' : 'incomplete'}. Press Enter to toggle.`} className={`${task.done ? 'task-row completed' : 'task-row'}${keyboardTaskId === task.id ? ' keyboard-selected' : ''}`} key={task.id} ref={(element) => {
                        if (element) taskRowRefs.current.set(task.id, element)
                        else taskRowRefs.current.delete(task.id)
                      }}>
                        <button className="check-button" onClick={() => toggleTask(task.id)} aria-label="Toggle task">{task.done && <Check size={13} strokeWidth={3} />}</button>
                        <div className="task-main"><strong>{task.title}</strong>{task.done && task.completedAt && <small className="task-completion-date">{formatCompletionDate(task.completedAt)}</small>}</div>
                        <span className="duration">{formatDuration(task.duration)}</span>
                        <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>
                        {!task.done && (
                          <button
                            className="edit-button"
                            onClick={() => startEditTask(task)}
                            aria-label={`Edit ${task.title}`}
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>}
              </section>
              <aside className="right-column">
                {homeWidgets.events && <section className="home-events-card">
                  <div className="card-title"><span>Upcoming events</span><button className="text-button" onClick={() => setActiveView('Events')}>View all</button></div>
                  {upcomingHomeEvents.length ? <div className="home-events-list">{upcomingHomeEvents.map((item) => {
                    const date = new Date(item.startsAt)
                    return <button className="home-event-item" key={item.id} onClick={() => setActiveView('Events')}>
                      <span className="home-event-date"><strong>{date.toLocaleDateString('en-US', { day: '2-digit' })}</strong><small>{date.toLocaleDateString('en-US', { month: 'short' })}</small></span>
                      <span className="home-event-copy"><strong>{item.title}</strong><small>{date.toLocaleDateString('en-US', { weekday: 'short' })} · {date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span>
                    </button>
                  })}</div> : <p className="time-empty">No events in the next 10 days. Add one in Events.</p>}
                </section>}
                {homeWidgets.focus && <section className="focus-card">
                  <div className="focus-header"><span>Current focus session</span><span className={timerRunning ? 'live-dot running' : 'live-dot'} /></div>
                  <select className="focus-select" value={homeFocusTask?.id ?? ''} disabled={!homeFocusTasks.length} onChange={(event) => changeFocusedTask(Number(event.target.value))}>
                    {homeFocusTasks.length ? homeFocusTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>) : <option value="">No unfinished tasks for today</option>}
                  </select>
                  <div className="timer">{formatTime(seconds)}</div>
                  <div className="focus-actions">
                    {!timerRunning ? (
                      <button className="timer-button" onClick={startHomeTimer} disabled={!homeFocusTask}><Play size={17} fill="currentColor" />Start session</button>
                    ) : (
                      <>
                        <button className="timer-button pause" onClick={timerPaused ? resumeTimer : pauseTimer}>{timerPaused ? <Play size={17} fill="currentColor" /> : <Pause size={17} fill="currentColor" />}{timerPaused ? 'Resume' : 'Pause'}</button>
                        <button className="timer-button stop" onClick={stopSession}>Stop & save</button>
                      </>
                    )}
                  </div>
                </section>}
              </aside>
            </div>
          </>
        )}

        {activeView === 'Tasks' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Backlog</p><h1>Tasks</h1></div><button className="primary-button" onClick={startNewTask}><Plus size={16} /> New task</button></header>
            <div className="toolbar"><div className="segmented">{(['All', 'Today', 'Backlog', 'Completed'] as const).map((filter) =>
              <button className={taskFilter === filter ? 'active' : ''} key={filter} onClick={() => setTaskFilter(filter)}>{filter}</button>
            )}</div><div className="task-tools"><span className="task-count-label">{filteredTasks.length} {filteredTasks.length === 1 ? 'task' : 'tasks'}</span><div className="search-input"><Search size={15} /><input className="filter-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" /></div></div></div>
            <div className="task-list management-list">{filteredTasks.map((task, index) =>
              <div
                id={`task-row-${task.id}`}
                tabIndex={0}
                aria-label={`${task.title}, ${task.done ? 'completed' : 'incomplete'}. Press Enter to toggle.`}
                className={`${task.done ? 'task-row completed' : 'task-row'}${keyboardTaskId === task.id ? ' keyboard-selected' : ''}${draggedTaskId === task.id ? ' dragging' : ''}${dropTaskId === task.id ? ' drop-target' : ''}`}
                key={task.id}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  setDropTaskId(task.id)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const bounds = event.currentTarget.getBoundingClientRect()
                  moveVisibleTask(draggedTaskId ?? Number(event.dataTransfer.getData('text/plain')), task.id, event.clientY >= bounds.top + bounds.height / 2)
                  setDraggedTaskId(null)
                  setDropTaskId(null)
                }}
              >
                <button
                  className="task-drag-handle"
                  draggable
                  aria-label={`Reorder ${task.title}. Use the up and down arrow keys to move.`}
                  title="Drag to reorder, or use the up and down arrow keys"
                  onDragStart={(event) => {
                    event.stopPropagation()
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', String(task.id))
                    setDraggedTaskId(task.id)
                  }}
                  onDragEnd={() => {
                    setDraggedTaskId(null)
                    setDropTaskId(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                    const targetIndex = index + (event.key === 'ArrowUp' ? -1 : 1)
                    const targetTask = filteredTasks[targetIndex]
                    if (!targetTask || targetTask.done !== task.done) return
                    event.preventDefault()
                    moveVisibleTask(task.id, targetTask.id, event.key === 'ArrowDown')
                  }}
                >
                  <GripVertical size={15} />
                </button>
                <button className="check-button" onClick={() => toggleTask(task.id)}>{task.done && <Check size={13} strokeWidth={3} />}</button>
                <div className="task-main"><strong>{task.title}</strong>{task.done && task.completedAt && <small className="task-completion-date">{formatCompletionDate(task.completedAt)}</small>}</div>

                {!task.done && (
                  <button
                    className={task.today ? 'today-toggle in-today' : 'today-toggle in-backlog'}
                    onClick={() =>
                      setTasks((items) =>
                        items.map((item) =>
                          item.id === task.id
                            ? { ...item, today: !item.today }
                            : item
                        )
                      )
                    }
                  >
                    {task.today ? 'Today' : 'Backlog'}
                  </button>
                )}

                <span className="duration">{formatDuration(task.duration)}</span>
                <div className="row-actions">
                  {!task.done && (
                    <button
                      className="edit-button"
                      onClick={() => startEditTask(task)}
                      aria-label={`Edit ${task.title}`}
                    >
                      <Pencil size={14} />
                    </button>
                  )}

                  <button
                    className="delete-button"
                    onClick={() => deleteTask(task.id)}
                    aria-label={`Delete ${task.title}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>)}</div>
          </section>
        )}

        {activeView === 'Events' && (
          <section className={`view-page events-page${eventsView === 'Calendar' ? ' calendar-mode' : ''}`}>
            <header className="page-header">
              <div><p className="eyebrow">Your calendar</p><h1>Events</h1></div>
              <button className="primary-button" onClick={startNewEvent}><Plus size={16} /> New event</button>
            </header>
            <div className="event-toolbar">
              <div className="segmented">
                <button className={eventsView === 'List' ? 'active' : ''} onClick={() => setEventsView('List')}>List</button>
                <button className={eventsView === 'Calendar' ? 'active' : ''} onClick={() => setEventsView('Calendar')}>Calendar</button>
              </div>
            </div>
            {eventsView === 'List' && (upcomingEvents.length ? (
              <div className="event-list">
                {upcomingEvents.map(renderEventCard)}
              </div>
            ) : (
              <div className="events-empty">
                <CalendarDays size={26} />
                <h2>{events.length ? 'No upcoming events' : 'No events scheduled'}</h2>
                <p>{events.length ? 'Past events are available in Calendar view.' : 'Add events to keep track of what’s ahead.'}</p>
                <button className="primary-button" onClick={startNewEvent}><Plus size={15} /> Add your first event</button>
              </div>
            ))}
            {eventsView === 'Calendar' && <div className="events-calendar-layout">
              <section className="calendar-card">
                <header className="calendar-header">
                  <div><h2>{calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><span>{events.length} total events</span></div>
                  <div className="calendar-nav">
                    <button className="secondary-button calendar-step-button" aria-label="Previous month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
                    <button className="secondary-button today-button" onClick={() => { const today = new Date(); setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1)) }}>Today</button>
                    <button className="secondary-button calendar-step-button" aria-label="Next month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
                  </div>
                </header>
                <div className="calendar-grid" role="grid" aria-label={calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} style={{ gridTemplateRows: `24px repeat(${calendarWeekCount}, minmax(0, 1fr))` }}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
                  {calendarCells.map((day, index) => {
                    if (day === null) return <span className="calendar-day empty" key={`empty-${index}`} />
                    const date = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day)
                    const dateKey = toLocalDateKey(date)
                    const dayEvents = events.filter((item) => item.startsAt.slice(0, 10) === dateKey)
                      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
                    const today = dateKey === toLocalDateKey(new Date(currentTime))
                    return <div role="gridcell" aria-label={`${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${dayEvents.length ? `, ${dayEvents.length} events` : ''}`} className={`calendar-day${today ? ' today' : ''}${dayEvents.length ? ' has-events' : ''}`} key={dateKey} onClick={(event) => {
                      if (event.target instanceof Element && event.target.closest('button')) return
                      startNewEventOnDate(dateKey)
                    }}>
                      <button className="calendar-day-number" onClick={() => { setKeyboardEventId(dayEvents[0]?.id ?? null); setOpenCalendarDate(dateKey) }}>{day}</button>
                      <div className="calendar-day-events">{dayEvents.slice(0, calendarPreviewLimit).map((item) => {
                        const eventDate = new Date(item.startsAt)
                        const past = eventDate.getTime() <= currentTime
                        return <button className={past ? 'calendar-event-chip past' : 'calendar-event-chip'} key={item.id} title={item.title} onFocus={() => setKeyboardEventId(item.id)} onClick={() => { setKeyboardEventId(item.id); setOpenCalendarDate(dateKey) }}>
                          <time>{eventDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time><span>{item.title}</span>
                        </button>
                      })}</div>
                      {dayEvents.length > calendarPreviewLimit && <button className="calendar-more-events" onClick={() => setOpenCalendarDate(dateKey)}>+{dayEvents.length - calendarPreviewLimit} more</button>}
                    </div>
                  })}
                </div>
              </section>
            </div>}
          </section>
        )}

        {activeView === 'Goals' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Direction</p><h1>Goals</h1></div><button className="primary-button" onClick={() => setShowGoalForm(true)}><Plus size={16} /> New goal</button></header>
            {showGoalForm && <GoalForm draft={goalDraft} setDraft={setGoalDraft} onAdd={addGoal} onCancel={() => { setEditingGoalId(null); setShowGoalForm(false) }} />}
            <div className="goal-toolbar"><div className="goal-category-filters" aria-label="Filter goals by category">
              {['All', ...goalCategories].map((category) => <button key={category} className={goalCategoryFilter === category ? 'active' : ''} onClick={() => setGoalCategoryFilter(category)}>{category}</button>)}
            </div><span>{filteredGoals.length} {filteredGoals.length === 1 ? 'goal' : 'goals'}</span></div>
            {activeGoals.length > 0
              ? <div className="goals-grid">{activeGoals.map(renderGoalCard)}</div>
              : <div className="empty-state">No active goals in this category.</div>}
            <section className="completed-goals-section" aria-label="Completed goals">
              <div className="collapsible-divider">
                <span aria-hidden="true" />
                <button type="button" aria-expanded={showCompletedGoals} aria-controls="completed-goals-list" onClick={() => setShowCompletedGoals((shown) => !shown)}>
                  <span>Completed goals ({completedGoals.length})</span>
                  <ChevronDown size={15} className={showCompletedGoals ? 'expanded' : ''} />
                </button>
                <span aria-hidden="true" />
              </div>
              <div id="completed-goals-list" hidden={!showCompletedGoals}>
                {completedGoals.length > 0
                  ? <div className="goals-grid">{completedGoals.map(renderGoalCard)}</div>
                  : <div className="empty-state">No completed goals yet.</div>}
              </div>
            </section>
          </section>
        )}

        {activeView === 'Focus' && (
          <section className="view-page focus-page">
            <header className="page-header">
              <div><p className="eyebrow">Deliberate work</p><h1>Focus</h1></div>
              <div className="header-status-pill"><span className="status-dot" aria-hidden="true" /><span>Today:</span><strong>{formatDuration(Math.floor(totalProductiveSeconds / 60))} / {formatDuration(capacity)} goal</strong></div>
            </header>
            <div className="focus-layout">
              <section className="focus-main-card">
                <div className="focus-card-topline"><span className={timerRunning && !timerPaused ? 'live-dot running' : 'live-dot'} />{timerRunning ? timerPaused ? 'Session paused' : 'Session in progress' : 'Ready when you are'}</div>
                <label className="focus-task-label">Working on
                  <select value={focusSelectedTask?.id ?? ''} disabled={!focusTasks.length || timerRunning} onChange={(event) => changeFocusedTask(Number(event.target.value))}>
                    {focusTasks.length ? focusTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>) : <option value="">No unfinished tasks</option>}
                  </select>
                </label>
                <div className="focus-timer-stage">
                  <span className="focus-timer-status">{timerRunning ? (timerPaused ? 'Paused' : 'Focusing') : seconds > 0 ? 'Paused' : 'Ready'}</span>
                  <div className="focus-large-time">{formatTime(seconds)}</div>
                  <span className="focus-timer-task">{focusSelectedTask?.title ?? 'No unfinished tasks'}</span>
                </div>
                <div className="focus-actions">
                  {!timerRunning ? (
                    <button className="timer-button" onClick={() => focusSelectedTask && startTimer(focusSelectedTask.id)} disabled={!focusSelectedTask}><Play size={18} />Start focus session</button>
                  ) : (
                    <>
                      <button className="timer-button pause" onClick={timerPaused ? resumeTimer : pauseTimer}>{timerPaused ? <Play size={18} /> : <Pause size={18} />}{timerPaused ? 'Resume session' : 'Pause session'}</button>
                      <button className="timer-button stop" onClick={stopSession}>Stop & save</button>
                    </>
                  )}
                </div>
                <p className="focus-timer-note">Timer sessions are the source for your focus totals and insights.</p>
              </section>
              <section className="session-card">
                <div className="session-card-heading"><div><p className="eyebrow">Your activity</p><h2>Recent sessions</h2></div><span>{sessions.length} total</span></div>
                {sessions.length ? <div className="session-list">{sessions.slice(0, 6).map((session) => <div className="session-row" key={session.id}>
                  <div className="session-copy"><strong>{session.task}</strong><small>{new Date(`${session.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {session.source === 'manual' ? 'Untracked' : 'Timer'}</small></div>
                  <b>{formatDuration(Math.round(session.seconds / 60))}</b>
                  <button className="delete-button" onClick={() => { setDeletedSession(session); setSessions((items) => items.filter((item) => item.id !== session.id)) }} aria-label={`Delete ${session.task} session`}><Trash2 size={14} /></button>
                </div>)}</div> : <div className="session-empty">Your completed timer sessions will appear here.</div>}
                {deletedSession && <div className="session-undo" role="status"><span>Session deleted</span><button type="button" onClick={undoSessionDelete}>Undo</button></div>}
                <div className="missed-session">
                  <div><strong>Missed the timer?</strong><p>Add it to your log. Untracked sessions stay out of focus stats.</p></div>
                  <div className="missed-session-controls">
                    <label><input type="number" min="1" max="240" step="1" value={missedSessionMinutes} aria-label="Missed session duration in minutes" onChange={(event) => setMissedSessionMinutes(Number(event.target.value))} /> min</label>
                    <button type="button" className="secondary-button" disabled={!focusSelectedTask || timerRunning || missedSessionMinutes < 1 || missedSessionMinutes > 240} onClick={logMissedSession}><Plus size={14} /> Log session</button>
                  </div>
                </div>
              </section>
            </div>
            <section className="focus-insights-section" aria-label="Insights">
              <header className="insights-header">
                <div className="insights-title-group">
                  <div><p className="eyebrow">Focus history</p><h2>Insights</h2></div>
                  <button type="button" className="insights-toggle" aria-expanded={showInsights} aria-controls="focus-insights-content" onClick={() => setShowInsights((shown) => !shown)}>
                    <span>{showInsights ? 'Hide insights' : 'Show insights'}</span>
                    <ChevronDown size={15} className={showInsights ? 'expanded' : ''} />
                  </button>
                </div>
                <div className="insight-controls">
                  <div className="segmented" role="group" aria-label="Insight period">
                    {(['week', 'month', 'year'] as const).map((period) => <button
                      type="button"
                      className={insightPeriod === period ? 'active' : ''}
                      aria-pressed={insightPeriod === period}
                      key={period}
                      onClick={() => { setInsightPeriod(period); setInsightPeriodOffset(0) }}
                    >{period[0].toUpperCase() + period.slice(1)}</button>)}
                  </div>
                  <div className="insight-period-nav">
                    <button type="button" aria-label={`Previous ${insightPeriod}`} onClick={() => setInsightPeriodOffset((offset) => offset - 1)}><ChevronLeft size={17} /></button>
                    <strong>{periodLabel}</strong>
                    <button type="button" aria-label={`Next ${insightPeriod}`} disabled={insightPeriodOffset >= 0} onClick={() => setInsightPeriodOffset((offset) => Math.min(0, offset + 1))}><ChevronRight size={17} /></button>
                  </div>
                </div>
              </header>
              <div id="focus-insights-content" className="insights-body" hidden={!showInsights}>
                <div className="insight-stats">
                  <div><span>Focus time</span><strong>{formatDuration(Math.floor(periodFocusSeconds / 60))}</strong></div>
                  <div><span>Sessions</span><strong>{periodSessions.length}</strong></div>
                  <div><span>Tasks completed</span><strong>{periodTasksCompleted}</strong></div>
                  <div><span>Average focus per day</span><strong>{formatDuration(periodAverageDailyMinutes)}</strong></div>
                  <div><span>Average session</span><strong>{formatDuration(periodAverageSessionMinutes)}</strong></div>
                  <div><span>Longest session</span><strong>{formatDuration(Math.round(periodLongestSessionSeconds / 60))}</strong></div>
                </div>
                <div className="insight-grid">
                  <section className="chart-card"><h2>Focus time by {insightPeriod === 'week' ? 'day' : insightPeriod === 'month' ? 'week' : 'month'}</h2>{periodFocusSeconds ? <div className={`bar-chart ${insightPeriod === 'month' ? 'month-bars' : insightPeriod === 'year' ? 'all-time-bars' : ''}`} style={{ gridTemplateColumns: `repeat(${periodBars.length}, minmax(0, 1fr))` }}>{periodBars.map((bar) => <div key={bar.label} aria-label={`${bar.label}: ${formatDuration(Math.floor(bar.seconds / 60))}`}><small>{bar.seconds ? formatDuration(Math.floor(bar.seconds / 60)) : '—'}</small><div className={bar.seconds ? 'chart-bar' : 'chart-bar empty'} style={{ height: maxPeriodBarSeconds ? `${bar.seconds / maxPeriodBarSeconds * 100}%` : '0%' }} title={`${bar.label}: ${formatDuration(Math.floor(bar.seconds / 60))}`} /><span>{bar.label}</span></div>)}</div> : <div className="chart-empty">Complete a focus session to see activity for this {insightPeriod}.</div>}</section>
                </div>
              </div>
            </section>
          </section>
        )}

      </main>
      {ultraFocus && <button className="ultra-focus-exit" onClick={() => setUltraFocus(false)}><X size={14} /> Exit ultra focus</button>}

      {showTaskForm && <div className="modal-backdrop task-editor-overlay" onMouseDown={cancelTaskForm}>
        <div className="task-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="task-editor-title" onMouseDown={(event) => event.stopPropagation()}>
          <TaskForm draft={taskDraft} setDraft={setTaskDraft} isEditing={editingTaskId !== null} shortcutRepeatKey={shortcutRepeatKey} onAdd={addTask} onCancel={cancelTaskForm} />
        </div>
      </div>}
      {showEventForm && <div className="modal-backdrop event-editor-overlay" onMouseDown={cancelEventForm}>
        <div className="event-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="event-editor-title" onMouseDown={(event) => event.stopPropagation()}>
          <EventForm draft={eventDraft} setDraft={setEventDraft} isEditing={editingEventId !== null} shortcutRepeatKey={shortcutRepeatKey} onSave={saveEvent} onCancel={cancelEventForm} />
        </div>
      </div>}
      {openCalendarDate && <div className="modal-backdrop calendar-events-overlay" onMouseDown={() => setOpenCalendarDate(null)}>
        <section className="calendar-events-dialog" role="dialog" aria-modal="true" aria-labelledby="calendar-events-title" onMouseDown={(event) => event.stopPropagation()}>
          <header className="calendar-events-heading">
            <div>
              <h2 id="calendar-events-title">{new Date(`${openCalendarDate}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h2>
              <span>{openCalendarEvents.length} {openCalendarEvents.length === 1 ? 'event' : 'events'}</span>
            </div>
            <button className="cancel-button" onClick={() => setOpenCalendarDate(null)} aria-label="Close day events"><X size={16} /></button>
          </header>
          <div className="calendar-popup-event-list">{openCalendarEvents.map((item) => {
            const date = new Date(item.startsAt)
            return <article
              id={`event-row-${item.id}`}
              data-event-id={item.id}
              tabIndex={0}
              aria-label={`${item.title}. Press Enter or E to edit.`}
              onFocus={() => setKeyboardEventId(item.id)}
              className={`calendar-popup-event${keyboardEventId === item.id ? ' keyboard-selected' : ''}`}
              key={item.id}
            >
              <time dateTime={item.startsAt}>{date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time>
              <div><h3>{item.title}</h3>{item.location && <span>{item.location}</span>}{item.notes && <p>{item.notes}</p>}</div>
              <div className="event-actions">
                <button className="edit-button" onClick={() => { setOpenCalendarDate(null); startEditEvent(item) }} aria-label={`Edit ${item.title}`}><Pencil size={14} /></button>
                <button className="delete-button" onClick={() => removeEvent(item.id)} aria-label={`Delete ${item.title}`}><Trash2 size={14} /></button>
              </div>
            </article>
          })}{!openCalendarEvents.length && <div className="calendar-popup-empty">No events scheduled for this date.</div>}</div>
        </section>
      </div>}
      {showSearch && <div className="modal-backdrop" onMouseDown={() => setShowSearch(false)}>
        <div className="modal search-modal" onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-search">
            <Search size={17} />
            <input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Enter' && searchResults[0]) {
                event.preventDefault()
                openSearchResult(searchResults[0])
              }
            }} placeholder="Search tasks, events, and goals" />
            <button onClick={() => setShowSearch(false)}><X size={16} /></button>
          </div>
          <div className="search-results">{searchResults.length ? searchResults.map((result) => <button key={`${result.kind}-${result.item.id}`} onClick={() => openSearchResult(result)}>
            <span>{result.item.title}</span><small>{result.kind}</small>
          </button>) : <span>No results found</span>}</div>
        </div>
      </div>}
      {showSettings && <div className="modal-backdrop settings-overlay" onMouseDown={() => setShowSettings(false)}>
        <div className="modal settings-modal" onMouseDown={(event) => event.stopPropagation()}>
          <div className="modal-header"><h2>Settings</h2><button onClick={() => setShowSettings(false)}><X size={16} /></button></div>
          <label>Display name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
          <label>Workspace name<input value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} /></label>
          <div className="settings-appearance">
            <span>Appearance</span>
            <div className="appearance-options" role="group" aria-label="Appearance">
              <button className={theme === 'light' ? 'active' : ''} aria-label="Light theme" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}><Sun size={14} aria-hidden="true" />Light</button>
              <button className={theme === 'dark' ? 'active' : ''} aria-label="Dark theme" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}><Moon size={14} aria-hidden="true" />Dark</button>
              <button className={theme === 'auto' ? 'active' : ''} aria-label="Auto theme" aria-pressed={theme === 'auto'} title="Follows your system appearance" onClick={() => setTheme('auto')}><Monitor size={14} aria-hidden="true" />Auto</button>
            </div>
          </div>
          <label>Color scheme<div className="scheme-options">{(['Blue', 'Green', 'Purple', 'Amber'] as const).map((color) => <button key={color} className={accent === color ? `scheme active ${color.toLowerCase()}` : `scheme ${color.toLowerCase()}`} onClick={() => setAccent(color)} aria-label={`${color} color scheme`} title={color} />)}</div></label>
          <section className="settings-widget-section" aria-labelledby="settings-ultra-focus-title">
            <div className="settings-widget-heading"><h3 id="settings-ultra-focus-title">Ultra focus</h3><p>Hide the navigation and all other pages. Show only the Goals page.</p></div>
            <div className="settings-widget-options settings-ultra-focus-options"><label><input type="checkbox" checked={ultraFocus} onChange={(event) => setUltraFocus(event.target.checked)} /><span>Ultra focus</span></label></div>
          </section>
          <section className="settings-widget-section" aria-labelledby="settings-home-widgets-title">
            <div className="settings-widget-heading"><h3 id="settings-home-widgets-title">Home widgets</h3><p>Choose which sections appear on your Home page.</p></div>
            <div className="settings-widget-options">{homeWidgetOptions.map((widget) => <label key={widget.key}><input type="checkbox" checked={homeWidgets[widget.key]} onChange={(event) => setHomeWidgets({ ...homeWidgets, [widget.key]: event.target.checked })} /><span>{widget.label}</span></label>)}</div>
          </section>
          <label>Daily available time<strong>{formatDuration(capacity)}</strong></label>
          <input type="range" min="60" max="360" step="30" value={capacity} style={{ '--range-progress': `${Math.round(((capacity - 60) / 300) * 100)}%` } as CSSProperties} onChange={(event) => {
            const nextCapacity = Number(event.target.value)
            localStorage.setItem(capacityStorageKey, JSON.stringify(nextCapacity))
            setCapacity(nextCapacity)
          }} />
          <section className="keyboard-help">
            <h3>Keyboard shortcuts</h3>
            <div className="shortcut-list">
              <div><span>Search</span><kbd>⌘ / Ctrl + K</kbd></div>
              <div><span>Switch views: Home / Today, Tasks / Backlog, Events, Goals, Focus</span><kbd>H · T · V · G · F</kbd></div>
              <div><span>Switch views</span><kbd>⌘ / Ctrl + 1–5</kbd></div>
              <div><span>New task</span><kbd>Q</kbd></div>
              <div><span>New event</span><kbd>N</kbd></div>
              <div><span>Search</span><kbd>/</kbd></div>
              <div><span>Open settings / Help</span><kbd>?</kbd></div>
              <div><span>Start, pause, or resume focus</span><kbd>Space</kbd></div>
              <div><span>Next / previous task or event</span><kbd>J / K · ↓ / ↑</kbd></div>
              <div><span>Complete task / edit event</span><kbd>Enter</kbd></div>
              <div><span>Edit selected task or event</span><kbd>E</kbd></div>
              <div><span>Task priority</span><kbd>⌥ / Alt + 1/2/3</kbd></div>
              <div><span>Delete selected event</span><kbd>Delete</kbd></div>
              <div><span>Close open panels</span><kbd>Esc</kbd></div>
            </div>
            <p>Global shortcuts pause while you type in an input, textarea, or select.</p>
          </section>
          <button className="primary-button" onClick={() => setShowSettings(false)}>Save settings</button>
        </div>
      </div>}
    </div>
  )
}

function TaskForm({ draft, setDraft, isEditing, shortcutRepeatKey, onAdd, onCancel }: { draft: TaskDraft; setDraft: (draft: TaskDraft) => void; isEditing: boolean; shortcutRepeatKey: string | null; onAdd: () => void; onCancel: () => void }) {
  return <form className="task-editor" onSubmit={(event) => { event.preventDefault(); onAdd() }} onKeyDown={(event) => {
    if (event.repeat && shortcutRepeatKey === event.key.toLowerCase()) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
      return
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.requestSubmit()
      return
    }
    const priority = priorityFromShortcut(event.code, event.key)
    const textFieldFocused = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')
    const focusedPriorityShortcut = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !textFieldFocused
    if (priority && focusedPriorityShortcut) {
      event.preventDefault()
      setDraft({ ...draft, priority })
    }
  }}>
    <div className="task-editor-heading"><h3 id="task-editor-title">{isEditing ? 'Edit task' : 'New task'}</h3><button type="button" className="cancel-button" onClick={onCancel} aria-label="Close task editor"><X size={16} /></button></div>
    <div className="task-editor-fields">
      <label className="task-title-field">Task name<input autoFocus required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="What needs to get done?" /></label>
      <div className="selection-field" role="group" aria-label="Priority"><span>Priority</span><div className="selection-chips">{(['High', 'Medium', 'Low'] as const).map((priority, index) => <button key={priority} type="button" className={draft.priority === priority ? `selected ${priority.toLowerCase()}` : priority.toLowerCase()} aria-pressed={draft.priority === priority} aria-keyshortcuts={`Alt+${index + 1} ${index + 1}`} onClick={() => setDraft({ ...draft, priority })}>{priority}</button>)}</div></div>
      <div className="selection-field" role="group" aria-label="Task placement"><span>Schedule</span><div className="task-placement-options">
        <button type="button" className={draft.today ? 'today-toggle in-today' : 'today-toggle in-backlog'} aria-pressed={draft.today} onClick={() => setDraft({ ...draft, today: true })}>Today</button>
        <button type="button" className={!draft.today ? 'today-toggle in-today' : 'today-toggle in-backlog'} aria-pressed={!draft.today} onClick={() => setDraft({ ...draft, today: false })}>Backlog</button>
      </div></div>
    </div>
    <div className="estimate-field"><div className="estimate-heading"><span>Estimate</span><strong className="estimate-current">Selected · {draft.duration} min</strong></div><div className="estimate-control"><div className="estimate-presets" aria-label="Quick estimate options">{[15, 30, 45, 60, 90].map((minutes) => <button key={minutes} type="button" className={draft.duration === minutes ? 'selected' : ''} aria-pressed={draft.duration === minutes} onClick={() => setDraft({ ...draft, duration: minutes })}>{minutes}m</button>)}</div><label className="custom-estimate"><span className="custom-prefix">Custom</span><input aria-label="Custom estimate in minutes" type="number" min="5" step="5" value={draft.duration} onChange={(event) => setDraft({ ...draft, duration: Number(event.target.value) })} /><span className="custom-suffix">min</span></label></div></div>
    <p className="form-keyboard-hint">Tab / Shift+Tab to move · Cmd/Ctrl+Enter to save · Esc to cancel</p>
    <div className="task-editor-actions"><button type="button" className="cancel-button" onClick={onCancel}>Cancel</button><button type="submit">{isEditing ? 'Save changes' : 'Add task'}</button></div>
  </form>
}

function EventForm({ draft, setDraft, isEditing, shortcutRepeatKey, onSave, onCancel }: { draft: EventDraft; setDraft: (draft: EventDraft) => void; isEditing: boolean; shortcutRepeatKey: string | null; onSave: () => void; onCancel: () => void }) {
  return <form className="event-editor" onSubmit={(event) => { event.preventDefault(); onSave() }} onKeyDown={(event) => {
    if (event.repeat && shortcutRepeatKey === event.key.toLowerCase()) {
      event.preventDefault()
      event.stopPropagation()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.requestSubmit()
    }
  }}>
    <div className="event-editor-heading">
      <div><h2 id="event-editor-title">{isEditing ? 'Edit event' : 'New event'}</h2><p>Events move to Past automatically after their scheduled time.</p></div>
      <button type="button" className="cancel-button" onClick={onCancel} aria-label="Close event editor"><X size={16} /></button>
    </div>
    <label>Event name<input autoFocus required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="What’s happening?" /></label>
    <label>Date and time<input required type="datetime-local" value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} /></label>
    <label>Location <span className="optional-label">Optional</span><input value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} placeholder="Add a place or link" /></label>
    <label>Notes <span className="optional-label">Optional</span><textarea rows={3} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Details to remember" /></label>
    <p className="form-keyboard-hint">Tab / Shift+Tab to move · Cmd/Ctrl+Enter to save · Esc to cancel</p>
    <div className="event-editor-actions"><button type="button" className="cancel-button" onClick={onCancel}>Cancel</button><button type="submit">{isEditing ? 'Save changes' : 'Add event'}</button></div>
  </form>
}

function GoalForm({ draft, setDraft, onAdd, onCancel }: { draft: GoalDraft; setDraft: (draft: GoalDraft) => void; onAdd: () => void; onCancel: () => void }) {
  const updateMilestone = (id: number, title: string) => {
    setDraft({ ...draft, milestones: draft.milestones.map((milestone) => milestone.id === id ? { ...milestone, title } : milestone) })
  }
  const addMilestone = () => {
    setDraft({ ...draft, milestones: [...draft.milestones, { id: Date.now() + draft.milestones.length, title: '', done: false }] })
  }
  const removeMilestone = (id: number) => {
    setDraft({ ...draft, milestones: draft.milestones.filter((milestone) => milestone.id !== id) })
  }

  return <div className="goal-form">
    <div className="goal-form-fields">
      <input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Goal name" />
      <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}><option>Learning</option><option>Education</option><option>Career</option><option>Fitness</option><option>Personal</option></select>
    </div>
    <div className="milestone-editor">
      <div className="milestone-editor-heading"><strong>Milestones</strong><span>Break the goal into clear steps</span></div>
      {draft.milestones.map((milestone, index) => <div className="milestone-input-row" key={milestone.id}>
        <span>{index + 1}</span>
        <input value={milestone.title} onChange={(event) => updateMilestone(milestone.id, event.target.value)} placeholder={`Milestone ${index + 1}`} />
        <button type="button" className="delete-button" onClick={() => removeMilestone(milestone.id)} aria-label={`Remove milestone ${index + 1}`}><X size={14} /></button>
      </div>)}
      <button type="button" className="add-milestone-button" onClick={addMilestone}><Plus size={14} /> Add milestone</button>
    </div>
    <div className="goal-form-actions"><button onClick={onAdd}>{draft.title.trim() ? 'Save goal' : 'Add goal'}</button><button type="button" className="cancel-button" onClick={onCancel}>Cancel</button></div>
  </div>
}
