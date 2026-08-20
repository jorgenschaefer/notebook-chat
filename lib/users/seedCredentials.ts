export interface SeedCredential {
  email: string
  password: string
}

const minimumPasswordLength = 12

export function readSeedCredentials(
  environment: Record<string, string | undefined>,
): SeedCredential[] {
  const credentials = [
    readSeedCredential(environment, 'SEED_USER_A_EMAIL', 'SEED_USER_A_PASSWORD'),
    readSeedCredential(environment, 'SEED_USER_B_EMAIL', 'SEED_USER_B_PASSWORD'),
  ]

  // Two accounts is the point of seeding two: an account is upserted by email, so one email
  // twice would leave a single account behind without anything else noticing.
  if (credentials[0].email === credentials[1].email) {
    throw new Error('SEED_USER_A_EMAIL and SEED_USER_B_EMAIL are the same email.')
  }

  return credentials
}

function readSeedCredential(
  environment: Record<string, string | undefined>,
  emailVariable: string,
  passwordVariable: string,
): SeedCredential {
  // The email is trimmed and the password is not: a pasted environment value easily carries a
  // trailing newline, which in an email would seed a second, unreachable account, while in a
  // password it may be a character the operator chose.
  const email = requiredValue(emailVariable, environment[emailVariable]?.trim())
  const password = requiredValue(passwordVariable, environment[passwordVariable])

  if (password.length < minimumPasswordLength) {
    throw new Error(
      `${passwordVariable} must be at least ${minimumPasswordLength} characters long.`,
    )
  }

  return { email, password }
}

function requiredValue(variable: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`${variable} is not set.`)
  }

  return value
}
