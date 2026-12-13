import { useEffect, useRef, useState, type FormEvent } from 'react'
import { defaultId } from '../chat/accountDB'
import { copyUserSettings, createUser, deleteUser, maxBio, maxHint, readBio, unlockUser, updateUser, type LocalUser } from '../chat/localUsers'
import { errorMessage } from '../chat/types'
import { useI18n } from '../i18n/useI18n'
import SettingsTransfer from './SettingsTransfer'
import Icon from './Icon'
import UserAvatar from './UserAvatar'
import { avatarThumbnail } from '../chat/avatar'

type UserAction = (user: LocalUser) => void
type EditorProps = { user?: LocalUser; onSave: UserAction; onClose: () => void }

function UserEditor({ user, onSave, onClose, copy }: EditorProps & {
  copy?: { source: LocalUser; complete: (name: string) => void }
}) {
  const { t, feedback } = useI18n()
  const [name, setName] = useState(user?.name ?? '')
  const filePicker = useRef<HTMLInputElement>(null)
  const [avatar, setAvatar] = useState(user?.avatar ?? '')
  const [bio, setBio] = useState(() => user ? readBio() : '')
  const [hint, setHint] = useState(user?.passwordHint ?? '')
  const [newHint, setNewHint] = useState('')
  const [processing, setProcessing] = useState(false)
  const [mode, setMode] = useState<'keep' | 'set' | 'remove'>(copy?.source.protected ? 'set' : 'keep')
  const [password, setPassword] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const protectedAfterSave = mode === 'set' || (mode === 'keep' && user?.protected)
  async function chooseAvatar(file?: File) {
    if (!file) return
    setProcessing(true)
    setError('')
    try { setAvatar(await avatarThumbnail(file)) }
    catch (cause) { setError(feedback(errorMessage(cause))) }
    finally { setProcessing(false) }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending || processing) return
    if (mode === 'set' && next !== confirm) return setError(t('Passwords do not match.'))
    if (mode === 'set' && !next.trim()) return setError(t('Enter a password.'))
    setPending(true)
    try {
      const replacement = mode === 'set' ? next : mode === 'remove' ? '' : undefined
      const profile = { avatar, bio, passwordHint: mode === 'set' ? newHint : hint }
      if (copy) {
        copy.complete(await copyUserSettings(name, replacement ?? '', profile))
        return
      }
      const saved = user ? await updateUser(name, password, replacement, profile) : await createUser(name, replacement ?? '', profile)
      onSave(saved)
    } catch (cause) {
      setError(feedback(errorMessage(cause)))
      setPending(false)
    }
  }
  return <form onSubmit={submit}>
    <fieldset className="config-fields" disabled={pending}>
      {copy && <p>{t('Copy saved settings and API keys from {name}. The new user starts with empty chats and projects and a separate profile.', { name: copy.source.name || t('Default user') })}</p>}
      <div className="avatar-editor">
        <UserAvatar src={avatar} size={62} />
        <div className="config-actions">
          <input ref={filePicker} hidden type="file" aria-label={t('Avatar')} accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={event => { void chooseAvatar(event.target.files?.[0]); event.target.value = '' }} />
          <button className="config-button" type="button" disabled={processing} onClick={() => filePicker.current?.click()}>
            {processing ? t('Processing…') : avatar ? t('Change avatar') : t('Choose avatar')}
          </button>
          {avatar && <button className="config-button" type="button" disabled={processing} onClick={() => setAvatar('')}>{t('Remove avatar')}</button>}
        </div>
      </div>
      <p className="profile-note">{t('Your avatar and name are visible before unlocking.')}</p>
      <label>{t('User name')}<input autoComplete="username" maxLength={48} required={user?.id !== defaultId}
        placeholder={user?.id === defaultId ? t('Default user') : undefined}
        value={name} onChange={event => setName(event.target.value)} /></label>
      <label><span className="bio-heading">{t('About me')}<small>{bio.length} / {maxBio}</small></span>
        <textarea rows={3} maxLength={maxBio} value={bio} placeholder={t('A short introduction, visible only in this profile.')}
          onChange={event => setBio(event.target.value)} />
      </label>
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
      {protectedAfterSave && <label>{t('Password hint (optional)')}
        <input type="text" autoComplete="off" maxLength={maxHint} value={mode === 'set' ? newHint : hint}
          onChange={event => (mode === 'set' ? setNewHint : setHint)(event.target.value)} />
        <small className="profile-note">{t('Anyone can read this hint before unlocking. Leave out passwords and private details.')}</small>
      </label>}
      <p>{protectedAfterSave
        ? t('Your chats, files and settings are encrypted on this device. A forgotten password cannot be recovered. Chat exports are not encrypted.')
        : t('Anyone using this browser or app can open this user’s chats and settings, including API keys.')}</p>
      {error && <p role="alert">{error}</p>}
      <div className="config-actions">
        <button type="button" className="config-button" onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" type="submit" disabled={processing}>{pending ? t('Saving…') : !user ? t('Create user')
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

