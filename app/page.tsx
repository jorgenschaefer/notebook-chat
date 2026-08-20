export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-semibold tracking-tight">NotebookLM MVP</h1>
      <p className="text-muted-foreground text-lg">
        Upload your own documents, ask questions about them, and get answers that cite the passage
        and the page they came from.
      </p>
    </main>
  )
}
