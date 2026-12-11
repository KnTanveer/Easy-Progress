import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3, CalendarDays, Check, ChevronDown, CircleUserRound, Clock3,
  LayoutGrid, ListChecks, Pause, Pencil, Play, Plus, Search, Settings,
  Target, Trash2, X,
} from 'lucide-react'
import './App.css'

type Priority = 'High' | 'Medium' | 'Low'
type Task = { id: number; title: string; category: string; duration: number; done: boolean; priority: Priority; today: boolean }
type Goal = { id: number; title: string; period: 'Monthly' | 'Weekly' | 'Long-term'; category: string; target: number; completed: number }
type Session = { id: number; task: string; category: string; seconds: number; date: string }

const initialTasks: Task[] = [
  { id: 1, title: 'Complete NIMCET mathematics', category: 'Learning', duration: 60, done: true, priority: 'High', today: true },
  { id: 2, title: 'Practice DSA problems', category: 'Learning', duration: 45, done: true, priority: 'High', today: true },
  { id: 3, title: 'Read backend documentation', category: 'Career', duration: 60, done: false, priority: 'Medium', today: true },
  { id: 4, title: 'Gym workout', category: 'Fitness', duration: 90, done: false, priority: 'High', today: true },
  { id: 5, title: 'Read 10 pages of a book', category: 'Personal', duration: 20, done: false, priority: 'Low', today: true },
]

const initialGoals: Goal[] = [
  { id: 1, title: 'Complete NIMCET algebra', period: 'Monthly', category: 'Learning', target: 12, completed: 8 },
  { id: 2, title: 'Finish 3 backend topics', period: 'Weekly', category: 'Career', target: 3, completed: 2 },
  { id: 3, title: 'Build a substantial backend project', period: 'Long-term', category: 'Career', target: 8, completed: 3 },
]

const navItems = [
  { label: 'Today', icon: LayoutGrid },
  { label: 'Tasks', icon: ListChecks },
  { label: 'Goals', icon: Target },
  { label: 'Focus', icon: Clock3 },
  { label: 'Insights', icon: BarChart3 },
]

function useStoredState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? JSON.parse(saved) : initial
    } catch { return initial }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue] as const
}

