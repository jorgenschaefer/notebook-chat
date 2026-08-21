// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAXIMUM_QUESTION_LENGTH } from '@/lib/chat/askedQuestion'
import type { Citation, ConversationTurn } from '@/lib/notebooks/notebookStore'
import { standInForTheBrowsersModalDialogs, stopStandingInForThem } from '@/tests/modalDialog'
import { askQuestionFromBrowser } from './askQuestionFromBrowser'
import { Conversation } from './conversation'

vi.mock('./askQuestionFromBrowser', () => ({ askQuestionFromBrowser: vi.fn() }))

const askQuestionFromBrowserStub = vi.mocked(askQuestionFromBrowser)

const turn = (
  author: 'USER' | 'ASSISTANT',
  body: string,
  citations: Citation[] = [],
): ConversationTurn => ({
  id: `${author}-${body}`,
  author,
  body,
  citations,
})

let written = 0

const aCitation = (overrides: Partial<Citation> = {}): Citation => ({
  id: `citation-${(written += 1)}`,
  source: { id: 'src-notes', title: 'Aqueduct maintenance', kind: 'TEXT' },
  pageNumber: null,
  citedText: 'were laid in courses of tufa',
  startIndex: 0,
  endIndex: 16,
  ...overrides,
})

const answered = [turn('USER', 'Who built them?'), turn('ASSISTANT', 'Roman engineers.')]

function renderConversation({
  conversation = [] as ConversationTurn[],
  questionable = true,
} = {}) {
  return render(
    <Conversation notebookId="aqueducts" conversation={conversation} questionable={questionable} />,
  )
}

const composer = () => screen.getByLabelText('Question')

/**
 * The conversation itself, which is what the assertions below are about. Scoped, because a
 * question left in the composer is text on the screen too and would answer for one on the list.
 */
const said = () => within(screen.getByRole('list', { name: 'Conversation' }))

function askAbout(question: string): void {
  fireEvent.change(composer(), { target: { value: question } })
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
}

beforeEach(() => {
  standInForTheBrowsersModalDialogs()
  askQuestionFromBrowserStub.mockReset()
  askQuestionFromBrowserStub.mockResolvedValue({ answered: true, turns: answered })
})

afterEach(() => {
  cleanup()
  stopStandingInForThem()
})

describe('the conversation a notebook holds', () => {
  it('shows every turn of it, in the order they were said', () => {
    renderConversation({ conversation: answered })

    expect(said().getByText('Who built them?')).toBeDefined()
    expect(said().getByText('Roman engineers.')).toBeDefined()
  })

  it('puts the reader’s own turns on one side and the answers on the other', () => {
    renderConversation({ conversation: answered })

    // A media query has no effect in a test renderer, so what is checked is the rule that
    // produces the layout: the reader's turns pushed to the end of the column, answers to the
    // start, which is what puts one on the right and the other on the left.
    expect(said().getByText('Who built them?').closest('li')?.className).toContain('self-end')
    expect(said().getByText('Roman engineers.').closest('li')?.className).toContain('self-start')
  })

  it('is spoken as it changes, for a reader who is not watching the pane', () => {
    renderConversation({ conversation: answered })

    expect(screen.getByRole('list').closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('is spoken from somewhere that was already there before the first turn was', () => {
    // A region that arrives together with what it holds announces nothing, and a notebook
    // nothing has been asked of yet is exactly where the first answer is about to be announced.
    renderConversation()

    expect(document.querySelector('[aria-live="polite"]')).not.toBeNull()
  })

  it('explains itself when nothing has been asked of the notebook yet', () => {
    renderConversation()

    expect(
      screen.getByText('Ask a question and this notebook will answer it from its sources.'),
    ).toBeDefined()
  })
})

describe('the composer of a notebook with nothing ready to answer from', () => {
  it('cannot be typed in, and says a source has to be added first', () => {
    renderConversation({ questionable: false })

    expect(composer()).toHaveProperty('disabled', true)
    expect(screen.getByText('Add a source to this notebook before asking a question of it.'))
      .toBeDefined()
  })

  it('does not send a question even if one is submitted anyway', () => {
    renderConversation({ questionable: false })

    fireEvent.submit(screen.getByRole('form', { name: 'Ask a question' }))

    expect(askQuestionFromBrowserStub).not.toHaveBeenCalled()
  })
})

describe('the composer of a notebook that is ready to answer', () => {
  it('can be typed in, and offers no explanation for a state it is not in', () => {
    renderConversation()

    expect(composer()).toHaveProperty('disabled', false)
    expect(screen.queryByText('Add a source to this notebook before asking a question of it.'))
      .toBeNull()
  })

  it('sends nothing when there is nothing typed in it, and says what it wants', async () => {
    renderConversation()

    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Type a question about the sources in this notebook.',
    )
    expect(askQuestionFromBrowserStub).not.toHaveBeenCalled()
  })

  it('sends nothing a question may not carry, without a round trip to find out', async () => {
    renderConversation()

    askAbout('a'.repeat(MAXIMUM_QUESTION_LENGTH + 1))

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'A question is at most 2,000 characters.',
    )
    expect(askQuestionFromBrowserStub).not.toHaveBeenCalled()
  })
})

describe('a question the reader asks', () => {
  it('is asked of the notebook the conversation belongs to', async () => {
    renderConversation()

    askAbout('Who built them?')

    await waitFor(() =>
      expect(askQuestionFromBrowserStub).toHaveBeenCalledWith('aqueducts', 'Who built them?'),
    )
  })

  it('is shown as waiting until the whole answer has arrived', async () => {
    let answer: (given: { answered: true; turns: ConversationTurn[] }) => void = () => {}
    askQuestionFromBrowserStub.mockReturnValue(
      new Promise((settle) => {
        answer = settle
      }),
    )
    renderConversation()

    askAbout('Who built them?')

    // The question is on the screen the moment it is sent, with the wait beneath it: the answer
    // is not streamed, so there is nothing else to show until the whole of it is here.
    await said().findByText('Who built them?')
    expect(screen.getByText('Waiting for an answer…')).toBeDefined()

    answer({ answered: true, turns: answered })

    await waitFor(() => expect(screen.queryByText('Waiting for an answer…')).toBeNull())
  })

  it('cannot be asked twice over while the first is still out', async () => {
    askQuestionFromBrowserStub.mockReturnValue(new Promise(() => {}))
    renderConversation()

    askAbout('Who built them?')

    await waitFor(() => expect(composer()).toHaveProperty('disabled', true))
  })

  it('leaves the exchange on the conversation once it is answered', async () => {
    renderConversation()

    askAbout('Who built them?')

    expect(await said().findByText('Roman engineers.')).toBeDefined()
  })

  it('empties the composer, so the next question does not start on top of the last', async () => {
    renderConversation()

    askAbout('Who built them?')

    await waitFor(() => expect(composer()).toHaveProperty('value', ''))
  })
})

describe('a question that was not answered', () => {
  beforeEach(() => {
    askQuestionFromBrowserStub.mockResolvedValue({
      answered: false,
      message: 'The answer did not arrive. Ask again in a moment.',
    })
  })

  it('says so in words the reader can act on', async () => {
    renderConversation()

    askAbout('Who built them?')

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'The answer did not arrive. Ask again in a moment.',
    )
  })

  it('leaves the question where it was typed, so asking again is one press', async () => {
    renderConversation()

    askAbout('Who built them?')

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeNull())
    expect(composer()).toHaveProperty('value', 'Who built them?')
  })

  it('leaves nothing of it on the conversation, since nothing of it was written down', async () => {
    renderConversation({ conversation: answered })

    askAbout('How long did it take?')

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeNull())
    expect(said().queryByText('How long did it take?')).toBeNull()
  })

  it('is forgotten once the next question is asked, rather than sitting under it', async () => {
    renderConversation()

    askAbout('Who built them?')
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeNull())

    askQuestionFromBrowserStub.mockResolvedValue({ answered: true, turns: answered })
    askAbout('Who built them?')

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})