export function UserDialog({ user, onSave, onClose, onSwitch, onDeleted, onImported, initial }: EditorProps & {
  user: LocalUser; onSwitch: () => void; onDeleted?: () => void; onImported: () => void; initial: 'profile' | 'transfer'
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState<'profile' | 'edit' | 'delete' | 'transfer' | 'copy' | 'created'>(initial)
  const [created, setCreated] = useState('')
  const titles = { profile: 'Local user', edit: 'Edit profile and password', delete: 'Delete local user',
    transfer: 'Copy or transfer settings', copy: 'Create user with these settings', created: 'User created' } as const
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="leave-dialog user-card" aria-labelledby="user-title" onClose={onClose}
    onCancel={event => { if (ref.current?.querySelector('fieldset:disabled')) event.preventDefault() }}>
    <h2 id="user-title">{t(titles[page])}</h2>
    {page === 'transfer' ? <SettingsTransfer user={user} onClose={onClose} onCopyUser={() => setPage('copy')} onImported={onImported} />
      : page === 'copy' ? <UserEditor onSave={onSave} onClose={() => setPage('transfer')}
        copy={{ source: user, complete: name => { setCreated(name); setPage('created') } }} />
      : page === 'created' ? <div className="config-fields">
        <p role="status">{t('Created {name} with independent settings. You are still signed in as {current}.', { name: created, current: user.name || t('Default user') })}</p>
        <button className="primary" onClick={onSwitch}>{t('Switch or create user')}</button>
        <button className="config-button" onClick={onClose}>{t('Stay here')}</button>
      </div>
      : page === 'delete' && onDeleted ? <DeleteUser user={user} onCancel={() => setPage('profile')} onDeleted={onDeleted} />
      : page === 'edit' ? <UserEditor user={user} onSave={onSave} onClose={() => setPage('profile')} /> : <>
      <div className="user-identity"><UserAvatar src={user.avatar} size={44} /><strong>{user.name || t('Default user')}</strong>
        <small>{user.protected ? t('Password protected') : t('No password')}</small></div>
      {readBio() && <p className="profile-bio">{readBio()}</p>}
      <p>{t('Each local user has separate chats, projects, API keys and settings on this device.')}</p>
      {!user.protected && <p>{t('Anyone using this browser or app can open this user’s chats and settings, including API keys.')}</p>}
      <div className="config-fields">
        <button className="primary" onClick={() => setPage('edit')}>{t('Edit profile and password')}</button>
        <button className="config-button" onClick={() => setPage('transfer')}>{t('Copy or transfer settings')}</button>
        <button className="config-button" onClick={onSwitch}>{t('Switch or create user')}</button>
        {user.id !== defaultId && onDeleted && <button className="config-button user-delete" onClick={() => setPage('delete')}>{t('Delete local user')}</button>}
        <button className="config-button" onClick={onClose}>{t('Close')}</button>
      </div>
    </>}
  </dialog>
}

export function UserPicker({ users, onEnter }: { users: LocalUser[]; onEnter: UserAction }) {
  const { t, feedback } = useI18n()
  const [creating, setCreating] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const selected = users.find(user => user.id === selectedId)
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
    {selected && <UserAvatar src={selected.avatar} size={56} />}
    <h1 id="picker-title">{creating ? t('Create user') : selected ? selected.name || t('Default user') : t('Choose a local user')}</h1>
    {creating ? <UserEditor onSave={onEnter} onClose={() => setCreating(false)} />
      : selected ? <form className="config-fields" onSubmit={event => { event.preventDefault(); void enter(selected) }}>
        <label>{t('Password')}<input autoFocus required type="password" autoComplete="current-password"
          value={password} onChange={event => setPassword(event.target.value)} /></label>
        {selected.passwordHint && <details className="password-hint" key={selected.id}>
          <summary>{t('Password hint')}</summary>
          <p>{selected.passwordHint}</p>
        </details>}
        <div className="config-actions">
          <button type="button" className="config-button" disabled={pending}
            onClick={() => { setSelectedId(undefined); setPassword(''); setError('') }}>{t('Cancel')}</button>
          <button type="submit" disabled={pending} className="primary">{t('Unlock')}</button>
        </div>
      </form> : <>
        <p>{t('Each local user has separate chats, projects, API keys and settings on this device.')}</p>
        <div className="user-list">{users.map(user => <button key={user.id} className="user-identity" disabled={pending}
          onClick={() => { setError(''); if (user.protected) setSelectedId(user.id); else void enter(user) }}>
          <UserAvatar src={user.avatar} size={38} /><strong>{user.name || t('Default user')}</strong>
          <small>{user.protected && <Icon name="lock" size={13} />}{user.protected ? t('Password protected') : t('No password')}</small>
        </button>)}</div>
        <button className="primary" disabled={pending} onClick={() => { setCreating(true); setError('') }}><Icon name="new" />{t('Create user')}</button>
      </>}
    {error && <p role="alert">{error}</p>}
  </section></main>
}
