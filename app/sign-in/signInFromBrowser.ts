import { readAnswerBody, refusalMessage } from '@/lib/http/answerBody'

export type SignInFromBrowserOutcome =
  | { signedIn: true }
  | { signedIn: false; message: string }

const couldNotSignIn = 'Sign-in failed. Try again in a moment.'

/**
 * Submits credentials and reports what came back. The session arrives as a cookie the browser
 * stores on its own, so there is nothing here to hand on to the caller but the outcome.
 */
export async function signInFromBrowser(credentials: {
  email: string
  password: string
}): Promise<SignInFromBrowserOutcome> {
  const response = await fetch('/api/auth/sign-in', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(credentials),
  }).catch(() => null)

  if (!response) {
    // The request never arrived - an offline browser, a dropped connection - which is a refusal
    // the reader has to be told about, not an exception to leave the form waiting on.
    return { signedIn: false, message: couldNotSignIn }
  }

  if (response.ok) {
    return { signedIn: true }
  }

  return { signedIn: false, message: refusalMessage(await readAnswerBody(response), couldNotSignIn) }
}
