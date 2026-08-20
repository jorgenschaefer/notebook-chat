import { redirect } from 'next/navigation'
import { getCurrentUserId } from '@/lib/auth/currentUser'
import { SignOutButton } from './signOutButton'

export default async function NotebooksPage() {
  // A page answers a visitor with no session by sending them to the door rather than with a 401,
  // which is an answer only an API caller can do anything with.
  if (!(await getCurrentUserId())) {
    redirect('/sign-in')
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-8 px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Your notebooks</h1>
        <SignOutButton />
      </header>
      <p className="text-muted-foreground">You have no notebooks yet.</p>
    </main>
  )
}
