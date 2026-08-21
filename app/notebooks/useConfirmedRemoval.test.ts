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
  const whenItIsGone = vi.fn()
  const { result } = renderHook(() => useConfirmedRemoval({ remove, whenItIsGone }))

  return {
    remove,
    whenItIsGone,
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
    dialog.confirm('the roman roads notebook')

    // The one they left behind lands while they are watching the one they opened after it.
    await dialog.land(0, { removed: false, message: 'It could not be removed.' })

    // Nothing of it reaches them: not its refusal, and not an end to the removal they are
    // actually waiting on, which is still out.
    expect(dialog.theRemoval().refusal).toBeNull()
    expect(dialog.theRemoval().removing).toBe(true)
    expect(dialog.theRemoval().beingConfirmed).toBe('the roman roads notebook')
  })

  it('takes nothing off the screen when it turns out to have worked', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    dialog.walkAway()
    dialog.confirm('the roman roads notebook')

    await dialog.land(0, { removed: true })

    // The dialog in front of them is the second one's, and it is still waiting on its own.
    expect(dialog.theRemoval().beingConfirmed).toBe('the roman roads notebook')
    expect(dialog.theRemoval().removing).toBe(true)

    // Where a caller puts its reader down once a removal is over is somewhere other than the
    // dialog they are standing in, so this one must not reach for it: that would take them out
    // of the dialog asking them to confirm the next removal.
    expect(dialog.whenItIsGone).not.toHaveBeenCalled()
  })

  it('does not put the reader down after it, having left them wherever they went', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    dialog.walkAway()

    // Nothing was opened after it: the reader pressed the way out and went somewhere else
    // entirely, and it is that somewhere they are still standing in when this lands.
    await dialog.land(0, { removed: true })

    expect(dialog.whenItIsGone).not.toHaveBeenCalled()
  })
})

describe('a removal the reader stayed for', () => {
  it('puts the reader down once it has worked', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    await dialog.land(0, { removed: true })

    // The dialog has closed, so what the caller puts its reader down on is the screen behind
    // it rather than something still standing in front of them.
    expect(dialog.theRemoval().beingConfirmed).toBeNull()
    expect(dialog.whenItIsGone).toHaveBeenCalledTimes(1)
  })

  it('is a removal like any other for a caller that picks its reader up nowhere', async () => {
    const remove = vi.fn().mockResolvedValue({ removed: true })
    const { result } = renderHook(() => useConfirmedRemoval({ remove }))

    act(() => result.current.startConfirming('the aqueducts notebook'))
    await act(async () => {
      await result.current.removeIt()
    })

    expect(result.current.beingConfirmed).toBeNull()
  })

  it('leaves the reader where they are when it did not happen, the dialog still asking', async () => {
    const dialog = drivenByHand()

    dialog.confirm('the aqueducts notebook')
    await dialog.land(0, { removed: false, message: 'It could not be removed.' })

    // The dialog is still there and now reads the reason, done working and ready to be
    // pressed again - so there is nowhere else the reader has been sent to read it.
    expect(dialog.theRemoval().beingConfirmed).toBe('the aqueducts notebook')
    expect(dialog.theRemoval().refusal).toBe('It could not be removed.')
    expect(dialog.theRemoval().removing).toBe(false)
    expect(dialog.whenItIsGone).not.toHaveBeenCalled()
  })
})
