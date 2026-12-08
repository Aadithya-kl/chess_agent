import type { Metadata, Viewport } from 'next'
import { Josefin_Sans, Limelight } from 'next/font/google'
import './globals.css'

// Self-hosted at build time (SIL Open Font License): no request to Google when the page is viewed.
const display = Limelight({ subsets: ['latin'], weight: '400', variable: '--font-limelight', display: 'swap' })
const ui = Josefin_Sans({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--font-josefin', display: 'swap' })

export const metadata: Metadata = {
  title: 'Chess Coach Agent',
  description: 'An agentic AI chess coach grounded in Stockfish: load a game, review it, and ask why a move was a mistake.',
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'dark', themeColor: '#0F3B3A' }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${display.variable} ${ui.variable}`}><body>{children}</body></html>
}
