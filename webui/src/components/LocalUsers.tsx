import { useEffect, useRef, useState, type FormEvent } from 'react'
import { defaultId } from '../chat/accountDB'
import { createUser, deleteUser, unlockUser, updateUser, type LocalUser } from '../chat/localUsers'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

type UserAction = (user: LocalUser) => void
type EditorProps = { user?: LocalUser; onSave: UserAction; onClose: () => void }

function UserEditor({ user, onSave, onClose }: EditorProps) {
  const { t, feedback } = useI18n()
  const [name, setName] = useState(user?.name ?? '')
  const [mode, setMode] = useState<'keep' | 'set' | 'remove'>('keep')
  const [password, setPassword] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    if (mode === 'set' && next !== confirm) return setError(t('Passwords do not match.'))
    if (mode === 'set' && !next.trim()) return setError(t('Enter a password.'))
    setPending(true)
    try {
      const replacement = mode === 'set' ? next : mode === 'remove' ? '' : undefined
      const saved = user ? await updateUser(name, password, replacement) : await createUser(name, replacement ?? '')
      onSave(saved)
    } catch (cause) {
      setError(feedback(errorMessage(cause)))
      setPending(false)
    }
  }
  return <form onSubmit={submit}>
    <fieldset className="config-fields" disabled={pending}>
      <label>{t('User name')}<input autoComplete="username" maxLength={48} required={user?.id !== defaultId}
        placeholder={user?.id === defaultId ? t('Default user') : undefined}
        value={name} onChange={event => setName(event.target.value)} /></label>
      {user?.protected && <label>{t('Current password')}<input autoComplete="current-password" type="password" required
        value={password} onChange={event => setPassword(event.target.value)} /></label>}
      <label>{t('Password protection')}
        <select value={mode} onChange={event => { setMode(event.target.value as typeof mode); setError('') }}>
          <option value="keep">{user?.protected ? t('Keep current password') : t('No password')}</option>
          <option value="set">{user?.protected ? t('Change password') : t('Set password')}</option>
          {user?.protected && <option value="remove">{t('Remove password')}</option>}
        </select>
      </label>
      {mode === 'set' && <>
        <label>{t('New password')}<input autoComplete="new-password" type="password" required
          value={next} onChange={event => setNext(event.target.value)} /></label>
        <label>{t('Confirm password')}<input autoComplete="new-password" type="password" required
          value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
      </>}
      <p>{mode === 'set' || (mode === 'keep' && user?.protected)
        ? t('Your chats, files and settings are encrypted on this device. A forgotten password cannot be recovered. Exports are not encrypted.')
        : t('Anyone using this browser or app can open this user’s chats and settings, including API keys.')}</p>
      {error && <p role="alert">{error}</p>}
      <div className="config-actions">
        <button type="button" className="config-button" onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" type="submit">{pending ? t('Saving…') : !user ? t('Create user')
          : mode === 'remove' ? t('Remove password') : t('Save')}</button>
      </div>
    </fieldset>
  </form>
}

function DeleteUser({ user, onCancel, onDeleted }: { user: LocalUser; onCancel: () => void; onDeleted: () => void }) {
  const { t, feedback } = useI18n()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  return <form onSubmit={async event => {
    event.preventDefault()
    setPending(true)
    try { await deleteUser(name, password); onDeleted() }
    catch (cause) { setError(feedback(errorMessage(cause))); setPending(false) }
  }}>
    <fieldset className="config-fields" disabled={pending}>
      <p>{t('This permanently deletes this local user, including all chats, projects, files and settings. Export any chats you want to keep first.')}</p>
      <label>{t('Type {name} to confirm', { name: user.name })}
        <input required autoComplete="off" value={name} onChange={event => setName(event.target.value)} /></label>
      {user.protected && <label>{t('Current password')}<input required autoComplete="current-password" type="password"
        value={password} onChange={event => setPassword(event.target.value)} /></label>}
      {error && <p role="alert">{error}</p>}
      <div className="leave-actions">
        <button type="button" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" disabled={name !== user.name} className="delete-confirm">{t('Delete local user')}</button>
      </div>
    </fieldset>
  </form>
}

