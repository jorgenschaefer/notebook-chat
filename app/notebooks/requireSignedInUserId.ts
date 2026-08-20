import { redirect } from 'next/navigation'
import { getCurrentUserId } from '@/lib/auth/currentUser'

/**
 * Who a page is being rendered for, or nobody gets past here.
 *
 * A page answers a visitor with no session by sending them to the door rather than with a 401,
 * which is an answer only an API caller can do anything with. Returning the id rather than a
 * signed-in flag is what makes the next line of every page an owner-scoped read.
 */
export async function requireSignedInUserId(): Promise<string> {
  const userId = await getCurrentUserId()

  if (!userId) {
    redirect('/sign-in')
  }

  return userId
}
