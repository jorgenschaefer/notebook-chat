/**
 * @file The only place a notebook - or, as later work adds them, anything a notebook owns - is
 * read from or written to the database. Every function here takes the id of the user the request
 * is authenticated as and filters by it, so that reaching another user's record is not something
 * a caller can do by forgetting to ask for the right one. Nothing outside this module builds a
 * query for an owned record: the guarantee is worth having only while there is one place to
 * forget it.
 */
import { prisma } from '@/lib/db/prismaClient'

export interface Notebook {
  id: string
  title: string
  fileSearchStoreName: string | null
  createdAt: Date
}

/** What a notebook is outside this module: its owner is the caller, so it is not carried back. */
const notebookColumns = {
  id: true,
  title: true,
  fileSearchStoreName: true,
  createdAt: true,
} as const

/**
 * Created with no File Search store name, which stays null until the notebook holds a source
 * that needs one, so that creating a notebook is a write to this database and nothing else.
 */
export async function createNotebookOwnedBy(ownerId: string, title: string): Promise<Notebook> {
  return prisma.notebook.create({ data: { ownerId, title }, select: notebookColumns })
}

/** Newest first, which is the order they are shown in. */
export async function getNotebooksOwnedBy(ownerId: string): Promise<Notebook[]> {
  return prisma.notebook.findMany({
    where: { ownerId },
    orderBy: { createdAt: 'desc' },
    select: notebookColumns,
  })
}

/**
 * Nothing, rather than somebody else's notebook, when the id names one of theirs - and nothing,
 * rather than a refusal, so that a caller holding an id learns no more than a caller holding a
 * made-up one.
 */
export async function getNotebookOwnedBy(
  ownerId: string,
  notebookId: string,
): Promise<Notebook | null> {
  return prisma.notebook.findFirst({ where: { id: notebookId, ownerId }, select: notebookColumns })
}
