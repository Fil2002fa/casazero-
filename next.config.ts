import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // La prova sul PC (npm run lab) ha la sua cartella: le due build non si mescolano.
  distDir: process.env.CZ_LAB ? '.next-lab' : '.next',
  // pdfjs sul server (lettura dei PDF per rapporti e ricerca): si carica da
  // node_modules, il bundler non deve toccarne il worker.
  serverExternalPackages: ['pdfjs-dist'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'kuvekkseclhhcamojysj.supabase.co' },
      ...(process.env.CZ_LAB ? [{ protocol: 'http' as const, hostname: '127.0.0.1', port: '54399' }] : []),
    ],
  },
  experimental: {
    // Allinea il limite body delle Server Actions al bucket residence-photos (5 MB):
    // il default di 1 MB bloccava le foto 1-5MB prima che raggiungessero lo storage.
    serverActions: {
      bodySizeLimit: '5mb',
    },
    // Cache del router client per le pagine dinamiche: tornando entro 30 s su
    // una pagina già visitata non parte una nuova richiesta RSC. Ogni server
    // action con revalidatePath o cookie modificati (logout, invito) la
    // svuota per intero; le scritture di altri utenti si vedono entro 30 s.
    staleTimes: {
      dynamic: 30,
    },
  },
}

export default nextConfig
