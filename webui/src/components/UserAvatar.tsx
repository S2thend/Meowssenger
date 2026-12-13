import Icon from './Icon'

export default function UserAvatar({ src, size = 32 }: { src?: string; size?: number }) {
  return <span className="user-avatar" aria-hidden="true" style={{ width: size, height: size }}>
    {src ? <img alt="" src={src} /> : <Icon name="user" size={Math.round(size * 0.62)} />}
  </span>
}
