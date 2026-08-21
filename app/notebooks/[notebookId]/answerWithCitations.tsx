'use client'

import type { Root, RootContent, Text } from 'mdast'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { visit } from 'unist-util-visit'
import {
  placeCitationMarkersInAnswer,
  type NumberedCitation,
  type PlacedCitation,
} from '@/lib/chat/citationMarkers'
import type { Citation } from '@/lib/notebooks/notebookStore'

/**
 * An assistant's answer, read as the Markdown the model wrote it in, with its citation markers
 * standing in the prose.
 *
 * The markers are placed by offset into the *parsed* answer rather than by writing anything into
 * the answer's own text. Splicing a marker into the Markdown before parsing it would let an
 * offset landing between the two stars of `**bold**` break the emphasis open, or land one inside
 * a fenced block where it would be shown as the character it is. Parsing first and cutting the
 * text node the offset falls in leaves the Markdown exactly as the model wrote it.
 *
 * Nothing an answer carries becomes markup a browser acts on. Raw HTML is not rendered, because
 * `rehype-raw` is deliberately not among the plugins; links and images render as their text,
 * because an answer is model output that a stored source can address - the prompt injection
 * `ARCHITECTURE.md` records as mitigated rather than solved - and an image is fetched with no
 * reader asking, which would make an injected one a beacon.
 */
export function AnswerWithCitations({
  body,
  citations,
  onOpenCitation,
}: {
  body: string
  citations: Citation[]
  onOpenCitation: (citation: NumberedCitation) => void
}) {
  const placed = placeCitationMarkersInAnswer(body, citations)

  return (
    <Markdown
      remarkPlugins={[remarkGfm, standCitationMarkersInTheAnswer(placed)]}
      components={theAnswersElements(placed, onOpenCitation)}
    >
      {body}
    </Markdown>
  )
}

/** The element a marker becomes on its way through to the browser, and the number it carries. */
const MARKER_ELEMENT = 'citation-marker'
const MARKER_NUMBER = 'data-citation-number'

/**
 * A plugin standing each marker in the parsed answer, at the offset its citation was stored with.
 *
 * Every node still knows where in the answer it came from at this point, which is what places a
 * marker without the answer being searched for anything. A marker whose offset reaches somewhere
 * no prose is - inside a fenced block, or past the last word - stands at the end of the nearest
 * text before it, so that every citation is reachable from the answer however the model laid it
 * out.
 */
function standCitationMarkersInTheAnswer(placed: PlacedCitation[]) {
  return () => (tree: Root) => {
    const prose: { node: Text; parent: { children: RootContent[] }; index: number }[] = []

    visit(tree, 'text', (node, index, parent) => {
      if (parent && index !== undefined) {
        prose.push({ node, parent: parent as { children: RootContent[] }, index })
      }
    })

    if (prose.length === 0) return

    const standingIn = new Map<number, PlacedCitation[]>()

    for (const marker of placed) {
      const inThis = whichProseHolds(prose, marker.offset)
      standingIn.set(inThis, [...(standingIn.get(inThis) ?? []), marker])
    }

    // Backwards, because standing a marker in one text node replaces it with several and moves
    // everything after it along - including the places the markers still to come were found at.
    for (let held = prose.length - 1; held >= 0; held--) {
      const markers = standingIn.get(held)

      if (markers) {
        const { node, parent, index } = prose[held]
        parent.children.splice(index, 1, ...withMarkersStandingIn(node, markers))
      }
    }
  }
}

/**
 * Which stretch of prose a marker stands in: the one its offset falls inside, or - for an offset
 * reaching into something that is not prose at all, such as a fenced block or the markup between
 * two list items - the last stretch that ends before it.
 *
 * The last one before it rather than the next one after it, because the offset is where the
 * stretch the citation grounds *ends*: a marker belongs after the prose it was earned by, not in
 * front of the prose that follows.
 */
