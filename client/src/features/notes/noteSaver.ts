import type { Note } from '../../types'

export interface SaveResult {
  status: 'ok' | 'conflict' | 'not-found' | 'invalid' | 'timeout'
  note?: Note
}

export interface Draft { title: string; body: string; base: string }

type Send = (id: string, title: string, body: string, base: string) => Promise<SaveResult>

// Envíos propios que se recuerdan por nota para reconocerlos cuando vuelven.
const REMEMBERED = 20

// Guardado de notas. Vive en useNotes (no en el componente) para que salir del
// módulo no pierda lo que está a medias:
//  - un solo guardado en vuelo por nota; el siguiente sale sobre la versión
//    que devuelva el anterior (si no, chocaría consigo mismo);
//  - lo no confirmado queda como borrador;
//  - un envío sin respuesta (cola offline, red lenta) se reconoce como propio
//    cuando su contenido vuelve en `note-updated`.
export function createNoteSaver(send: Send) {
  const drafts = new Map<string, Draft>()
  const running = new Map<string, Promise<SaveResult>>()
  const sent = new Map<string, Draft[]>()
  // versión sobre la que se escribió → versión que produjo esa escritura
  const next = new Map<string, string>()

  function resolve(id: string, version: string): string {
    let current = version
    const seen = new Set<string>()
    while (!seen.has(current)) {
      seen.add(current)
      const following = next.get(`${id}:${current}`)
      if (following === undefined) break
      current = following
    }
    return current
  }

  function link(id: string, from: string, to: string) {
    if (from !== to) next.set(`${id}:${from}`, to)
  }

  async function run(id: string): Promise<SaveResult> {
    let result: SaveResult = { status: 'ok' }
    let draft = drafts.get(id)
    while (draft) {
      const base = resolve(id, draft.base)
      sent.set(id, [...(sent.get(id) ?? []), { ...draft, base }].slice(-REMEMBERED))
      result = await send(id, draft.title, draft.body, base)
      const newer: Draft | undefined = drafts.get(id) === draft ? undefined : drafts.get(id)
      if (result.status === 'ok' && result.note) {
        link(id, base, result.note.updated_at)
        if (!newer) drafts.delete(id)
      } else if (result.status === 'conflict') {
        // Si entretanto ha vuelto una escritura propia, se reintenta sobre ella.
        if (resolve(id, base) !== base) { draft = drafts.get(id); continue }
        return result
      } else if (result.status === 'not-found') {
        drafts.delete(id)
        return result
      }
      draft = newer
    }
    return result
  }

  return {
    resolve,
    draft: (id: string) => drafts.get(id),

    save(id: string, title: string, body: string, base: string): Promise<SaveResult> {
      drafts.set(id, { title, body, base })
      let current = running.get(id)
      if (!current) {
        current = run(id).finally(() => running.delete(id))
        running.set(id, current)
      }
      return current
    },

    // Guarda el texto sin enviarlo (hay un conflicto sin resolver).
    keep(id: string, title: string, body: string, base: string) {
      drafts.set(id, { title, body, base })
    },

    discard(id: string) {
      drafts.delete(id)
      sent.delete(id)
    },

    observe(note: Note) {
      const same = (d: Draft) => d.title === note.title && d.body === note.body
      for (const d of sent.get(note.id) ?? []) if (same(d)) link(note.id, d.base, note.updated_at)
      const draft = drafts.get(note.id)
      if (draft && same(draft) && !running.has(note.id)) drafts.delete(note.id)
    },
  }
}

export type NoteSaver = ReturnType<typeof createNoteSaver>
