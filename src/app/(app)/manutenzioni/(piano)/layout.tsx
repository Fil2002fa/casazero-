import { redirect } from 'next/navigation'
import { requireProfile } from '@/lib/auth'
import { MaintenanceHeader } from '../MaintenanceHeader'
import { PlanShell } from '../PlanShell'
import styles from '../maintenance-v5.module.css'
import { firstInPlan, planHorizon, listBucket } from '../plan'
import { loadResidentPlan } from '../plan.server'

export default async function PlanLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile()
  if (profile.role === 'super_admin') redirect('/admin/residences')
  if (profile.role === 'admin') redirect('/admin/manutenzioni')

  const plan = await loadResidentPlan(profile.id)
  if (plan.state !== 'ok') {
    const failed = plan.state === 'error'
    return (
      <div className={styles.listPage}>
        <MaintenanceHeader residenceName={failed ? 'Residenza non disponibile' : 'Nessuna unità associata'} unitLabel="" />
        <div className={styles.view}>
          <h1 className={styles.pageTitle}>Manutenzioni</h1>
          <p role={failed ? 'alert' : undefined} className={styles.lead}>
            {failed ? 'Non è stato possibile caricare il piano. Riprova ricaricando la pagina.' : 'Non sei ancora associato a nessuna unità. Contatta il costruttore.'}
          </p>
        </div>
      </div>
    )
  }

  // Solo l'appartamento, come nella Home: le parti comuni non toccano a chi abita.
  const horizon = planHorizon(plan.today)
  const own = plan.items.filter(i => i.unitId !== null).map(i => listBucket(i, plan.today, horizon))
  const todo = own.filter(b => b === 'overdue').length
  const later = own.filter(b => b === 'soon' || b === 'future').length
  return (
    <PlanShell items={plan.items} today={plan.today} residenceName={plan.residenceName} unitLabel={plan.unitLabel}
      firstId={firstInPlan(plan.items, plan.today)?.id ?? null} summary={`${todo === 0 ? 'Niente da fare adesso' : `${todo} da fare`}, ${later} in arrivo`}>
      {children}
    </PlanShell>
  )
}
