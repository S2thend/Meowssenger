import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import App from './App'
import LanguageProvider from './i18n/LanguageProvider'
import { useI18n } from './i18n/useI18n'
import { defaultId } from './chat/accountDB'
import { closeAccounts, listUsers, lockUser, observeUsers, openAccounts, unlockUser, type LocalUser } from './chat/localUsers'
import { errorMessage } from './chat/types'
import { UserPicker } from './components/LocalUsers'

type Boot = { users: LocalUser[]; user?: LocalUser; error?: string; temporary?: boolean }
async function boot(): Promise<Boot> {
  const showPicker = location.hash === '#local-users'
  try {
    if (showPicker) history.replaceState(null, '', location.pathname + location.search)
    const users = await openAccounts()
    const auto = !showPicker && users.length === 1 && users[0].id === defaultId && !users[0].protected
    return { users, user: auto ? await unlockUser(defaultId, '') : undefined }
  } catch (cause) {
    closeAccounts()
    return { users: [], error: errorMessage(cause) }
  }
}

function Unavailable({ error, proceed }: { error: string; proceed: () => void }) {
  const { t, feedback } = useI18n()
  return <main className="user-screen"><section className="user-card">
    <h1>{t('Local users unavailable')}</h1>
    <p role="alert">{feedback(error)}</p>
    <div className="config-actions">
      <button className="primary" onClick={() => location.reload()}>{t('Retry')}</button>
      <button className="config-button" onClick={proceed}>{t('Temporary chat')}</button>
    </div>
  </section></main>
}

let startup: Promise<Boot> | undefined
export default function AccountRoot() {
  const [state, setState] = useState<Boot>()
  function leave(broadcast = false) {
    // Unmount voice, tools and any pending requests before discarding this JS
    // context. The next account never shares a module cache with the last one.
    flushSync(() => setState(undefined))
    lockUser(broadcast)
    try { history.replaceState(null, '', '#local-users') } finally { location.reload() }
  }
  useEffect(() => {
    let live = true
    let stop: (() => void) | undefined
    startup ??= boot()
    void startup.then(initial => {
      if (!live) return
      setState(initial)
      if (!initial.error) stop = observeUsers(() => leave(), () => {
        void listUsers().then(users => setState(old => old && !old.user ? { users } : old)).catch(() => {})
      })
    })
    // A browser can restore an entire page from its back/forward cache.
    // Never let that revive an unlocked account or its on-screen contents.
    const hide = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      document.documentElement.style.visibility = 'hidden'
      lockUser()
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    return () => {
      live = false
      stop?.()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  if (!state) return null
  const enter = (user: LocalUser) => setState({ users: [], user })
  return <LanguageProvider key={state.user?.id ?? 'picker'}>
    {state.error ? <Unavailable error={state.error} proceed={() => setState({ users: [], temporary: true })} />
      : !state.user && !state.temporary ? <UserPicker users={state.users} onEnter={enter} />
      : <App user={state.user} onUserChanged={enter} onSwitch={() => leave(!!state.user?.protected)} />}
  </LanguageProvider>
}
