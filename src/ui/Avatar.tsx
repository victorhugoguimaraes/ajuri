import { useState } from 'react'

export function Avatar({ name, avatar, className = '' }: { name: string; avatar?: string; className?: string }) {
  const [failedAvatar, setFailedAvatar] = useState<string>()
  const classes = className ? `account-avatar ${className}` : 'account-avatar'

  if (avatar && avatar !== failedAvatar) {
    return <img src={avatar} className={classes} alt="" width="40" height="40" onError={() => setFailedAvatar(avatar)} />
  }

  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]?.toUpperCase()).join('')
  return <span className={classes} aria-hidden="true">{initials}</span>
}
