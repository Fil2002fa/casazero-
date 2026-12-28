import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import BottomNav, { ResidentMain, ResidentSideNav } from '@/components/BottomNav'
import { getWhitelabelBrand } from '@/lib/whitelabel'
import { getProfile } from '@/lib/auth'
import { residenceInitials } from '@/lib/home-card'
import { ResidentTurnCount } from '@/components/ResidentTurnCount'
import { getResidentTopBarSubtitle } from '@/lib/resident-unit'
import { ResidentTopBar } from './ResidentTopBar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // In parallelo: la parte auth è comunque condivisa dalla cache() di src/lib/auth.ts
  const [profile, { brandDark, logoUrl }] = await Promise.all([
    getProfile(),
    getWhitelabelBrand(),
  ])
  if (profile && profile.role !== 'client') redirect('/admin')
  // Una lettura di membership per richiesta; la barra decide da sola dove mostrarsi.
  const topBarSubtitle = profile ? await getResidentTopBarSubtitle(profile.id) : ''

  return (
    <div
      className="min-h-svh flex flex-col"
      style={{ '--wl-brand-dark': brandDark, '--wl-logo': logoUrl ? `url(${logoUrl})` : 'none' } as React.CSSProperties}
    >
      {profile && (
        <ResidentSideNav name={profile.full_name?.trim() || 'Il mio account'} initials={residenceInitials(profile.full_name ?? '')}
          todo={<Suspense key="todo" fallback={null}><ResidentTurnCount /></Suspense>} />
      )}
      {/* Telefono: colonna max-w-lg, allineata alla barra in basso. Da 1024px il
          menu sta a sinistra e il contenuto usa la larghezza che resta (ResidentMain).
          Il background resta a piena pagina, è sul body. */}
      <div className="flex-1 flex flex-col lg:pl-62 min-[1700px]:pl-66">
        <ResidentMain>
          {profile && <ResidentTopBar subtitle={topBarSubtitle} />}
          {children}
        </ResidentMain>
      </div>
      <BottomNav />
    </div>
  )
}
