import { SignInForm } from './signInForm'

export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-muted-foreground text-sm">
          Use the credentials supplied with this deployment. Accounts exist only because the
          deployer seeded them.
        </p>
      </div>
      <SignInForm />
    </main>
  )
}
