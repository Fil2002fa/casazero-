import type { Metadata, Viewport } from 'next'
import { Inter, Source_Serif_4 } from 'next/font/google'
import './globals.css'
import PwaInit from '@/components/PwaInit'
import RenderNudge from '@/components/RenderNudge'
import { ToastProvider } from '@/components/ui/Toast'

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-inter',
  display: 'swap',
})

const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['600'],
  variable: '--font-source-serif',
  display: 'swap',
})

export const metadata: Metadata = {
  title: {
    default: 'CasaZero',
    template: '%s · CasaZero',
  },
  description: 'Il libretto di manutenzione digitale della tua casa',
  manifest: '/manifest.webmanifest',
  icons: { apple: '/icons/apple-touch-icon.png' },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'CasaZero',
  },
}

export const viewport: Viewport = {
  themeColor: '#04342C',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it" className={`${inter.variable} ${sourceSerif.variable}`}>
      <body className="bg-background font-sans antialiased">
        <PwaInit />
        <RenderNudge />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  )
}
