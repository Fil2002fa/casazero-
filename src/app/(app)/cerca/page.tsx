import type { Metadata } from 'next'
import { requireProfile } from '@/lib/auth'
import home from '../home.module.css'
import styles from './cerca.module.css'
import { SearchHouse } from './SearchHouse'

export const metadata: Metadata = { title: 'Cerca nella tua casa' }

export default async function CercaPage() {
  await requireProfile()
  return (
    <div className={`${home.home} pb-safe`}>
      <h1 className={home.pageTitle}>Cerca nella tua casa</h1>
      <p className={home.lead}>Scrivi una domanda o una parola. Ti porto alla pagina giusta di manuali, garanzie e piano di manutenzione.</p>
      {/* Il pulsante della risposta AI esiste solo se il servizio è configurato. */}
      <div className={styles.column}><SearchHouse answersEnabled={Boolean(process.env.ANTHROPIC_API_KEY?.trim())} /></div>
    </div>
  )
}
