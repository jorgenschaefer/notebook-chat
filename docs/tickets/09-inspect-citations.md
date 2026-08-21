---
id: 09
status: done
depends_on: [08]
spec: ../notebooklm-mvp.md
spec_hash: 6ff7fff9bec6
---

# Let a user inspect the citations on an answer

## Satisfies
- **US-9.1** - inline numbered markers at the end of the segment they ground, resolving to a source and, for PDFs, a page
- **US-9.2** - a text citation shows the passage within the source's stored text, with no page number
- **US-9.3** - a PDF citation shows the passage and its starting page, labelled as a locator, with no document rendered
- **US-9.4** - a citation whose source was deleted renders its stored text, marked removed, with no navigation
- **US-9.5** - only grounding-metadata citations are shown; nothing is parsed out of the answer text
- **US-9.6** - the page number is rendered exactly as returned, with no arithmetic
- **C-15** - a citation resolves to a source only by the document's `displayName`
- **C-16** - segment offsets are byte offsets into the UTF-8 answer, and an absent `startIndex` is zero

## Preconditions
- Ticket 08 provides the chat route, the persisted message pair, and the Gemini generation call whose response carries `groundingMetadata`.
- Ticket 05 set every document's `displayName` to its source id, which is the only join key a grounding chunk carries.

## Touches
- The Prisma schema gains `Citation`.
- The chat route's write, which now persists citations alongside the assistant turn in the same write.
- The cross-tenant route registry from ticket 04, which gains the route serving a source's stored text to the citation panel. Do not ship every source's `textBody` in the notebook page's payload to avoid the route - 20 sources of 200,000 characters is not a page.
- The assistant message rendering, which so far shows plain text.

## Provides
- The `Citation` value object: source id, nullable page number, the cited text copied at write time, and the grounding segment's byte offsets.
- **A `Citation` that survives its `Source`.** `sourceId` is nullable and the relation is `onDelete: SetNull` - never `Cascade`. US-9.4 requires a citation to render its stored text after its source is gone, so the natural cascading relation makes that criterion unsatisfiable, and ticket 11 discovers it far too late to change the migration.
- Marker placement from the persisted offsets, so a reload reproduces the same positions without re-reading the answer.
- The citation panel as a right-hand sheet, with the text and PDF variants the Design section describes.
- **How a text citation locates its passage**: match the stored cited text inside the source's `textBody` on whitespace-normalised content, and when no match is found - which chunking makes normal rather than rare - render the stored cited text on its own without surrounding context. The passage is what verifies the claim; the surrounding body is a convenience, and failing to find it is not an error state to surface.

## Out of scope
- An embedded PDF viewer, or any path that serves the stored file. Non-goals, and C-14 forbids them.
- Adjusting, correcting, or off-by-one-fixing the page number. US-9.6 exists because the obvious "fix" breaks the cases that were already right.
- Deriving a citation from anything in the answer text - a bracketed number, a footnote, a URL. C-15 and US-9.5 both close this off.
- Deleting sources, which is what makes US-9.4 reachable in practice - ticket 11. Test US-9.4 by removing the source row directly.

## Verification
- C-16 needs an answer containing umlauts. An ASCII-only fixture passes with character offsets and hides the defect completely, and German source material makes this the normal case rather than an edge one.
- The answer text the offsets index into must be assembled from the response parts that carry `text`; a part may instead carry only a `thoughtSignature`, and including it shifts every marker.
- C-15 is pinned by two sources sharing a filename, each resolving to its own citation. A test with distinct filenames passes under a wrong join key.
- US-9.4's test deletes the source row directly and asserts the citation survives with its text intact. Write it in the same change as the migration, so a `Cascade` relation fails immediately rather than at ticket 11.

## Record
**Commit:** 2723f10
**Decisions:**
- The answer is trimmed at its end only, never at its front: a leading space taken off would move every persisted byte offset with it - `lib/gemini/groundedAnswer.ts:88`.
- A grounding whose segment carries no `endIndex` is dropped. The spec fixes an absent `startIndex` at zero and says nothing about an absent end, and an end is where a marker goes - a stretch without one names no place at all - `lib/gemini/answerGroundings.ts:50`.
- A grounding whose display name is no source of the answering notebook is dropped rather than written with a dangling id. The spec is silent on it; the case is a source deleted while the answer was being written, and a citation pointing at nothing is worse than one absent - `lib/notebooks/notebookStore.ts:576`.
- Citations are numbered in the order their markers are met, one number per grounding, so two passages behind one sentence get two markers side by side. The spec says "each citation appears inline as a numbered marker" and does not say what happens when a sentence rests on several - `lib/chat/citationMarkers.ts:31`.
- An offset landing inside a multi-byte character is walked forward to the end of that character. Rejected cutting where the offset says, which decodes to a replacement character on both sides and shows the reader two characters nobody wrote - `lib/chat/citationMarkers.ts:66`.
- The panel opens the citation from the marker and from a list under the answer alike. The design asks for both; rejected making the list inert text, since the marker is a superscript digit and the list is the reachable version of it - `app/notebooks/[notebookId]/conversation.tsx:182`.
**Unresolved:**
- Review asked that the page be shown on the source's kind rather than on the page being present. Left as is: a text source never carries one, so the two conditions cannot differ, and the second would be a guard against a case the write path does not produce.
- Review noted that "offers no way through to it" holds vacuously, since the panel links out for no source at all. Left as is: strengthening it would mean asserting against navigation that does not exist.
- Review asked for the jsdom modal-dialog stand-in to sit beside its three callers rather than in `tests/`. Left there because `app/` and `lib/` are both swept by the tests that make claims about the application's own files, and a test fixture is not one of those.
- Review noted that the citations to be written are looked up against the notebook even when there are none. Left as is: an ungrounded answer is the uncommon case, and the query sits behind a model call measured in seconds.
