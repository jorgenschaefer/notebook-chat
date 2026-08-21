// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Removal } from './askTheServerToRemove'
import { useConfirmedRemoval } from './useConfirmedRemoval'

afterEach(cleanup)

/** A removal driven as the dialog drives it, with every request left out until it is landed. */
function drivenByHand() {
  const landings: ((removal: Removal) => void)[] = []
  const remove = vi.fn(() => new Promise<Removal>((land) => landings.push(land)))
  const { result } = renderHook(() => useConfirmedRemoval({ remove }))

  return {
    remove,
    theRemoval: () => result.current,
    confirm(subject: string): void {
      act(() => result.current.startConfirming(subject))
      act(() => {
        void result.current.removeIt()
      })
    },
    walkAway(): void {
      act(() => result.current.stopConfirming())
    },
    async land(which: number, removal: Removal): Promise<void> {
      await act(async () => {
        landings[which](removal)
      })
    },
  }
}

describe('a removal nothing is being confirmed for', () => {
  it('is not asked for, there being nothing on the screen that asked for it', async () => {
    const remove = vi.fn().mockResolvedValue({ removed: true })
    const { result } = renderHook(() => useConfirmedRemoval({ remove }))

    await act(async () => {
      await result.current.removeIt()
    })

    expect(remove).not.toHaveBeenCalled()
  })
})

describe('a removal the reader walked away from', () => {
  it('leaves the dialog they went on to open exactly as it found it', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    dialog.walkAway()
    dialog.confirm('the aqueducts notebook')

    // The one they left behind lands while they are watching the one they opened after it.
    await dialog.land(0, { removed: false, message: 'It could not be removed.' })

    // Nothing of it reaches them: not its refusal, and not an end to the removal they are
    // actually waiting on, which is still out.
    expect(dialog.theRemoval().refusal).toBeNull()
    expect(dialog.theRemoval().removing).toBe(true)
    expect(dialog.theRemoval().beingConfirmed).toBe('the aqueducts notebook')
  })

  it('takes nothing off the screen when it turns out to have worked', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    dialog.walkAway()
    dialog.confirm('the aqueducts notebook')

    await dialog.land(0, { removed: true })

    // The dialog in front of them is the second one's, and it is still waiting on its own.
    expect(dialog.theRemoval().beingConfirmed).toBe('the aqueducts notebook')
    expect(dialog.theRemoval().removing).toBe(true)
  })
})
