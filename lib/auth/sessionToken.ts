import { createHash, randomBytes } from 'node:crypto'

/**
 * The opaque secret a signed-in browser carries, minted beside the hash the database keeps. The
 * token is never stored: a read of the session table discloses only digests, from which no
 * usable cookie can be reconstructed.
 */
export function createSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url')

  return { token, tokenHash: hashSessionToken(token) }
}

// A plain SHA-256 and no salt or work factor, unlike a password: the token is 256 bits of
// CSPRNG output, so there is no guessable input for either to slow down.
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