describe('the citations on an answer', () => {
  const cited = [
    turn('USER', 'What were they built of?'),
    turn('ASSISTANT', 'Roman engineers built them. They used tufa.', [
      aCitation({ endIndex: 27 }),
      aCitation({
        source: { id: 'src-book', title: 'Frontinus.pdf', kind: 'PDF' },
        pageNumber: 16,
        endIndex: 43,
      }),
    ]),
  ]

  it('mark the answer where each stretch they ground ends, numbered as they are met', () => {
    renderConversation({ conversation: cited })

    const [, answer] = said().getAllByRole('listitem')

    expect(answer.textContent).toContain('Roman engineers built them.1')
    expect(answer.textContent).toContain('They used tufa.2')
  })

  it('are listed under the answer they belong to, each naming the source it points at', () => {
    renderConversation({ conversation: cited })

    const listed = within(screen.getByRole('list', { name: 'Citations' }))

    expect(listed.getByRole('button', { name: /Citation 1.*Aqueduct maintenance/ })).toBeDefined()
    expect(listed.getByRole('button', { name: /Citation 2.*Frontinus\.pdf/ })).toBeDefined()
  })

  it('name the page for a PDF exactly as it came back, and none at all for pasted text', () => {
    renderConversation({ conversation: cited })

    expect(screen.getByRole('button', { name: /Citation 2.*page 16/i })).toBeDefined()
    expect(screen.queryByRole('button', { name: /Citation 1.*page/i })).toBeNull()
  })

  it('open a panel on what they rest on when the marker is pressed', () => {
    renderConversation({ conversation: cited })

    fireEvent.click(screen.getByRole('button', { name: 'Citation 1' }))

    expect(screen.getByRole('dialog', { name: /citation 1/i })).toBeDefined()
  })

  it('open that same panel from the list beneath the answer', () => {
    renderConversation({ conversation: cited })

    fireEvent.click(screen.getByRole('button', { name: /Citation 2.*Frontinus\.pdf/ }))

    expect(screen.getByRole('dialog', { name: /citation 2/i })).toBeDefined()
  })

  it('say a source that has since been deleted is gone rather than naming one', () => {
    renderConversation({
      conversation: [turn('ASSISTANT', 'Roman engineers built them.', [aCitation({ source: null })])],
    })

    expect(screen.getByRole('button', { name: /Citation 1.*removed/i })).toBeDefined()
  })
})

describe('an answer nothing was grounded in', () => {
  it('carries no list beneath it either, rather than an empty strip under every answer', () => {
    renderConversation({ conversation: [turn('ASSISTANT', 'Roman engineers built them.')] })

    expect(screen.queryByRole('list', { name: 'Citations' })).toBeNull()
  })

  it('carries no marker, whatever the model wrote into its own prose', () => {
    // The model writes brackets and footnote numbers of its own, and they are prose: a citation
    // comes from the grounding metadata or it does not exist, because a marker read out of an
    // answer is a marker the model could have made up.
    renderConversation({
      conversation: [turn('ASSISTANT', 'Roman engineers built them [1], from tufa [2].')],
    })

    expect(screen.queryByRole('button', { name: /^Citation/ })).toBeNull()
    expect(said().getByText('Roman engineers built them [1], from tufa [2].')).toBeDefined()
  })
})
