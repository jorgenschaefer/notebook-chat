'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { readTitle } from '@/lib/titles/title'
import { createNotebookFromBrowser } from './createNotebookFromBrowser'
import { theNotebooksOwnPage } from './theNotebooksOwnPage'

export function CreateNotebookForm() {
  const router = useRouter()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setRefusal(null)

    // The same rule the route applies, applied here first: a title nobody typed is an answer the
    // reader can have without a round trip. The route still applies it, because a browser is not
    // the only thing that can post to it.
    const title = readTitle(form.get('title'), 'notebook')

    if (!title.accepted) {
      setRefusal(title.message)
      return
    }

    setCreating(true)
    const outcome = await createNotebookFromBrowser(title.title)

    if (outcome.created) {
      router.push(theNotebooksOwnPage(outcome.notebookId))
      // The notebook is rendered on the server for whoever the cookie names, so the cached render
      // of the list being navigated away from goes with it.
      router.refresh()
      return
    }

    setRefusal(outcome.message)
    setCreating(false)
  }

  return (
    <form method="post" onSubmit={create} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Notebook title
        <input
          name="title"
          type="text"
          autoComplete="off"
          placeholder="Roman aqueducts"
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
        disabled={creating}
        className="bg-primary text-primary-foreground rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        Create notebook
      </button>
    </form>
  )
}
