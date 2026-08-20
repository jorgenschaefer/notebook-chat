import { hash, verify } from '@node-rs/argon2'

// The library's own defaults are argon2id with a random per-password salt, at the memory, time
// and parallelism costs OWASP recommends. They are not restated here because restating them
// would freeze a tuning decision the library maintains; the digest's `$argon2id$` prefix is
// asserted in the tests beside this file, so a default that ever moved off argon2id fails loudly.
export async function hashPassword(password: string): Promise<string> {
  return hash(password)
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password)
}
