'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, FolderOpen, Wrench, BookOpen, User } from 'lucide-react'
import styles from './BottomNav.module.css'

/** `sections`: pagine che si aprono da quella voce, che resta accesa anche lì. */
const NAV_ITEMS = [
  { href: '/', icon: Home, label: 'Home', sections: ['/segnalazioni', '/cerca', '/casa'] },
  { href: '/documenti', icon: FolderOpen, label: 'Documenti', sections: [] },
  { href: '/manutenzioni', icon: Wrench, label: 'Manutenzioni', sections: [] },
  { href: '/fascicolo', icon: BookOpen, label: 'Fascicolo', sections: [] },
  { href: '/profilo', icon: User, label: 'Profilo', sections: [] },
] as const

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`)

export default function BottomNav() {
  const pathname = usePathname()
  return (
    <nav className={`fixed bottom-0 inset-x-0 border-t pb-safe z-sticky ${styles.nav}`} aria-label="Navigazione principale">
      <div className={styles.row}>
        {NAV_ITEMS.map(({ href, icon: Icon, label, sections }) => {
          const active = (href === '/' ? pathname === '/' : under(pathname, href)) || sections.some(s => under(pathname, s))
          return (
            <Link key={href} href={href} aria-current={active ? (pathname === href ? 'page' : 'true') : undefined} className={styles.item}>
              <span className={styles.icon}><Icon size={20} strokeWidth={active ? 2.1 : 1.8} aria-hidden="true" /></span>
              {label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