function whichProseHolds(prose: { node: Text }[], offset: number): number {
  const holdingIt = prose.findIndex(
    ({ node }) =>
      offset > (node.position?.start.offset ?? 0) && offset <= (node.position?.end.offset ?? 0),
  )

  if (holdingIt !== -1) return holdingIt

  const endedBefore = prose.map(({ node }) => node.position?.end.offset ?? 0)

  return Math.max(
    endedBefore.findLastIndex((ends) => ends <= offset),
    0,
  )
}

/** One stretch of prose cut at the markers standing in it, each cut carrying its marker. */
function withMarkersStandingIn(node: Text, markers: PlacedCitation[]): RootContent[] {
  const begins = node.position?.start.offset ?? 0
  const cut: RootContent[] = []
  let read = 0

  for (const { number, offset } of markers) {
    const standsAt = Math.min(Math.max(offset - begins, read), node.value.length)

    if (standsAt > read) {
      cut.push({ type: 'text', value: node.value.slice(read, standsAt) })
      read = standsAt
    }

    cut.push({
      type: 'text',
      value: '',
      data: { hName: MARKER_ELEMENT, hProperties: { [MARKER_NUMBER]: number } },
    })
  }

  if (read < node.value.length) {
    cut.push({ type: 'text', value: node.value.slice(read) })
  }

  return cut
}

/**
 * What each of an answer's elements is on the screen.
 *
 * Written out rather than left to a typography plugin: the design language gives the pane one
 * accent colour and the shadcn token set everything else, and a plugin bringing a palette of its
 * own would have to be argued back down to this.
 */
function theAnswersElements(
  placed: PlacedCitation[],
  onOpenCitation: (citation: NumberedCitation) => void,
): Components {
  const marker = ({ number, citation }: PlacedCitation) => (
    <button
      type="button"
      aria-label={`Citation ${number}`}
      onClick={() => onOpenCitation({ number, citation })}
      className="text-primary align-super text-[0.65rem] font-semibold"
    >
      {number}
    </button>
  )

  return {
    // Neither is rendered as itself: an answer is not a place a reader should be asked to follow
    // a link from, and an image would be fetched before they could decide anything.
    a: ({ children }) => <>{children}</>,
    img: ({ alt }) => <>{alt}</>,

    p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
    h1: ({ children }) => <h2 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h2>,
    h2: ({ children }) => <h3 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h3>,
    h3: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-medium first:mt-0">{children}</h4>,
    ul: ({ children }) => <ul className="mb-2 list-disc pl-5 last:mb-0">{children}</ul>,
    ol: ({ children }) => <ol className="mb-2 list-decimal pl-5 last:mb-0">{children}</ol>,
    li: ({ children }) => <li className="mb-0.5">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className="text-muted-foreground mb-2 border-l-2 pl-3 last:mb-0">
        {children}
      </blockquote>
    ),
    code: ({ children }) => <code className="bg-muted rounded-sm px-1 font-mono text-xs">{children}</code>,
    pre: ({ children }) => (
      <pre className="bg-muted mb-2 overflow-x-auto rounded-lg p-3 text-xs last:mb-0">
        {children}
      </pre>
    ),
    hr: () => <hr className="my-3" />,
    table: ({ children }) => (
      <div className="mb-2 overflow-x-auto last:mb-0">
        <table className="w-full text-left text-xs">{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border-b px-2 py-1 font-medium">{children}</th>,
    td: ({ children }) => <td className="border-b px-2 py-1">{children}</td>,

    // Not an element the Markdown can name: it is only ever here because the plugin above stood
    // one in, and its number is the one the citations were placed under.
    [MARKER_ELEMENT]: ({ node }: { node?: { properties?: Record<string, unknown> } }) => {
      const number = Number(node?.properties?.[MARKER_NUMBER])
      const standing = placed.find((marker) => marker.number === number)

      return standing ? marker(standing) : null
    },
  } as Components
}
