import Link from 'next/link'
import { PRODUCT_NAME } from '@/lib/product'
import { DeleteNotebookMenu } from './deleteNotebookMenu'
import { SignOutButton } from './signOutButton'

/**
 * The frame every signed-in page is rendered inside: the product name, the notebook being read
 * if the page is about one, and the account's way back out. No navigation beyond that - there
 * are two places to be, and the product name is the way back to the list.
 *
 * What can be done to the notebook hangs off its name here rather than off anything inside the
 * page, because it acts on the whole of it: the panes below are about what the notebook holds.
 */
export function AppShell({
  notebook,
  children,
}: {
  notebook?: { id: string; title: string }
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-3 border-b px-6 py-3">
        <Link href="/notebooks" className="text-sm font-semibold tracking-tight whitespace-nowrap">
          {PRODUCT_NAME}
        </Link>
        {notebook && (
          <>
            <span aria-hidden className="text-muted-foreground">
              /
            </span>
            <h1 className="truncate text-sm font-medium">{notebook.title}</h1>
            <DeleteNotebookMenu notebook={notebook} />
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