export function UserDialog({ user, onSave, onClose, onSwitch, onDeleted }: EditorProps & {
  user: LocalUser; onSwitch: () => void; onDeleted?: () => void
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="leave-dialog user-card" aria-labelledby="user-title" onClose={onClose}
    onCancel={event => { if (ref.current?.querySelector('fieldset:disabled')) event.preventDefault() }}>
    <h2 id="user-title">{deleting ? t('Delete local user') : t('Local user')}</h2>
    {deleting && onDeleted ? <DeleteUser user={user} onCancel={() => setDeleting(false)} onDeleted={onDeleted} />
      : editing ? <UserEditor user={user} onSave={onSave} onClose={() => setEditing(false)} /> : <>
      <div className="user-identity"><Icon name="user" /><strong>{user.name || t('Default user')}</strong>
        <small>{user.protected ? t('Password protected') : t('No password')}</small></div>
      <p>{t('Each local user has separate chats, projects, API keys and settings on this device.')}</p>
      {!user.protected && <p>{t('Anyone using this browser or app can open this user’s chats and settings, including API keys.')}</p>}
      <div className="config-fields">
        <button className="primary" onClick={() => setEditing(true)}>{t('Edit name and password')}</button>
        <button className="config-button" onClick={onSwitch}>{t('Switch or create user')}</button>
        {user.id !== defaultId && onDeleted && <button className="config-button user-delete" onClick={() => setDeleting(true)}>{t('Delete local user')}</button>}
        <button className="config-button" onClick={onClose}>{t('Close')}</button>
      </div>
    </>}
  </dialog>
}

export function UserPicker({ users, onEnter }: { users: LocalUser[]; onEnter: UserAction }) {
  const { t, feedback } = useI18n()
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<LocalUser>()
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function enter(user: LocalUser) {
    if (pending) return
    setPending(true)
    try { onEnter(await unlockUser(user.id, password)) }
    catch (cause) {
      setPassword('')
      setError(feedback(errorMessage(cause)))
      setPending(false)
    }
  }
  return <main className="user-screen"><section className="user-card" aria-labelledby="picker-title">
    <div className="user-brand"><span className="brand-mark"><Icon name="cat" size={23} /></span>{t('Meowssenger')}</div>
    <h1 id="picker-title">{creating ? t('Create user') : selected ? selected.name || t('Default user') : t('Choose a local user')}</h1>
    {creating ? <UserEditor onSave={onEnter} onClose={() => setCreating(false)} />
      : selected ? <form className="config-fields" onSubmit={event => { event.preventDefault(); void enter(selected) }}>
        <label>{t('Password')}<input autoFocus required type="password" autoComplete="current-password"
          value={password} onChange={event => setPassword(event.target.value)} /></label>
        <div className="config-actions">
          <button type="button" className="config-button" disabled={pending}
            onClick={() => { setSelected(undefined); setPassword(''); setError('') }}>{t('Cancel')}</button>
          <button type="submit" disabled={pending} className="primary">{t('Unlock')}</button>
        </div>
      </form> : <>
        <p>{t('Each local user has separate chats, projects, API keys and settings on this device.')}</p>
        <div className="user-list">{users.map(user => <button key={user.id} className="user-identity" disabled={pending}
          onClick={() => { setError(''); if (user.protected) setSelected(user); else void enter(user) }}>
          <Icon name={user.protected ? 'lock' : 'user'} /><strong>{user.name || t('Default user')}</strong>
          <small>{user.protected ? t('Password protected') : t('No password')}</small>
        </button>)}</div>
        <button className="primary" disabled={pending} onClick={() => { setCreating(true); setError('') }}><Icon name="new" />{t('Create user')}</button>
      </>}
    {error && <p role="alert">{error}</p>}
  </section></main>
}
