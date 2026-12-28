'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, FolderOpen, MessageSquareWarning, Wrench, BookOpen, User } from 'lucide-react'
import styles from './BottomNav.module.css'

/** `sections`: pagine che si aprono da quella voce, che resta accesa anche lì. */
const NAV_ITEMS = [
  { href: '/', icon: Home, label: 'Home', sections: ['/segnalazioni'] },
  { href: '/documenti', icon: FolderOpen, label: 'Documenti', sections: ['/cerca'] },
  { href: '/manutenzioni', icon: Wrench, label: 'Manutenzioni', sections: [] },
  { href: '/fascicolo', icon: BookOpen, label: 'Fascicolo', sections: [] },
  { href: '/profilo', icon: User, label: 'Profilo', sections: [] },
] as const

/** Da computer c'è posto anche per le segnalazioni, che così hanno una voce loro. */
const SIDE_ITEMS = [
  { href: '/', icon: Home, label: 'Home', sections: [] },
  { href: '/manutenzioni', icon: Wrench, label: 'Manutenzioni', sections: [] },
  { href: '/documenti', icon: FolderOpen, label: 'Documenti', sections: ['/cerca'] },
  { href: '/fascicolo', icon: BookOpen, label: 'Fascicolo', sections: [] },
  { href: '/segnalazioni', icon: MessageSquareWarning, label: 'Segnalazioni', sections: [] },
  { href: '/profilo', icon: User, label: 'Profilo', sections: [] },
] as const

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`)
const isActive = (pathname: string, href: string, sections: readonly string[]) =>
  (href === '/' ? pathname === '/' : under(pathname, href)) || sections.some(s => under(pathname, s))
const current = (pathname: string, href: string, active: boolean) => (active ? (pathname === href ? 'page' as const : 'true' as const) : undefined)

/** Telefono e finestre strette. */
export default function BottomNav() {
  const pathname = usePathname()
  return (
    <nav className={`lg:hidden fixed bottom-0 inset-x-0 border-t pb-safe z-sticky ${styles.nav}`} aria-label="Navigazione principale">
      <div className={styles.row}>
        {NAV_ITEMS.map(({ href, icon: Icon, label, sections }) => {
          const active = isActive(pathname, href, sections)
          return (
            <Link key={href} href={href} aria-current={current(pathname, href, active)} className={styles.item}>
              <span className={styles.icon}><Icon size={20} strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" /></span>
              {label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

/** Computer: menu a sinistra. Una sola delle due barre è visibile. */
export function ResidentSideNav({ subtitle }: { subtitle: string }) {
  const pathname = usePathname()
  return (
    <div className={`hidden lg:flex z-sticky ${styles.side}`}>
      <div className={styles.brand}>
        <span className={styles.brandMark} aria-hidden="true">CZ</span>
        <div className={styles.brandText}>
          <p className={styles.brandName}>CasaZero</p>
          {subtitle && <p className={styles.brandSub}>{subtitle}</p>}
        </div>
      </div>
      <nav aria-label="Menu" className={styles.sideNav}>
        {SIDE_ITEMS.map(({ href, icon: Icon, label, sections }) => {
          const active = isActive(pathname, href, sections)
          return (
            <Link key={href} href={href} aria-current={current(pathname, href, active)} className={styles.sideItem}>
              <Icon size={19} strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" />
              {label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}

/** Le pagine a due colonne usano la larghezza; quelle da leggere restano strette. */
const WIDE = ['/segnalazioni']
export function ResidentMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const wide = pathname === '/' || WIDE.some(w => under(pathname, w))
  return <main className={`flex-1 w-full max-w-lg mx-auto pb-20 lg:pb-6 ${wide ? 'lg:max-w-[67rem]' : 'lg:max-w-[47rem]'}`}>{children}</main>
}
