import Link from 'next/link'
import { PRODUCT_NAME } from '@/lib/product'

export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-semibold tracking-tight">{PRODUCT_NAME}</h1>
      <p className="text-muted-foreground text-lg">
        Upload your own documents, ask questions about them, and get answers that cite the passage
        and the page they came from.
      </p>
      <Link
        href="/sign-in"
        className="bg-primary text-primary-foreground w-fit rounded-lg px-4 py-2 text-sm font-medium"
      >
        Sign in
      </Link>
    </main>
  )
}
