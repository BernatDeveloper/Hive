import { useEffect, useRef, useState } from 'react'
import './auth.css'
import { socket, rememberRoom, forgetRoom, getStoredRoom, awaitAuthResponse, buildJoinPayload, isCredentialsRejection } from '../../socket'
import type { Room, Event, List, ListItem, Note, Bookmark } from '../../types'
import HomeScreen from './HomeScreen'
import CreateRoomForm from './CreateRoomForm'
import JoinRoomForm from './JoinRoomForm'
import IdentityForm from '../identity/IdentityForm'
import { hasIdentity, setGlobalIdentity } from '../identity/identity'
import type { Identity } from '../identity/identity'

interface Props {
  onEnter: (room: Room, events: Event[], lists: List[], listItems: ListItem[], notes: Note[], bookmarks: Bookmark[]) => void
  notice?: string | null
  noticeTone?: 'error' | 'info'
  // Sala de un enlace de invitación: se entra directo a "Unirse".
  invitedRoom?: string | null
}

type Mode = 'home' | 'identity' | 'create' | 'join'

interface AccessGranted {
  room: Room
  events: Event[]
  lists: List[]
  listItems: ListItem[]
  notes: Note[]
  bookmarks: Bookmark[]
  session_token?: string
}

export default function RoomEntry({ onEnter, notice, noticeTone, invitedRoom }: Props) {
  const [mode, setMode] = useState<Mode>(() => {
    if (!invitedRoom) return 'home'
    return hasIdentity() ? 'join' : 'identity'
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const cancelRef = useRef<(() => void) | null>(null)
  // A qué pantalla ir tras dar de alta la identidad (solo se pregunta la
  // primera vez, antes de crear o unirse a una sala).
  const pendingModeRef = useRef<'create' | 'join'>(invitedRoom ? 'join' : 'create')

  // Al desmontar (o cambiar de pantalla) se abortan los listeners pendientes.
  useEffect(() => () => cancelRef.current?.(), [])

  function goTo(m: Mode) {
    cancelRef.current?.()
    setError('')
    setLoading(false)
    if ((m === 'create' || m === 'join') && !hasIdentity()) {
      pendingModeRef.current = m
      setMode('identity')
      return
    }
    setMode(m)
  }

  function finishIdentity(identity: Identity) {
    setGlobalIdentity(identity)
    setMode(pendingModeRef.current)
  }

  function fail(msg: string) {
    setLoading(false)
    setError(msg)
  }

  function enter(name: string, password: string, payload: AccessGranted) {
    rememberRoom({ name, password }, payload.session_token)
    onEnter(payload.room, payload.events, payload.lists, payload.listItems, payload.notes, payload.bookmarks)
  }

  function handleCreate(name: string, password: string) {
    setLoading(true)
    setError('')

    cancelRef.current = awaitAuthResponse({
      'room-created': () => {
        // Segunda ronda: unirse a la sala recién creada (timeout propio).
        cancelRef.current = awaitAuthResponse({
          'access-granted': (payload) => enter(name, password, payload as AccessGranted),
          'access-denied': (msg) => fail(msg as string),
        }, fail)
        socket.emit('join-room', buildJoinPayload({ name, password }))
      },
      'room-error': (msg) => fail(msg as string),
    }, fail)
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    socket.emit('create-room', { name, password, timezone })
  }

  function handleJoin(name: string, password: string) {
    setLoading(true)
    setError('')

    cancelRef.current = awaitAuthResponse({
      'access-granted': (payload) => enter(name, password, payload as AccessGranted),
      'access-denied': (msg, details) => {
        // Solo se olvida la sala que acaba de fallar: equivocarse de contraseña
        // al llegar por una invitación no debe borrar otra sala recordada.
        if (isCredentialsRejection(details) && getStoredRoom()?.name === name) forgetRoom()
        fail(msg as string)
      },
    }, fail)
    socket.emit('join-room', buildJoinPayload({ name, password }))
  }

  if (mode === 'home') {
    return <HomeScreen onCreate={() => goTo('create')} onJoin={() => goTo('join')} notice={notice} noticeTone={noticeTone} />
  }

  if (mode === 'identity') {
    return <IdentityForm onDone={finishIdentity} />
  }

  if (mode === 'create') {
    return (
      <CreateRoomForm
        onBack={() => goTo('home')}
        onSubmit={handleCreate}
        error={error}
        loading={loading}
      />
    )
  }

  return (
    <JoinRoomForm
      initialName={invitedRoom ?? ''}
      onBack={() => goTo('home')}
      onSubmit={handleJoin}
      error={error}
      loading={loading}
    />
  )
}
