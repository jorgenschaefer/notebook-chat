'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { signInFromBrowser } from './signInFromBrowser'

export function SignInForm() {
  const router = useRouter()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [signingIn, setSigningIn] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSigningIn(true)
    setRefusal(null)

    const outcome = await signInFromBrowser({
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    })

    if (outcome.signedIn) {
      router.replace('/notebooks')
      router.refresh()
      return
    }

    setRefusal(outcome.message)
    setSigningIn(false)
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          className="rounded-lg border px-3 py-2 font-normal"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="rounded-lg border px-3 py-2 font-normal"
        />
      </label>
      {refusal && (
        <p role="alert" className="text-destructive text-sm">
          {refusal}
        </p>
      )}
      <button
        type="submit"
        disabled={signingIn}
        className="bg-primary text-primary-foreground rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        Sign in
      </button>
    </form>
  )
}
