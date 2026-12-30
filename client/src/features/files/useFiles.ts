import { useEffect, useRef, useState } from 'react'
import { socket, emitWrite, emitWriteAck, getSessionToken, SERVER_URL } from '../../socket'
import type { RoomFile, UndoOffer } from '../../types'
import { getIdentity } from '../identity/identity'
import { checkFile, errorMessage } from './files'

export interface UploadProgress {
  name: string
  percent: number
  index: number   // 1-based
  total: number
}

const upsert = (files: RoomFile[], file: RoomFile) =>
  files.some(f => f.id === file.id) ? files : [...files, file]

function authHeaders(room: string): Record<string, string> {
  return { 'X-Room': encodeURIComponent(room), Authorization: `Bearer ${getSessionToken(room) ?? ''}` }
}

function errorCode(body: string): string | undefined {
  try { return JSON.parse(body).error } catch { return undefined }
}

// `initial` ausente = servidor anterior a los ficheros: el módulo no se ofrece.
export function useFiles(room: string, initial: RoomFile[] | undefined) {
  const [files, setFiles] = useState(initial)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const busy = useRef(false)
  const current = useRef<XMLHttpRequest | null>(null)
  const left = useRef(false)

  useEffect(() => {
    left.current = false
    function onCreated(file: RoomFile) { setFiles(prev => upsert(prev ?? [], file)) }
    function onDeleted(id: string) { setFiles(prev => prev?.filter(f => f.id !== id)) }
    function onUpdated(file: RoomFile) { setFiles(prev => prev?.map(f => f.id === file.id ? file : f)) }
    function onError(payload: { message: string }) { setErrors([payload.message]) }
    function onGranted(payload: { files?: RoomFile[] }) { setFiles(payload.files) }

    socket.on('file-created', onCreated)
    socket.on('file-deleted', onDeleted)
    socket.on('file-updated', onUpdated)
    socket.on('file-error', onError)
    socket.on('access-granted', onGranted)
    return () => {
      socket.off('file-created', onCreated)
      socket.off('file-deleted', onDeleted)
      socket.off('file-updated', onUpdated)
      socket.off('file-error', onError)
      socket.off('access-granted', onGranted)
      // Al salir de la sala se corta lo que se estuviera subiendo.
      left.current = true
      current.current?.abort()
    }
  }, [])

  // XMLHttpRequest y no fetch: es lo que informa del progreso de una subida.
  function send(file: File, onProgress: (percent: number) => void): Promise<string | null> {
    return new Promise(resolve => {
      const xhr = new XMLHttpRequest()
      current.current = xhr
      const identity = getIdentity(room)
      xhr.open('POST', `${SERVER_URL}/files`)
      const headers = {
        ...authHeaders(room),
        'X-File-Name': encodeURIComponent(file.name),
        'X-Editor-Name': encodeURIComponent(identity.name),
        'X-Editor-Color': identity.color,
      }
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
      xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)) }
      xhr.onload = () => {
        if (xhr.status !== 201) return resolve(errorCode(xhr.responseText) ?? 'unknown')
        setFiles(prev => upsert(prev ?? [], JSON.parse(xhr.responseText)))
        resolve(null)
      }
      xhr.onerror = xhr.onabort = () => resolve('network')
      xhr.send(file)
    })
  }

  // De uno en uno; los que fallan no detienen al resto.
  async function upload(selected: File[]) {
    if (busy.current || selected.length === 0) return
    busy.current = true
    setErrors([])
    for (const [i, file] of selected.entries()) {
      if (left.current) break
      const step = { name: file.name, index: i + 1, total: selected.length }
      setProgress({ ...step, percent: 0 })
      const code = checkFile(file) ?? await send(file, percent => setProgress({ ...step, percent }))
      if (code) setErrors(prev => [...prev, `${file.name}: ${errorMessage(code)}`])
    }
    setProgress(null)
    busy.current = false
  }

  // El token va en una cabecera, así que no vale un enlace ni un <img> directo:
  // el contenido se trae a memoria. Falla con un mensaje para mostrar.
  async function load(file: RoomFile): Promise<Blob> {
    let res: Response
    try {
      res = await fetch(`${SERVER_URL}/files/${file.id}`, { headers: authHeaders(room) })
      if (res.ok) return await res.blob()
    } catch {
      throw new Error(errorMessage(undefined))
    }
    throw new Error(errorMessage(errorCode(await res.text())))
  }

  async function download(file: RoomFile) {
    setErrors([])
    try {
      const url = URL.createObjectURL(await load(file))
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.click()
      // Algunos navegadores empiezan a leer el blob después del clic.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      setErrors([`${file.name}: ${(err as Error).message}`])
    }
  }

  return {
    files,
    progress,
    errors,
    clearErrors: () => setErrors([]),
    upload,
    load,
    download,
    renameFile: (id: string, name: string) => {
      setFiles(prev => prev?.map(f => f.id === id ? { ...f, name } : f))
      emitWrite('rename-file', { room, id, name })
    },
    deleteFile: (id: string): Promise<UndoOffer> => emitWriteAck<UndoOffer>('delete-file', { room, id }, {}),
  }
}
