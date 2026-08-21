'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { readPastedTextSource } from '@/lib/sources/pastedTextSource'
import { addPastedTextSourceFromBrowser } from './addPastedTextSourceFromBrowser'

export function PasteTextForm({
  notebookId,
  onAdded,
}: {
  notebookId: string
  onAdded: () => void
}) {
  const router = useRouter()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Held before anything is awaited: `currentTarget` is only the form while the event is
    // being dispatched, and by the first answer it is nothing at all.
    const form = event.currentTarget
    setRefusal(null)

    // The same rule the route applies, applied here first: text nobody pasted is an answer the
    // reader can have without a round trip. The route still applies it, because a browser is not
    // the only thing that can post to it.
    const typed = new FormData(form)
    const pasted = readPastedTextSource({ title: typed.get('title'), body: typed.get('body') })

    if (!pasted.accepted) {
      setRefusal(pasted.message)
      return
    }

    setAdding(true)
    const outcome = await addPastedTextSourceFromBrowser(notebookId, pasted.source)
    setAdding(false)

    if (!outcome.added) {
      // Left as it was typed: a refusal the reader can act on is one they can act on without
      // pasting the whole document again.
      setRefusal(outcome.message)
      return
    }

    form.reset()
    onAdded()
    // The source list is rendered on the server, so the render made before it existed goes too.
    router.refresh()
  }

  // Neither field carries a `maxLength`: the attribute counts what the encoding stores and the
  // rule below counts what a reader sees, so setting one would quietly cut an accented or
  // non-Latin paste in half rather than saying anything about it.
  return (
    <form method="post" onSubmit={add} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Title
        <input
          name="title"
          type="text"
          autoComplete="off"
          placeholder="Aqueduct maintenance"
          className="rounded-lg border px-3 py-2 font-normal"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Text
        <textarea
          name="body"
          rows={10}
          placeholder="Paste the passage, article or notes you want to ask questions about."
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
        disabled={adding}
        className="bg-primary text-primary-foreground rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60"
      >
        Add to notebook
      </button>
    </form>
  )
}
