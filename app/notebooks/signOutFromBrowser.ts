/**
 * Revokes the session the cookie carries. A request that never arrives is not reported: the
 * caller sends the browser to the sign-in page either way, and a browser that cannot reach the
 * application has nothing to stay signed in to.
 */
export async function signOutFromBrowser(): Promise<void> {
  await fetch('/api/auth/sign-out', { method: 'POST' }).catch(() => undefined)
}
