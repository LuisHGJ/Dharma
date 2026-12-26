import type { Metadata } from 'next'
import './globals.css'
import Sidebar from './components/Sidebar'
import GlobalSearch from './components/GlobalSearch'
import LockScreen from './components/LockScreen'

export const metadata: Metadata = {
  title: 'Dharma',
  description: 'Dharma Frontend',
  icons: {
    icon: '/dharma.webp',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="pt-BR">
      <body>
        <LockScreen>
          <div className="app-layout">
            <Sidebar />
            <GlobalSearch />
            <main className="app-main">{children}</main>
          </div>
        </LockScreen>
      </body>
    </html>
  )
}