function App() {
  const [activeView, setActiveView] = useState('Today')
  const [tasks, setTasks] = useStoredState<Task[]>('ep-tasks', initialTasks)
  const [goals, setGoals] = useStoredState<Goal[]>('ep-goals', initialGoals)
  const [sessions, setSessions] = useStoredState<Session[]>('ep-sessions', [])
  const [capacity, setCapacity] = useStoredState('ep-capacity', 180)
  const [profileName, setProfileName] = useStoredState('ep-profile-name', 'Tanveer')
  const [workspaceName, setWorkspaceName] = useStoredState('ep-workspace-name', 'Personal workspace')
  const [baseProductiveMinutes, setBaseProductiveMinutes] = useStoredState('ep-base-productive', 155)
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerPaused, setTimerPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [selectedTaskId, setSelectedTaskId] = useState(initialTasks[2].id)
  const [showTaskForm, setShowTaskForm] = useState(false)
  const [showGoalForm, setShowGoalForm] = useState(false)
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null)
  const [editingGoalId, setEditingGoalId] = useState<number | null>(null)
  const [showSearch, setShowSearch] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [search, setSearch] = useState('')
  const [taskFilter, setTaskFilter] = useState<'All' | 'Today' | 'Completed'>('All')
  const [goalFilter, setGoalFilter] = useState<'All' | Goal['period']>('All')
  const [taskDraft, setTaskDraft] = useState({ title: '', category: 'Learning', duration: 30, priority: 'Medium' as Priority })
  const [goalDraft, setGoalDraft] = useState({ title: '', period: 'Monthly' as Goal['period'], category: 'Learning', target: 4 })
  const [todayLabel] = useState(() => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }))

  useEffect(() => {
    if (!timerRunning || timerPaused) return
    const interval = window.setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(interval)
  }, [timerRunning, timerPaused])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setShowSearch(true)
        setSearch('')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const todayTasks = tasks.filter((task) => task.today)
  const completed = todayTasks.filter((task) => task.done).length
  const progress = todayTasks.length ? Math.round((completed / todayTasks.length) * 100) : 0
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? tasks[0]
  const formatTime = (value: number) => `${String(Math.floor(value / 3600)).padStart(2, '0')}:${String(Math.floor((value % 3600) / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
  const formatDuration = (minutes: number) => minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`

  const toggleTask = (id: number) => setTasks((items) => items.map((task) => task.id === id ? { ...task, done: !task.done } : task))
  const deleteTask = (id: number) => setTasks((items) => items.filter((task) => task.id !== id))

  const addTask = () => {
    if (!taskDraft.title.trim()) return
    if (editingTaskId !== null) {
      setTasks((items) => items.map((task) => task.id === editingTaskId
        ? { ...task, title: taskDraft.title.trim(), category: taskDraft.category, duration: Number(taskDraft.duration), priority: taskDraft.priority }
        : task))
      setEditingTaskId(null)
    } else {
    setTasks((items) => [...items, { id: Date.now(), title: taskDraft.title.trim(), category: taskDraft.category, duration: Number(taskDraft.duration), priority: taskDraft.priority, done: false, today: true }])
    }
    setTaskDraft({ title: '', category: 'Learning', duration: 30, priority: 'Medium' })
    setShowTaskForm(false)
  }

  const startEditTask = (task: Task) => {
    setEditingTaskId(task.id)
    setTaskDraft({ title: task.title, category: task.category, duration: task.duration, priority: task.priority })
    setShowTaskForm(true)
  }

  const addGoal = () => {
    if (!goalDraft.title.trim()) return
    if (editingGoalId !== null) {
      setGoals((items) => items.map((goal) => goal.id === editingGoalId
        ? { ...goal, title: goalDraft.title.trim(), period: goalDraft.period, category: goalDraft.category, target: Number(goalDraft.target) }
        : goal))
      setEditingGoalId(null)
    } else {
    setGoals((items) => [...items, { id: Date.now(), title: goalDraft.title.trim(), period: goalDraft.period, category: goalDraft.category, target: Number(goalDraft.target), completed: 0 }])
    }
    setGoalDraft({ title: '', period: 'Monthly', category: 'Learning', target: 4 })
    setShowGoalForm(false)
  }

  const startEditGoal = (goal: Goal) => {
    setEditingGoalId(goal.id)
    setGoalDraft({ title: goal.title, period: goal.period, category: goal.category, target: goal.target })
    setShowGoalForm(true)
  }

  const stopSession = () => {
    if (timerRunning && selectedTask && seconds > 0) {
      setSessions((items) => [{ id: Date.now(), task: selectedTask.title, category: selectedTask.category, seconds, date: new Date().toISOString().slice(0, 10) }, ...items])
    }
    setTimerRunning(false)
    setTimerPaused(false)
    setSeconds(0)
  }

  const startTimer = () => {
    setTimerRunning(true)
    setTimerPaused(false)
  }

  const pauseTimer = () => setTimerPaused(true)
  const resumeTimer = () => setTimerPaused(false)
  const changeFocusedTask = (taskId: number) => {
    setSelectedTaskId(taskId)
    setTimerRunning(false)
    setTimerPaused(false)
    setSeconds(0)
  }

  const regenerateToday = () => {
    const ordered = [...tasks].sort((a, b) => {
      const rank = { High: 0, Medium: 1, Low: 2 }
      return rank[a.priority] - rank[b.priority] || b.duration - a.duration
    })
    let remaining = capacity
    const chosen = new Set<number>()
    for (const task of ordered) {
      if (remaining >= task.duration) { chosen.add(task.id); remaining -= task.duration }
    }
    setTasks((items) => items.map((task) => ({ ...task, today: chosen.has(task.id) })))
  }

  const filteredTasks = tasks.filter((task) =>
    (taskFilter === 'All' || (taskFilter === 'Today' ? task.today : task.done)) &&
    task.title.toLowerCase().includes(search.toLowerCase())
  )

  const todaySeconds = sessions.filter((session) => session.date === new Date().toISOString().slice(0, 10)).reduce((sum, session) => sum + session.seconds, 0)
  const totalProductiveSeconds = baseProductiveMinutes * 60 + todaySeconds
  const completedTaskCount = tasks.filter((task) => task.done).length
  const weeklyBars = Array.from({ length: 7 }, (_, index) => {
    const date = new Date()
    date.setDate(date.getDate() - (6 - index))
    const dateKey = date.toISOString().slice(0, 10)
    const seconds = sessions.filter((session) => session.date === dateKey).reduce((sum, session) => sum + session.seconds, 0)
    return seconds ? Math.max(12, Math.round(seconds / 60 / 60 * 100)) : [44, 68, 52, 82, 72, 38, 20][index]
  })
  const categoryMinutes = ['Learning', 'Education', 'Career', 'Fitness', 'Personal'].map((category) => ({
    name: category,
    seconds: sessions.filter((session) => session.category === category).reduce((sum, session) => sum + session.seconds, 0),
  })).filter((item) => item.seconds > 0)
  const categoryDistribution = categoryMinutes.length
    ? categoryMinutes.map((item) => ({ ...item, percent: Math.round(item.seconds / categoryMinutes.reduce((sum, entry) => sum + entry.seconds, 0) * 100) }))
    : [
        { name: 'Learning', percent: 62 },
        { name: 'Education', percent: 26 },
        { name: 'Career', percent: 12 },
      ]
  const filteredGoals = goalFilter === 'All' ? goals : goals.filter((goal) => goal.period === goalFilter)

  const searchResults = useMemo(() => [...tasks.map((task) => task.title), ...goals.map((goal) => goal.title)]
    .filter((item) => item.toLowerCase().includes(search.toLowerCase())), [tasks, goals, search])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Check size={15} strokeWidth={3} /></div><span>{workspaceName}</span></div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => { const Icon = item.icon; return (
            <button key={item.label} className={activeView === item.label ? 'nav-item active' : 'nav-item'} onClick={() => setActiveView(item.label)}>
              <Icon size={17} /><span>{item.label}</span>
            </button>
          ) })}
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => { setShowSearch(true); setSearch('') }}><Search size={17} /><span>Search</span><kbd>Ctrl K</kbd></button>
          <button className="nav-item" onClick={() => setShowSettings(true)}><Settings size={17} /><span>Settings</span></button>
          <button className="profile" onClick={() => setShowSettings(true)}><div className="avatar">{profileName.trim().charAt(0).toUpperCase() || 'U'}</div><div className="profile-copy"><strong>{profileName}</strong><span>{workspaceName}</span></div><ChevronDown size={14} /></button>
        </div>
      </aside>

      <main className="main">
        {activeView === 'Today' && (
          <>
            <header className="topbar">
              <div><p className="eyebrow">{todayLabel}</p><h1>Good afternoon, {profileName}</h1></div>
              <button className="icon-button" aria-label="Profile" onClick={() => setShowSettings(true)}><CircleUserRound size={20} /></button>
            </header>
            <div className="dashboard-grid">
              <section className="left-column">
                <div className="progress-card">
                  <div className="progress-heading"><span>Today's progress</span><button className="progress-date" onClick={regenerateToday}><CalendarDays size={14} /> Regenerate plan</button></div>
                  <div className="progress-content">
                    <div className="metric"><strong>{formatDuration(Math.floor(totalProductiveSeconds / 60))}</strong><span>productive time</span></div>
                    <div className="metric"><strong>{completed} of {todayTasks.length}</strong><span>tasks completed</span></div>
                    <div className="ring" style={{ '--progress': `${progress * 3.6}deg` } as React.CSSProperties}><div>{progress}%</div></div>
                  </div>
                </div>
                <div className="section-heading"><div><h2>Today's tasks</h2><span>{todayTasks.length - completed} remaining</span></div><button className="text-button" onClick={() => setShowTaskForm(true)}><Plus size={16} /> Add task</button></div>
                {showTaskForm && <TaskForm draft={taskDraft} setDraft={setTaskDraft} onAdd={addTask} onCancel={() => { setEditingTaskId(null); setShowTaskForm(false) }} />}
                <div className="task-list">
                  {todayTasks.map((task) => (
                    <div className={task.done ? 'task-row completed' : 'task-row'} key={task.id}>
                      <button className="check-button" onClick={() => toggleTask(task.id)} aria-label="Toggle task">{task.done && <Check size={13} strokeWidth={3} />}</button>
                      <div className="task-main"><strong>{task.title}</strong><span><i className={`category-dot ${task.category.toLowerCase()}`} />{task.category}</span></div>
                      <span className="duration">{formatDuration(task.duration)}</span>
                      <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>
                      <button className="edit-button" onClick={() => startEditTask(task)} aria-label={`Edit ${task.title}`}><Pencil size={14} /></button>
                    </div>
                  ))}
                </div>
              </section>
              <aside className="right-column">
                <section className="focus-card">
                  <div className="focus-header"><span>Current focus session</span><span className={timerRunning ? 'live-dot running' : 'live-dot'} /></div>
                  <select className="focus-select" value={selectedTaskId} onChange={(event) => changeFocusedTask(Number(event.target.value))}>
                    {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
                  </select>
                  <div className="timer">{formatTime(seconds)}</div>
                  <div className="focus-actions">
                    {!timerRunning ? (
                      <button className="timer-button" onClick={startTimer}><Play size={17} fill="currentColor" />Start session</button>
                    ) : (
                      <>
                        <button className="timer-button pause" onClick={timerPaused ? resumeTimer : pauseTimer}>{timerPaused ? <Play size={17} fill="currentColor" /> : <Pause size={17} fill="currentColor" />}{timerPaused ? 'Resume' : 'Pause'}</button>
                        <button className="timer-button stop" onClick={stopSession}>Stop & save</button>
                      </>
                    )}
                  </div>
                </section>
                <section className="time-card">
                  <div className="card-title"><span>Today's productive time</span><ChevronDown size={15} /></div>
                  <div className="time-total">{formatDuration(Math.floor(totalProductiveSeconds / 60))}</div>
                  <div className="time-bars">{[['Learning', '1h 35m', 62, 'learning'], ['Education', '40m', 26, 'education'], ['Career', '20m', 12, 'career']].map(([name, time, width, color]) =>
                    <div className="time-row" key={name}><div className="time-label"><span><i className={`category-dot ${color}`} />{name}</span><strong>{time}</strong></div><div className="bar-track"><div className={`bar-fill ${color}`} style={{ width: `${width}%` }} /></div></div>)}
                  </div>
                </section>
              </aside>
            </div>
          </>
        )}

        {activeView === 'Tasks' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Backlog</p><h1>Tasks</h1></div><button className="primary-button" onClick={() => setShowTaskForm(true)}><Plus size={16} /> New task</button></header>
            <div className="toolbar"><div className="segmented">{(['All', 'Today', 'Completed'] as const).map((filter) => <button className={taskFilter === filter ? 'active' : ''} key={filter} onClick={() => setTaskFilter(filter)}>{filter}</button>)}</div><input className="filter-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter tasks..." /></div>
            {showTaskForm && <TaskForm draft={taskDraft} setDraft={setTaskDraft} onAdd={addTask} onCancel={() => { setEditingTaskId(null); setShowTaskForm(false) }} />}
            <div className="task-list management-list">{filteredTasks.map((task) =>
              <div className={task.done ? 'task-row completed' : 'task-row'} key={task.id}>
                <button className="check-button" onClick={() => toggleTask(task.id)}>{task.done && <Check size={13} strokeWidth={3} />}</button>
                <div className="task-main"><strong>{task.title}</strong><span><i className={`category-dot ${task.category.toLowerCase()}`} />{task.category}</span></div>
                <button className="today-toggle" onClick={() => setTasks((items) => items.map((item) => item.id === task.id ? { ...item, today: !item.today } : item))}>{task.today ? 'Today' : 'Backlog'}</button>
                <span className="duration">{formatDuration(task.duration)}</span>
                <div className="row-actions"><button className="edit-button" onClick={() => startEditTask(task)} aria-label={`Edit ${task.title}`}><Pencil size={14} /></button><button className="delete-button" onClick={() => deleteTask(task.id)} aria-label="Delete task"><Trash2 size={15} /></button></div>
              </div>)}</div>
          </section>
        )}

        {activeView === 'Goals' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Direction</p><h1>Goals</h1></div><button className="primary-button" onClick={() => setShowGoalForm(true)}><Plus size={16} /> New goal</button></header>
            {showGoalForm && <GoalForm draft={goalDraft} setDraft={setGoalDraft} onAdd={addGoal} onCancel={() => { setEditingGoalId(null); setShowGoalForm(false) }} />}
            <div className="goal-toolbar"><div className="segmented">{(['All', 'Monthly', 'Weekly', 'Long-term'] as const).map((filter) => <button className={goalFilter === filter ? 'active' : ''} key={filter} onClick={() => setGoalFilter(filter)}>{filter}</button>)}</div><span>{filteredGoals.length} {filteredGoals.length === 1 ? 'goal' : 'goals'}</span></div>
            <div className="goals-grid">{filteredGoals.map((goal) => {
              const percent = Math.min(100, Math.round(goal.completed / goal.target * 100))
              return <article className={percent === 100 ? 'goal-card complete' : 'goal-card'} key={goal.id}><div className="goal-meta"><span>{goal.period}</span><span className={`goal-category ${goal.category.toLowerCase()}`}>{goal.category}</span></div><h2>{goal.title}</h2><div className="goal-progress-label"><span>{goal.completed} of {goal.target} milestones</span><strong>{percent}%</strong></div><div className="goal-track"><div style={{ width: `${percent}%` }} /></div><div className="goal-status">{percent === 100 ? 'Completed' : percent >= 50 ? 'On track' : 'In progress'}</div><div className="goal-actions"><button onClick={() => setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, completed: Math.max(0, item.completed - 1) } : item))}>−</button><button onClick={() => setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, completed: Math.min(item.target, item.completed + 1) } : item))}>{percent === 100 ? 'Completed' : 'Mark milestone'}</button><button className="goal-edit" onClick={() => startEditGoal(goal)} aria-label={`Edit ${goal.title}`}><Pencil size={13} /></button><button className="goal-delete" onClick={() => setGoals((items) => items.filter((item) => item.id !== goal.id))} aria-label={`Delete ${goal.title}`}><Trash2 size={13} /></button></div></article>
            })}</div>
          </section>
        )}

        {activeView === 'Focus' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Deliberate work</p><h1>Focus</h1></div></header>
            <div className="focus-layout">
              <section className="focus-main-card">
                <span className={timerRunning && !timerPaused ? 'live-dot running' : 'live-dot'} />
                <select value={selectedTaskId} onChange={(event) => changeFocusedTask(Number(event.target.value))}>{tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select>
                <div className="focus-large-time">{formatTime(seconds)}</div>
                {timerPaused && <span className="paused-label">Paused</span>}
                <div className="focus-actions">
                  {!timerRunning ? (
                    <button className="timer-button" onClick={startTimer}><Play size={18} />Start focus session</button>
                  ) : (
                    <>
                      <button className="timer-button pause" onClick={timerPaused ? resumeTimer : pauseTimer}>{timerPaused ? <Play size={18} /> : <Pause size={18} />}{timerPaused ? 'Resume session' : 'Pause session'}</button>
                      <button className="timer-button stop" onClick={stopSession}>Stop & save</button>
                    </>
                  )}
                </div>
              </section>
              <section className="session-card"><h2>Recent sessions</h2>{sessions.length ? sessions.slice(0, 6).map((session) => <div className="session-row" key={session.id}><div><strong>{session.task}</strong><span>{session.category}</span></div><b>{formatDuration(Math.round(session.seconds / 60))}</b><button className="delete-button" onClick={() => setSessions((items) => items.filter((item) => item.id !== session.id))} aria-label="Delete session"><Trash2 size={14} /></button></div>) : <div className="empty-state">Completed focus sessions will appear here.</div>}</section>
            </div>
          </section>
        )}

        {activeView === 'Insights' && (
          <section className="view-page">
            <header className="page-header"><div><p className="eyebrow">Last 7 days</p><h1>Insights</h1></div></header>
            <div className="insight-stats"><div><span>Total productive time</span><strong>{formatDuration(Math.floor(totalProductiveSeconds / 60))}</strong></div><div><span>Tasks completed</span><strong>{completedTaskCount}</strong></div><div><span>Daily average</span><strong>{formatDuration(Math.floor(totalProductiveSeconds / 7 / 60))}</strong></div></div>
            <div className="insight-grid"><section className="chart-card"><h2>Productive hours</h2><div className="bar-chart">{weeklyBars.map((height, index) => <div key={index}><div className="chart-bar" style={{ height: `${Math.min(100, height)}%` }} /><span>{['M','T','W','T','F','S','S'][index]}</span></div>)}</div></section><section className="chart-card"><h2>Time distribution</h2><div className="distribution">{categoryDistribution.map((item) => <div key={item.name}><div><span><i className={`category-dot ${item.name.toLowerCase().replace(' ', '-')}`} />{item.name}</span><strong>{item.percent}%</strong></div><div className="bar-track"><div className={`bar-fill ${item.name.toLowerCase()}`} style={{ width: `${item.percent}%` }} /></div></div>)}</div></section></div>
          </section>
        )}
      </main>

      {showSearch && <div className="modal-backdrop" onMouseDown={() => setShowSearch(false)}><div className="modal search-modal" onMouseDown={(event) => event.stopPropagation()}><div className="modal-search"><Search size={17} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks and goals" /><button onClick={() => setShowSearch(false)}><X size={16} /></button></div><div className="search-results">{searchResults.length ? searchResults.map((result) => <button key={result} onClick={() => { setShowSearch(false); setActiveView(goals.some((goal) => goal.title === result) ? 'Goals' : 'Tasks') }}>{result}</button>) : <span>No results found</span>}</div></div></div>}
      {showSettings && <div className="modal-backdrop" onMouseDown={() => setShowSettings(false)}><div className="modal settings-modal" onMouseDown={(event) => event.stopPropagation()}><div className="modal-header"><h2>Settings</h2><button onClick={() => setShowSettings(false)}><X size={16} /></button></div><label>Display name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label><label>Workspace name<input value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} /></label><label>Daily available time<strong>{formatDuration(capacity)}</strong></label><input type="range" min="60" max="360" step="30" value={capacity} onChange={(event) => setCapacity(Number(event.target.value))} /><label>Starting productive time (minutes)<input type="number" min="0" step="5" value={baseProductiveMinutes} onChange={(event) => setBaseProductiveMinutes(Math.max(0, Number(event.target.value)))} /></label><button className="primary-button" onClick={() => setShowSettings(false)}>Save settings</button></div></div>}
    </div>
  )
}

