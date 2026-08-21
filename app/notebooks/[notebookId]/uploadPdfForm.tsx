'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { readUploadedPdfDeclaration, UPLOADED_PDF_CONTENT_TYPE } from '@/lib/sources/uploadedPdfSource'
import { addUploadedPdfSourceFromBrowser } from './addUploadedPdfSourceFromBrowser'

export function UploadPdfForm({
  notebookId,
  onAdded,
}: {
  notebookId: string
  onAdded: () => void
}) {
  const router = useRouter()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // Set by the store as the bytes go, and by nothing else: a bar reading nought while the source
  // is being created, or a hundred while the server reads what landed, would be reporting on
  // something other than the upload it is a bar for.
  const [howFarItHasGot, setHowFarItHasGot] = useState<number | null>(null)

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // Held before anything is awaited: `currentTarget` is only the form while the event is
    // being dispatched, and by the first answer it is nothing at all.
    const form = event.currentTarget
    setRefusal(null)

    const chosen = (form.elements.namedItem('file') as HTMLInputElement).files?.[0]

    if (!chosen) {
      setRefusal('Choose a PDF to add to this notebook.')
      return
    }

    // The same rule the route applies, applied here first: a file that was never going to be
    // kept should not be sent at all. The route still applies it, because a browser is not the
    // only thing that can post to it, and the store applies the size again after that.
    const declared = readUploadedPdfDeclaration({
      filename: chosen.name,
      sizeInBytes: chosen.size,
      contentType: chosen.type,
    })

    if (!declared.accepted) {
      setRefusal(declared.message)
      return
    }

    setAdding(true)
    const outcome = await addUploadedPdfSourceFromBrowser(notebookId, chosen, setHowFarItHasGot)
    setAdding(false)
    setHowFarItHasGot(null)

    // Shown again either way: a source is created before its file is sent, so an upload that was
    // refused part way through leaves one behind for its owner to see and delete.
    router.refresh()

    if (!outcome.added) {
      setRefusal(outcome.message)
      return
    }

    form.reset()
    onAdded()
  }

  return (
    <form method="post" onSubmit={add} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        PDF
        <input
          name="file"
          type="file"
          accept={UPLOADED_PDF_CONTENT_TYPE}
          className="rounded-lg border px-3 py-2 font-normal"
        />
      </label>
      {howFarItHasGot !== null && (
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          {`Uploading… ${Math.round(howFarItHasGot)}%`}
          {/* Named here rather than by the text above it: a `progress` element is not one a
              label can be attached to, so a reader who cannot see the text would meet a bar
              that says how far it has got and never what it is measuring. */}
          <progress aria-label="Uploading" value={howFarItHasGot} max={100} className="w-full" />
        </div>
      )}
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
