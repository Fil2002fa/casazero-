import { addDaysISO, SOON_WINDOW_DAYS } from '@/lib/maintenance-list'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ShieldCheck, Wrench, Eye } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth'
import { N3AdminActions } from '@/components/N3AdminActions'
import { StatusBadge, PromemoriaBadge, TypeBadge } from '@/components/ui/Badge'
import { AwaitingDeliveryNote } from '@/components/AwaitingDelivery'
import type { MaintenanceStatus, CompletionMode, ItemActivation, ObligationType } from '@/types/database'
import { unitLabelWithPrefix } from '@/lib/formatUnitLabel'
import { formatRegisteredBy } from '@/lib/formatRegisteredBy'
import {
  isOverdueLive, isInCorso, resolveLiveStatus, resolveCompletionMode, resolveObligationType, resolveFrequencyMonths,
  todayISO, type LiveStatusItem,
} from '@/lib/maintenance-status'

export const metadata: Metadata = { title: 'Dettaglio manutenzione' }

type Params = Promise<{ id: string }>

type TplRow = {
  title: string; category: string; description: string | null
  frequency_months: number; scope: string
  completion_mode: CompletionMode | null; obligation_type: ObligationType | null; is_active: boolean
}
type SupplierRow = { name: string; phone: string | null; email: string | null }
type CompletionRow = {
  id: string; completed_at: string
  performed_by_name: string | null; notes: string | null
  attachments: { id: string; file_name: string }[]
}

