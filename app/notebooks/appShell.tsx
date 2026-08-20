import Link from 'next/link'
import { PRODUCT_NAME } from '@/lib/product'
import { SignOutButton } from './signOutButton'

/**
 * The frame every signed-in page is rendered inside: the product name, the notebook being read
 * if the page is about one, and the account's way back out. No navigation beyond that - there
 * are two places to be, and the product name is the way back to the list.
 */
export function AppShell({
  notebookTitle,
  children,
}: {
  notebookTitle?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-3 border-b px-6 py-3">
        <Link href="/notebooks" className="text-sm font-semibold tracking-tight whitespace-nowrap">
          {PRODUCT_NAME}
        </Link>
        {notebookTitle && (
          <>
            <span aria-hidden className="text-muted-foreground">
              /
            </span>
            <h1 className="truncate text-sm font-medium">{notebookTitle}</h1>
          </>
        )}
        <nav aria-label="Account" className="ml-auto">
          <SignOutButton />
        </nav>
      </header>
      {children}
    </div>
  )
}
