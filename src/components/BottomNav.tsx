'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, FolderOpen, MessageSquareWarning, Wrench, BookOpen, User, ChevronRight } from 'lucide-react'
import { BrandMark } from './BrandMark'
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

/** Computer: menu a sinistra, con il profilo in fondo. Una sola delle due barre è visibile. */
export function ResidentSideNav({ name, initials, todo }: { name: string; initials: string; /** Numero accanto a Segnalazioni, reso dal server. */ todo?: React.ReactNode }) {
  const pathname = usePathname()
  const inProfile = under(pathname, '/profilo')
  return (
    <div className={`hidden lg:flex z-sticky ${styles.side}`}>
      <div className={styles.brand}><BrandMark onDark iconSize={30} textClassName="text-2xl font-semibold tracking-tight" /></div>
      <nav aria-label="Menu" className={styles.sideNav}>
        {SIDE_ITEMS.map(({ href, icon: Icon, label, sections }) => {
          const active = isActive(pathname, href, sections)
          return (
            <Link key={href} href={href} aria-current={current(pathname, href, active)} className={styles.sideItem}>
              <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              {label}
              {href === '/segnalazioni' && todo}
            </Link>
          )
        })}
      </nav>
      <div className={styles.rule} aria-hidden="true" />
      <Link href="/profilo" aria-current={current(pathname, '/profilo', inProfile)} className={styles.person}>
        <span className={styles.avatar} aria-hidden="true">{initials}</span>
        <span className={styles.who}><span>{name}</span><small>Il mio profilo</small></span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </div>
  )
}

/** Il contenuto usa tutto lo schermo, fino a 1560px più i margini. */
export function ResidentMain({ children }: { children: React.ReactNode }) {
  return <main className="flex-1 w-full max-w-lg mx-auto pb-20 lg:pb-0 lg:max-w-[103.5rem]">{children}</main>
}
