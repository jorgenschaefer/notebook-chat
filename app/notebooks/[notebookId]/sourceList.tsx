'use client'

import type { ListedSource, SourceStatus } from '@/lib/notebooks/notebookStore'
import { isStillOnItsWay } from '@/lib/sources/sourceStatus'
import { useSourcesInNotebook } from './useSourcesInNotebook'

export function SourceList({
  notebookId,
  sources,
}: {
  notebookId: string
  sources: ListedSource[]
}) {
  const shown = useSourcesInNotebook(notebookId, sources)

  // Whatever is in it is spoken as it changes rather than only shown: a source arriving is a
  // change nobody asked for at the moment it happens. The region wraps the empty state too, so
  // that it is already in place when the first source arrives - one introduced along with what
  // it holds announces nothing.
  return (
    <div aria-live="polite">
      {shown.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
          Paste in some text, and this notebook will answer questions from it.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((source) => (
            <li
              key={source.id}
              className="flex items-center justify-between gap-3 rounded-lg border p-3"
            >
              <span className="truncate text-sm font-medium">{source.title}</span>
              <HowFarItHasGot status={source.status} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * A turning spinner while a source is on its way in, a quiet check once it has arrived, and the
 * word beside either - which is all a source that failed carries, until the reason it failed for
 * has somewhere to sit.
 */
function HowFarItHasGot({ status }: { status: SourceStatus }) {
  return (
    <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 text-xs">
      {isStillOnItsWay(status) && (
        <span
          aria-hidden
          className="border-muted-foreground/30 border-t-muted-foreground size-3 shrink-0 animate-spin rounded-full border-2"
        />
      )}
      {status === 'READY' && <span aria-hidden>✓</span>}
      {HOW_FAR_IT_HAS_GOT[status]}
    </span>
  )
}

/** Where a source has got to, said in a word. */
const HOW_FAR_IT_HAS_GOT: Record<SourceStatus, string> = {
  PENDING: 'Waiting',
  INDEXING: 'Indexing',
  READY: 'Ready',
  FAILED: 'Failed',
}
