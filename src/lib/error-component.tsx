import type { ErrorComponentProps } from "@tanstack/react-router";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  return (
    <main className="error-shell" role="alert">
      <p className="eyebrow">WesenDrift</p>
      <h1>Something went wrong</h1>
      <p lang="am">ችግር ተፈጥሯል። ገጹን እንደገና ይጫኑ።</p>
      <p className="muted">{errorMessage(error)}</p>
      <button type="button" onClick={() => window.location.reload()}>
        Reload <span lang="am">እንደገና ጫን</span>
      </button>
    </main>
  );
}