function TaskForm({ draft, setDraft, onAdd, onCancel }: { draft: { title: string; category: string; duration: number; priority: Priority }; setDraft: (draft: any) => void; onAdd: () => void; onCancel: () => void }) {
  return <div className="inline-form"><input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} onKeyDown={(event) => event.key === 'Enter' && onAdd()} placeholder="Task name" /><select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}><option>Learning</option><option>Education</option><option>Career</option><option>Fitness</option><option>Personal</option></select><select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}><option>High</option><option>Medium</option><option>Low</option></select><input className="duration-input" type="number" min="5" step="5" value={draft.duration} onChange={(event) => setDraft({ ...draft, duration: Number(event.target.value) })} /><button onClick={onAdd}>Save</button><button className="cancel-button" onClick={onCancel}><X size={15} /></button></div>
}

function GoalForm({ draft, setDraft, onAdd, onCancel }: { draft: { title: string; period: Goal['period']; category: string; target: number }; setDraft: (draft: any) => void; onAdd: () => void; onCancel: () => void }) {
  return <div className="inline-form"><input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Goal name" /><select value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })}><option>Monthly</option><option>Weekly</option><option>Long-term</option></select><select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}><option>Learning</option><option>Education</option><option>Career</option><option>Fitness</option><option>Personal</option></select><input className="duration-input" type="number" min="1" value={draft.target} onChange={(event) => setDraft({ ...draft, target: Number(event.target.value) })} /><button onClick={onAdd}>Save</button><button className="cancel-button" onClick={onCancel}><X size={15} /></button></div>
}

export default App
