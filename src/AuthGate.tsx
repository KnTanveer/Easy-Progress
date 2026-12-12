import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Check, LockKeyhole, Mail } from 'lucide-react'
import { hydrateUserData } from './cloudData'
import { ProgressApp } from './App'
import { getSupabaseClient, isSupabaseConfigured } from './supabase'

type AuthMode = 'login' | 'signup' | 'reset' | 'update-password'

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export default function AuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [recoveryMode, setRecoveryMode] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const sessionUserId = useRef<string | null>(null)

  useEffect(() => {
    if (!isSupabaseConfigured) return

    let active = true
    let authEventVersion = 0
    const client = getSupabaseClient()
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      authEventVersion += 1
      setCheckingSession(false)
      const nextUserId = nextSession?.user.id ?? null
      if (sessionUserId.current !== nextUserId) {
        sessionUserId.current = nextUserId
        setLoadedUserId(null)
      }
      setSession(nextSession)
      setCloudError(null)
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true)
      if (event === 'SIGNED_OUT') setRecoveryMode(false)
    })

    const initialEventVersion = authEventVersion
    void client.auth.getSession().then(({ data, error }) => {
      if (!active || authEventVersion !== initialEventVersion) return
      if (error) setCloudError(`Could not restore your session: ${error.message}`)
      else {
        sessionUserId.current = data.session?.user.id ?? null
        setSession(data.session)
      }
      setCheckingSession(false)
    }).catch((error: unknown) => {
      if (!active || authEventVersion !== initialEventVersion) return
      setCloudError(`Could not restore your session: ${errorText(error)}`)
      setCheckingSession(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const userId = session?.user.id
    if (!userId || recoveryMode) return

    let active = true
    void hydrateUserData(userId).then(() => {
      if (active) setLoadedUserId(userId)
    }).catch((error: unknown) => {
      if (active) setCloudError(errorText(error))
    })

    return () => {
      active = false
    }
  }, [session?.user.id, recoveryMode, retryCount])

  if (!isSupabaseConfigured) {
    return <AuthStatus
      title="Connect your Supabase project"
      message="Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your local .env file, then restart the app. See README.md for setup."
    />
  }

  if (checkingSession) {
    return <AuthStatus title="Loading your account" message="Checking your sign-in session…" />
  }

  if (recoveryMode) {
    return <AuthPage
      key="password-recovery"
      mode="update-password"
      onPasswordUpdated={() => setRecoveryMode(false)}
    />
  }

  if (session && loadedUserId === session.user.id) {
    return <ProgressApp
      key={session.user.id}
      user={session.user}
      onSignOut={async () => {
        const { error } = await getSupabaseClient().auth.signOut()
        if (error) throw error
      }}
    />
  }

  if (session) {
    if (cloudError) {
      return <AuthStatus
        title="Could not load your cloud data"
        message={cloudError}
        actionLabel="Retry"
        onAction={() => {
          setCloudError(null)
          setRetryCount((count) => count + 1)
        }}
        secondaryLabel="Sign out"
        onSecondaryAction={async () => {
          const { error } = await getSupabaseClient().auth.signOut()
          if (error) setCloudError(`Could not sign out: ${error.message}`)
        }}
      />
    }
    return <AuthStatus title="Loading your data" message="Preparing your tasks, goals, events, and settings…" />
  }

  return <AuthPage initialError={cloudError} />
}

function AuthPage({
  mode: initialMode = 'login',
  initialError,
  onPasswordUpdated,
}: {
  mode?: AuthMode
  initialError?: string | null
  onPasswordUpdated?: () => void
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError ?? '')
  const [notice, setNotice] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)

    try {
      const client = getSupabaseClient()
      if (mode === 'signup') {
        const { data, error: authError } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        })
        if (authError) throw authError
        if (!data.session) setNotice('Check your email to confirm your account, then sign in.')
      } else if (mode === 'login') {
        const { error: authError } = await client.auth.signInWithPassword({ email, password })
        if (authError) throw authError
      } else if (mode === 'reset') {
        const { error: authError } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        })
        if (authError) throw authError
        setNotice('If an account exists for that email, a password reset link is on its way.')
      } else {
        if (password !== confirmPassword) throw new Error('The passwords do not match.')
        const { error: authError } = await client.auth.updateUser({ password })
        if (authError) throw authError
        setNotice('Your password has been updated.')
        onPasswordUpdated?.()
      }
    } catch (submitError: unknown) {
      setError(errorText(submitError))
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'signup' ? 'Create your account'
    : mode === 'reset' ? 'Reset your password'
      : mode === 'update-password' ? 'Choose a new password'
        : 'Welcome back'
  const description = mode === 'signup' ? 'Save your progress and access it on any device.'
    : mode === 'reset' ? 'We’ll email you a link to reset your password.'
      : mode === 'update-password' ? 'Enter a new password for your account.'
        : 'Sign in to sync your progress across devices.'
  const showPassword = mode === 'login' || mode === 'signup' || mode === 'update-password'

  return <main className="auth-page">
    <section className="auth-card" aria-labelledby="auth-title">
      <div className="auth-brand"><span className="auth-brand-mark"><Check size={17} strokeWidth={3} /></span><span>Easy Progress</span></div>
      <h1 id="auth-title">{title}</h1>
      <p className="auth-description">{description}</p>
      <form onSubmit={(event) => void submit(event)}>
        {mode !== 'update-password' && <label className="auth-field">
          Email address
          <span><Mail size={16} /><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></span>
        </label>}
        {showPassword && <label className="auth-field">
          {mode === 'update-password' ? 'New password' : 'Password'}
          <span><LockKeyhole size={16} /><input type="password" autoComplete={mode === 'signup' || mode === 'update-password' ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" /></span>
        </label>}
        {mode === 'update-password' && <label className="auth-field">
          Confirm new password
          <span><LockKeyhole size={16} /><input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your new password again" /></span>
        </label>}
        {error && <p className="auth-message error" role="alert">{error}</p>}
        {notice && <p className="auth-message notice" role="status">{notice}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signup' ? 'Create account'
            : mode === 'reset' ? 'Send reset link'
              : mode === 'update-password' ? 'Update password' : 'Sign in'}
        </button>
      </form>
      <div className="auth-links">
        {mode === 'login' && <>
          <button type="button" onClick={() => { setError(''); setNotice(''); setMode('signup') }}>Create an account</button>
          <button type="button" onClick={() => { setError(''); setNotice(''); setMode('reset') }}>Forgot password?</button>
        </>}
        {(mode === 'signup' || mode === 'reset') && <button type="button" onClick={() => { setError(''); setNotice(''); setMode('login') }}>Back to sign in</button>}
      </div>
    </section>
  </main>
}

function AuthStatus({
  title,
  message,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
}: {
  title: string
  message: string
  actionLabel?: string
  onAction?: () => void
  secondaryLabel?: string
  onSecondaryAction?: () => Promise<void>
}) {
  return <main className="auth-page">
    <section className="auth-card auth-status-card">
      <div className="auth-brand"><span className="auth-brand-mark"><Check size={17} strokeWidth={3} /></span><span>Easy Progress</span></div>
      <h1>{title}</h1>
      <p className="auth-description" role="status">{message}</p>
      {actionLabel && onAction && <button className="auth-submit" onClick={onAction}>{actionLabel}</button>}
      {secondaryLabel && onSecondaryAction && <button className="auth-secondary" onClick={() => void onSecondaryAction()}>{secondaryLabel}</button>}
    </section>
  </main>
}