export default async function AdminItemDetailPage({ params }: { params: Params }) {
  const { id } = await params
  // Il super_admin entra in SOLA LETTURA: il riquadro a fondo pagina è scritto
  // per lui e prima di questo gate era irraggiungibile. Serve perché il link
  // del sollecito punta qui (residences/[id]/manutenzioni/actions.ts:152) e chi
  // lo invia deve poter verificare dove porta, invece di essere espulso sul
  // fallback e finire su /admin/residences dopo tre redirect.
  // La scrittura resta preclusa su tre livelli indipendenti: canAct (sotto)
  // richiede role === 'admin', le action takeChargeN3/completeN3 rifiutano
  // chiunque non sia admin (admin/manutenzioni/actions.ts:19 e :55), e la RLS
  // di completions ammette l'INSERT al solo ruolo admin.
  // Lo scoping per builder resta alla RLS su maintenance_items (002_rls.sql:278-284):
  // nessun controllo applicativo nuovo qui.
  const profile = await requireRole(['admin', 'super_admin'], '/admin/manutenzioni')
  const supabase = await createClient()

  const { data: rawItem } = await supabase
    .from('maintenance_items')
    .select(`
      id, status, next_due_date, unit_id, residence_id, warranty_info,
      completion_mode, obligation_type, frequency_months, activation_status,
      maintenance_templates(title, category, description, frequency_months, scope, completion_mode, obligation_type, is_active),
      suppliers(name, phone, email),
      residences(name),
      units(label)
    `)
    .eq('id', id)
    .single()

  if (!rawItem) notFound()

  const item = rawItem as unknown as {
    id: string; status: string; next_due_date: string | null
    unit_id: string | null; residence_id: string
    warranty_info: string | null
    completion_mode: CompletionMode | null
    obligation_type: ObligationType | null
    frequency_months: number | null
    activation_status: ItemActivation
    maintenance_templates: TplRow | null
    suppliers: SupplierRow | null
    residences: { name: string } | null
    units: { label: string } | null
  }

  const tpl = item.maintenance_templates
  const supplier = item.suppliers
  const today = todayISO()

  // Stato live: il cron non gira in locale, quindi lo stato va calcolato da
  // next_due_date con l'helper condiviso, mai letto dal campo status salvato —
  // altrimenti gli item scaduti da tempo restano "invisibili" all'azione admin,
  // e uno con status 'scaduta' stantio ma data futura mostrerebbe "Scaduta".
  const liveItem: LiveStatusItem = {
    status: item.status,
    next_due_date: item.next_due_date,
    completion_mode: item.completion_mode,
    activation_status: item.activation_status,
    maintenance_templates: tpl
      ? { completion_mode: tpl.completion_mode, is_active: tpl.is_active }
      : null,
  }
  const overdueNow = isOverdueLive(liveItem, today)
  const effectiveStatus: MaintenanceStatus = resolveLiveStatus(liveItem, today)
  const isReminder = resolveCompletionMode(liveItem) === 'promemoria'
  const obligationType = resolveObligationType({
    obligation_type: item.obligation_type,
    maintenance_templates: tpl ? { obligation_type: tpl.obligation_type } : null,
  })
  const frequencyMonths = resolveFrequencyMonths({
    frequency_months: item.frequency_months,
    maintenance_templates: tpl ? { frequency_months: tpl.frequency_months } : null,
  })

  const { data: rawCompletions } = await supabase
    .from('completions')
    .select('id, completed_at, performed_by_name, notes, attachments(id, file_name)')
    .eq('item_id', id)
    .order('completed_at', { ascending: false })
    .limit(20)

  const completions = (rawCompletions ?? []) as unknown as CompletionRow[]

  const canAct =
    profile.role === 'admin' &&
    resolveCompletionMode(liveItem) === 'amministratore' &&
    (overdueNow || isInCorso(liveItem) ||
      // Presa in carico anticipata: stessa finestra dell'email di preavviso.
      (liveItem.next_due_date !== null && liveItem.next_due_date <= addDaysISO(today, SOON_WINDOW_DAYS)))

  const formattedDue = item.next_due_date
    ? new Date(item.next_due_date).toLocaleDateString('it-IT', {
        day: 'numeric', month: 'long', year: 'numeric',
      })
    : null

  return (
    <>
      <PageHeader
        back={{ href: '/admin/manutenzioni', label: 'Attività' }}
        title={tpl?.title ?? '—'}
        description={tpl?.category}
        actions={
          <div className="flex flex-col items-start gap-1 sm:items-end">
            {isReminder
              ? <PromemoriaBadge frequencyMonths={frequencyMonths} />
              : <StatusBadge status={effectiveStatus} />}
            {obligationType && <TypeBadge obligationType={obligationType} />}
          </div>
        }
        className="mb-6"
      />

      <div className="space-y-4">
        {/* Scadenza — mai per le voci promemoria: non confrontano mai date
            (invariante di prodotto). Senza data il piano non è partito: al
            posto del blocco scadenza va la nota di attesa consegna. */}
        {!isReminder && (formattedDue ? (
          <div className={`rounded-xl p-3 ${
            effectiveStatus === 'scaduta'
              ? 'bg-status-overdue/8 text-status-overdue'
              : effectiveStatus === 'in_corso'
              ? 'bg-status-inprogress/8 text-status-inprogress'
              : 'bg-neutral-600/7 text-neutral-600'
          }`}>
            <span className="text-sm">
              {effectiveStatus === 'scaduta'
                ? 'Scaduta il '
                : effectiveStatus === 'in_corso'
                ? (liveItem.next_due_date! < today ? 'Presa in carico · scaduta il ' : 'Presa in carico · scadenza: ')
                : 'Prossima scadenza: '}
              <strong>{formattedDue}</strong>
            </span>
          </div>
        ) : (
          <AwaitingDeliveryNote shell="dashboard" />
        ))}

        {/* Residenza / ambito */}
        <div className="bg-surface rounded-xl border border-border p-6">
          <p className="text-[13px] font-medium text-neutral-500 mb-1">Residenza</p>
          {/* Dalla lista Attività trasversale si arriva qui: il link riporta
              dentro la residenza, che è il contesto della voce. */}
          <Link
            href={`/admin/residences/${item.residence_id}`}
            className="text-sm text-brand-dark font-medium hover:underline rounded break-words focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20 focus-visible:ring-offset-2"
          >
            {item.residences?.name ?? '—'}
          </Link>
          <p className="text-[13px] font-medium text-neutral-500 mt-3 mb-1">Ambito</p>
          <p className="text-sm text-neutral-900">
            {item.units?.label ? unitLabelWithPrefix(item.units.label) : 'Condominiale'}
          </p>
        </div>

        {/* Descrizione */}
        {tpl?.description && (
          <div className="bg-surface rounded-xl border border-border p-4">
            <p className="text-xs font-medium text-text-secondary mb-1">Descrizione</p>
            <p className="text-sm text-text-primary leading-relaxed">{tpl.description}</p>
          </div>
        )}

        {/* Garanzia */}
        {item.warranty_info && (
          <div className="bg-brand-light rounded-xl p-4 flex gap-3">
            <ShieldCheck className="w-5 h-5 text-brand-medium flex-shrink-0 mt-0.5" strokeWidth={1.6} />
            <div>
              <p className="text-xs font-medium text-brand-dark mb-1">Garanzia collegata</p>
              <p className="text-sm text-brand-dark leading-relaxed">{item.warranty_info}</p>
            </div>
          </div>
        )}

        {/* Fornitore — dato interno del costruttore, mai all'amministratore */}
        {supplier && profile.role === 'super_admin' && (
          <div className="bg-surface rounded-xl border border-border p-6 flex gap-3">
            <Wrench className="w-5 h-5 text-text-secondary flex-shrink-0 mt-0.5" strokeWidth={1.6} />
            <div className="flex-1">
              <p className="text-[13px] font-medium text-neutral-500 mb-1">Installato da</p>
              <p className="text-sm font-medium text-neutral-900">{supplier.name}</p>
              {supplier.phone && (
                <a href={`tel:${supplier.phone}`} className="text-sm text-brand-medium mt-1 block">
                  {supplier.phone}
                </a>
              )}
            </div>
          </div>
        )}

        {/* Azioni N3 — admin assegnato */}
        {canAct && (
          <div className="bg-surface rounded-xl border border-border p-4 space-y-3">
            <p className="text-sm font-medium text-text-primary">Gestione amministratore</p>
            <N3AdminActions itemId={item.id} residenceId={item.residence_id} status={effectiveStatus} canRead={Boolean(process.env.ANTHROPIC_API_KEY?.trim())} />
          </div>
        )}

        {/* Sola lettura — super_admin */}
        {profile.role === 'super_admin' && (
          <div className="bg-background rounded-xl p-3 border border-border flex items-start gap-2">
            <Eye className="w-4 h-4 text-text-secondary flex-shrink-0 mt-0.5" strokeWidth={1.6} />
            <p className="text-xs text-text-secondary">
              Visualizzazione in sola lettura. Le azioni sono riservate all&apos;amministratore di condominio assegnato alla residenza.
            </p>
          </div>
        )}

        {/* Storico interventi */}
        {completions.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-sm font-medium text-text-primary">Storico interventi</h2>
            <div className="space-y-2">
              {completions.map(c => (
                <div key={c.id} className="bg-surface rounded-xl border border-border p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-text-primary">
                      {new Date(c.completed_at).toLocaleDateString('it-IT', {
                        day: 'numeric', month: 'long', year: 'numeric',
                      })}
                    </span>
                    {c.attachments?.length > 0 && (
                      <span className="text-xs text-text-secondary">
                        {c.attachments.length} allegat{c.attachments.length === 1 ? 'o' : 'i'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text-secondary">
                    Eseguito da: {formatRegisteredBy(c.performed_by_name, resolveCompletionMode(liveItem), null)}
                  </p>
                  {c.notes && (
                    <p className="text-sm text-text-secondary mt-1 leading-relaxed">{c.notes}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
