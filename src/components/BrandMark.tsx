import { cn } from '@/lib/cn'

// Foglia CasaZero — unica sorgente del path, per fondo chiaro: verde brand pieno
// con venatura bianca. Serve il marchio dei due menu e la testata del telefono: l'identità costruttore
// (BuilderIdentity) non ha fallback iconico, quando il logo manca resta il solo nome.
export function LeafIcon({ size = 20, className, onDark }: { size?: number; className?: string; onDark?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ color: onDark ? 'var(--color-brand-accent)' : 'var(--wl-brand-dark, #04342C)' }}
    >
      <path
        d="M20 4C10.5 4 4 9.5 4 18.5c0 .55.4 1 .95 1C13.5 19.5 20 13.5 20 4z"
        fill="currentColor"
      />
      <path
        d="M7 17C10.5 11.5 13.5 9 17.5 7.5"
        stroke={onDark ? '#04342C' : '#FFFFFF'}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

// Rende solo <span>, mai un heading: se una pagina lo usa come titolo
// principale, avvolgerlo con un <h1> proprio (anche sr-only).
interface BrandMarkProps {
  iconSize?: number
  textClassName?: string
  className?: string
  /** Sul menu verde scuro: foglia menta e nome bianco. */
  onDark?: boolean
}

export function BrandMark({
  iconSize = 20,
  textClassName = 'text-sm font-semibold',
  className,
  onDark = false,
}: BrandMarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LeafIcon size={iconSize} onDark={onDark} />
      <span className={textClassName} style={{ color: onDark ? '#FFFFFF' : 'var(--wl-brand-dark, #04342C)' }}>
        CasaZero
      </span>
    </span>
  )
}
