/**
 * Where a reader opens one notebook, derived from its id.
 *
 * Written wherever a reader is sent to a notebook, and read where a deletion asks whether the
 * reader is standing on the page it has just emptied. A comparison against this address only
 * holds while both sides say it the same way, so both say it from here.
 *
 * Moving a notebook's page means changing this line, the directory that serves it, and the tests
 * that spell the address out rather than deriving it. Those are what turn the move from a silent
 * one into a red suite.
 */
export function theNotebooksOwnPage(notebookId: string): string {
  return `/notebooks/${notebookId}`
}
