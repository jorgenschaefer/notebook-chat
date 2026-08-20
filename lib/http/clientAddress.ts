import { isIP } from 'node:net'

/**
 * The address a request came from, as the platform in front of the application reports it.
 *
 * Only the leftmost entry of `x-forwarded-for` is used. Vercel writes that entry itself from the
 * connection it accepted, so it is the one value in the header the client could not have chosen;
 * everything to its right may have been sent by the client and could name any address its author
 * liked. Headers the platform does not write - `x-real-ip` among them - are ignored for the same
 * reason.
 *
 * What is not an address is treated as no address at all, because this value is counted against
 * in a database key: a header carrying four thousand characters, or a fresh made-up value on
 * every request, would otherwise fill that table and leave the per-address limit counting
 * nothing. Requests with no usable address share one `unknown` counter, which counts them
 * together rather than handing each of them a fresh allowance. Behind anything that does not
 * write the header - a development server, say - that means every request shares one counter,
 * and enough failed sign-ins there hold up everyone at once.
 */
export function getClientAddress(headers: Headers): string {
  const forwardedFor = headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ''

  return isIP(forwardedFor) ? forwardedFor : 'unknown'
}
