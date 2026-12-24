import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { requireProfile } from '@/lib/auth'
import home from '../../home.module.css'
import styles from '../segnalazioni.module.css'
import { NewTicketForm } from './NewTicketForm'

export const metadata: Metadata = { title: 'Segnala un problema' }

export default async function NuovaSegnalazionePage() {
  await requireProfile()
  return (
    <div className={`${home.home} pb-safe`}>
      <Link href="/segnalazioni" className={styles.back}><ChevronLeft size={17} aria-hidden="true" /> Segnalazioni</Link>
      <h1 className={home.pageTitle}>Cosa succede?</h1>
      <NewTicketForm />
    </div>
  )
}
