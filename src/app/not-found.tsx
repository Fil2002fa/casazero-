import Link from 'next/link'

/** Una sola pagina per residente, impresa e amministratore: "/" porta ognuno a casa sua. */
export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-6 py-16">
      <h1 className="font-serif font-semibold text-3xl text-text-primary">Pagina non trovata</h1>
      <p className="text-sm text-text-secondary mt-2 max-w-sm">
        Il link non è giusto, oppure questa pagina non è tra quelle che puoi vedere.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex items-center justify-center min-h-11 px-5 rounded-lg bg-brand-dark text-white text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-dark/20 focus-visible:ring-offset-2"
      >
        Torna all’inizio
      </Link>
    </div>
  )
}
