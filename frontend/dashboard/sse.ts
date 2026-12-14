// Lecture de flux SSE avec fetch (EventSource ne permet pas d'envoyer l'en-tête Authorization).
// Sert au flux live du dashboard et aux réponses AG-UI de /api/chat.

/** Découpe un flux texte en événements `data:` JSON. Tolère les morceaux coupés n'importe où. */
export function createSseParser(onEvent: (event: unknown) => void) {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk.replace(/\r\n/g, '\n');
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue; // commentaires, retry:, lignes vides
      try {
        onEvent(JSON.parse(data));
      } catch {
        // bloc illisible : ignoré plutôt que de casser le flux
      }
    }
  };
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

/** Ouvre `url` et appelle onEvent pour chaque événement, jusqu'à la fin du flux ou l'annulation. */
export async function readSse(url: string, init: RequestInit, onEvent: (event: unknown) => void): Promise<void> {
  const res = await fetch(url, init);
  if (!res.ok || !res.body) throw new HttpError(res.status);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const push = createSseParser(onEvent);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    push(value);
  }
}
