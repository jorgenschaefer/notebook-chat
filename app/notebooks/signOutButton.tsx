'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { signOutFromBrowser } from './signOutFromBrowser'

export function SignOutButton() {
  const router = useRouter()
  const [signingOut, setSigningOut] = useState(false)

  async function signOut() {
    setSigningOut(true)
    await signOutFromBrowser()
    router.replace('/sign-in')
    router.refresh()
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={signingOut}
      className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-accent disabled:opacity-60"
    >
      Sign out
    </button>
  )
}
