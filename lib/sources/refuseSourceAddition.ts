import { NextResponse } from 'next/server'
import { MAXIMUM_SOURCES_PER_NOTEBOOK } from '@/lib/notebooks/notebookStore'
import { refuseUntilTheLimitResets } from '@/lib/rateLimit/tooManyRequests'
import type { SourceAddition } from './addSourceToNotebook'

/** A source that was not added, which is every outcome but the one that added it. */
export type RefusedSourceAddition = Exclude<SourceAddition, { outcome: 'added' }>

/**
 * The one answer a source that could not be added gets, whichever kind was being added.
 *
 * Both routes that add a source share this, because what stopped it - the day's allowance, the
 * notebook's room, a notebook that is not the adder's - is the same in either case, and so is
 * what a reader should be told about it. What differs is only the answer when it worked.
 */
export function refuseSourceAddition(refusal: RefusedSourceAddition): NextResponse {
  switch (refusal.outcome) {
    case 'rateLimited':
      return refuseUntilTheLimitResets('You have added as many sources as a day allows.', refusal)

    // A notebook that is somebody else's is answered exactly as one nobody has ever created:
    // which of the two it was is the one thing holding the id was meant to find out.
    case 'noSuchNotebook':
      return NextResponse.json({ message: 'No such notebook.' }, { status: 404 })

    // Not a moment to wait for: the limit is on what the notebook holds, so no amount of waiting
    // makes room and a header offering one would be a lie.
    case 'notebookIsFull':
      return NextResponse.json(
        { message: `A notebook holds at most ${MAXIMUM_SOURCES_PER_NOTEBOOK} sources.` },
        { status: 409 },
      )
  }
}
