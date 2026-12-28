import { roleLabel } from '@/lib/roleLabel'
import type { UserRole } from '@/types/database'

// "Chi sono": nome, ruolo ed email dell'account in uso. Solo presentazione,
// nessun elemento interattivo: chi lo monta accanto a un logout lo mette come
// fratello, mai dentro (niente button annidati).
// L'email arriva dall'utente di sessione (auth.users), mai da profiles.
export function AccountIdentity({
  fullName,
  email,
  role,
  className = '',
  onDark = false,
}: {
  fullName: string | null
  email: string | null
  role: UserRole | string | null
  className?: string
  /** Sul menu verde scuro. */
  onDark?: boolean
}) {
  const name = fullName?.trim() || null
  const label = roleLabel(role)

  return (
    <div className={`min-w-0 ${className}`}>
      <p className={`text-sm font-medium truncate ${onDark ? 'text-white' : 'text-text-primary'}`}>
        {name ?? email ?? 'Account senza nome'}
      </p>
      <p className={`text-xs truncate ${onDark ? 'text-[#bfd6cc]' : 'text-text-secondary'}`}>
        {name && email ? `${label} · ${email}` : label}
      </p>
    </div>
  )
}
