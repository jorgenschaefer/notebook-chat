import type { Source, SourceStatus } from '@/lib/notebooks/notebookStore'

/**
 * Where a source has got to, said in a word.
 *
 * A source waiting for its first delivery and one the queue is retrying are both simply on their
 * way in - the difference between them is the queue's business, and telling a reader that an
 * attempt failed would invite them to give up on work that is still being redone.
 */
const HOW_FAR_IT_HAS_GOT: Record<SourceStatus, string> = {
  PENDING: 'Waiting',
  INDEXING: 'Indexing',
  READY: 'Ready',
  FAILED: 'Failed',
}

export function SourceList({ sources }: { sources: Source[] }) {
  if (sources.length === 0) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
        Paste in some text, and this notebook will answer questions from it.
      </p>
    )
  }

  return (
    <ul className="flex flex-col gap-2">
      {sources.map((source) => (
        <li
          key={source.id}
          className="flex items-baseline justify-between gap-3 rounded-lg border p-3"
        >
          <span className="truncate text-sm font-medium">{source.title}</span>
          <span className="text-muted-foreground shrink-0 text-xs">
            {HOW_FAR_IT_HAS_GOT[source.status]}
          </span>
        </li>
      ))}
    </ul>
  )
}
