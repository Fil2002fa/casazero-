import type { Metadata } from 'next'
import { MaintenanceDetail } from '../../MaintenanceDetail'

export const metadata: Metadata = { title: 'Dettaglio manutenzione' }

export default async function ItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <MaintenanceDetail id={(await params).id} />
}
