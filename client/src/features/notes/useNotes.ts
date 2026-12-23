import { useEffect, useState } from 'react'
import { socket, emitWrite, emitWriteAck } from '../../socket'
import type { Note, UndoOffer } from '../../types'
import { getIdentity } from '../identity/identity'
import { applyOrder, applyPositions } from '../../shared/order'
import { createNoteSaver, type SaveResult } from './noteSaver'

// Estado del módulo de notas. Las notas nuevas se añaden al principio.
// Refresca la lista entera desde `access-granted` (reconexión).
export function useNotes(room: string, initial: Note[]) {
  const [notes, setNotes] = useState<Note[]>(initial)
  // Guarda con control de versión optimista: el servidor responde por ack si la
  // versión base sigue vigente. Sin conexión se encola y resuelve `timeout`.
  const [saver] = useState(() => createNoteSaver((id, title, body, updatedAt) => {
    const identity = getIdentity(room)
    return emitWriteAck<SaveResult>('update-note', {
      room, note: { id, title, body, updated_at: updatedAt, editor_name: identity.name, editor_color: identity.color },
    }, { status: 'timeout' })
  }))

  useEffect(() => {
    function onNoteCreated(note: Note) { setNotes(prev => prev.some(n => n.id === note.id) ? prev : [note, ...prev]) }
    function onNoteUpdated(note: Note) { saver.observe(note); setNotes(prev => prev.map(n => n.id === note.id ? note : n)) }
    function onNoteDeleted(id: string) { setNotes(prev => prev.filter(n => n.id !== id)) }
    function onNotesReordered({ positions }: { positions: { id: string; position: number }[] }) {
      setNotes(prev => applyPositions(prev, positions))
    }
    function onGranted(payload: { notes: Note[] }) {
      payload.notes.forEach(saver.observe)
      setNotes(payload.notes)
    }

    socket.on('note-created', onNoteCreated)
    socket.on('note-updated', onNoteUpdated)
    socket.on('note-deleted', onNoteDeleted)
    socket.on('notes-reordered', onNotesReordered)
    socket.on('access-granted', onGranted)
    return () => {
      socket.off('note-created', onNoteCreated)
      socket.off('note-updated', onNoteUpdated)
      socket.off('note-deleted', onNoteDeleted)
      socket.off('notes-reordered', onNotesReordered)
      socket.off('access-granted', onGranted)
    }
  }, [saver])

  return {
    notes,
    saver,
    createNote: () => {
      const identity = getIdentity(room)
      emitWrite('create-note', { room, title: 'Sin título', editor_name: identity.name, editor_color: identity.color })
    },
    reorderNotes: (ids: string[]) => {
      setNotes(prev => applyOrder(prev, ids))
      emitWrite('reorder-notes', { room, ids })
    },
    deleteNote: (id: string): Promise<UndoOffer> => emitWriteAck<UndoOffer>('delete-note', { room, id }, {}),
    togglePin: (id: string, pinned: boolean) => emitWrite('toggle-note-pin', { room, id, pinned }),
  }
}
