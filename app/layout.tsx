import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { PRODUCT_NAME } from '@/lib/product'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' })

export const metadata: Metadata = {
  title: PRODUCT_NAME,
  description: 'Ask questions and get answers grounded in your own sources.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="antialiased">{children}</body>
    </html>
  )
}
