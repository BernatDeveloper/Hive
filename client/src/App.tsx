import { useCallback, useEffect, useState } from 'react'
import './app.css'
import './features/auth/auth.css'
import RoomEntry from './features/auth/RoomEntry'
import Dashboard from './features/dashboard/Dashboard'
import { ConnectionBanner, socket, rememberRoom, forgetRoom, clearQueue, getStoredRoom, getStoredRooms, getLastRoom, awaitAuthResponse, buildJoinPayload, isCredentialsRejection } from './socket'
import { useServiceWorkerUpdate } from './pwa'
import type { Room, Event, List, ListItem, Note, Bookmark, Expense, ExpenseAccount, ExpenseRecurrence, ExpensePerson } from './types'
import type { ExpenseData } from './features/expenses/useExpenses'
import { parseShareParams } from './features/bookmarks/shareTarget'
import type { SharedLink } from './features/bookmarks/shareTarget'
import { parseInviteHash } from './features/invite/inviteLink'

interface AccessGranted {
  room: Room
  events: Event[]
  lists: List[]
  listItems: ListItem[]
  notes: Note[]
  bookmarks: Bookmark[]
  expenses?: Expense[]
  expensePeople?: ExpensePerson[]
  expenseAccounts?: ExpenseAccount[]
  expenseRecurrences?: ExpenseRecurrence[]
  expensePersonDelete?: boolean
  session_token?: string
}

export default function App() {
  const [room, setRoom] = useState<Room | null>(null)
  const { ready: updateReady, apply: applyUpdate } = useServiceWorkerUpdate()
  const [initialEvents, setInitialEvents] = useState<Event[]>([])
  const [initialLists, setInitialLists] = useState<List[]>([])
  const [initialListItems, setInitialListItems] = useState<ListItem[]>([])
  const [initialNotes, setInitialNotes] = useState<Note[]>([])
  const [initialBookmarks, setInitialBookmarks] = useState<Bookmark[]>([])
  const [initialExpenses, setInitialExpenses] = useState<ExpenseData>({ expenses: [], people: [] })
  const [entryNotice, setEntryNotice] = useState<string | null>(null)
  // Enlace que llega desde "Compartir" del sistema (Web Share Target: el
  // manifest abre la app en `/?title=…&text=…&url=…`). Se lee UNA vez al
  // montar y sobrevive a la pantalla de entrada: si hace falta entrar a la
  // sala, el Dashboard lo recibe después y pide confirmar antes de guardar.
  const [sharedLink, setSharedLink] = useState<SharedLink | null>(() => parseShareParams(window.location.search))
  // Sala de un enlace de invitación (`/#room=…`): abre "Unirse" con el nombre
  // puesto. Se olvida al entrar, para que salir de la sala no lo reabra.
  const [invitedRoom, setInvitedRoom] = useState(() => parseInviteHash(window.location.hash))
  // La sala que se abre sola (leída UNA vez, al montar): la de la invitación
  // si ya está guardada; si no, la última usada. 'checking' solo dura lo que
  // tarda la respuesta del servidor. Con un enlace compartido y varias salas,
  // no se entra: hay que elegir dónde guardarlo.
  const [chooseForLink] = useState(() => sharedLink !== null && getStoredRooms().length > 1)
  const [storedRoom] = useState(() => {
    if (invitedRoom) return getStoredRoom(invitedRoom)
    return chooseForLink ? null : getLastRoom()
  })
  const [checkingStoredRoom, setCheckingStoredRoom] = useState(() => storedRoom !== null)

  // Quita los parámetros de la URL: si no, recargar la página volvería a
  // ofrecer guardar el mismo enlace.
  useEffect(() => {
    if (parseShareParams(window.location.search)) {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    }
  }, [])

  // Quita la invitación de la URL una vez leída. Y si llega otra con la app ya
  // abierta, cambiar el hash no recarga la página: hay que hacerlo a mano.
  useEffect(() => {
    function clearInvite() {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    function onHashChange() {
      if (parseInviteHash(window.location.hash)) window.location.reload()
    }
    if (parseInviteHash(window.location.hash)) clearInvite()
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const handleSharedHandled = useCallback(() => setSharedLink(null), [])

  // Identidad estable: Dashboard la usa como dependencia de un listener de
  // socket persistente y no debe re-registrarse en cada render.
  const handleLeave = useCallback((message?: string) => {
    setRoom(null)
    setEntryNotice(message ?? null)
  }, [])

  useEffect(() => {
    if (!storedRoom) return

    const cancel = awaitAuthResponse({
      'access-granted': (payload) => {
        const p = payload as AccessGranted
        rememberRoom(storedRoom, p.session_token)
        setInvitedRoom(null)
        setRoom(p.room)
        setInitialEvents(p.events)
        setInitialLists(p.lists)
        setInitialListItems(p.listItems)
        setInitialNotes(p.notes)
        setInitialBookmarks(p.bookmarks)
        setInitialExpenses({ expenses: p.expenses ?? [], people: p.expensePeople ?? [], accounts: p.expenseAccounts, recurrences: p.expenseRecurrences, personDelete: p.expensePersonDelete })
        setCheckingStoredRoom(false)
      },
      'access-denied': (msg, details) => {
        if (isCredentialsRejection(details)) {
          forgetRoom(storedRoom.name)
          clearQueue(storedRoom.name)
        }
        setEntryNotice(typeof msg === 'string' ? msg : null)
        setCheckingStoredRoom(false)
      },
    }, () => {
      // Sin respuesta de red: puede ser un corte temporal, no una sala
      // inválida — se deja la sala guardada intacta y simplemente se
      // muestra la pantalla de entrada normal (el usuario puede reintentar).
      setCheckingStoredRoom(false)
    })
    socket.emit('join-room', buildJoinPayload(storedRoom))
    return cancel
  }, [storedRoom])

  if (checkingStoredRoom) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <p className="auth-subtitle-hero">Entrando a tu sala…</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <ConnectionBanner />
      {updateReady && (
        <div className="update-banner" role="status">
          <span>Hay una versión nueva de la app.</span>
          <button className="btn-primary" onClick={applyUpdate}>Recargar</button>
        </div>
      )}
      {!room ? (
        <RoomEntry
          notice={entryNotice ?? (!sharedLink ? null : chooseForLink
            ? 'Elige la sala donde guardar el enlace que has compartido.'
            : 'Entra en tu sala para guardar el enlace que has compartido.')}
          noticeTone={entryNotice ? 'error' : 'info'}
          invitedRoom={invitedRoom}
          onEnter={(r, ev, lists, listItems, notes, bookmarks, expenseData) => {
            setEntryNotice(null)
            setInvitedRoom(null)
            setRoom(r)
            setInitialEvents(ev)
            setInitialLists(lists)
            setInitialListItems(listItems)
            setInitialNotes(notes)
            setInitialBookmarks(bookmarks)
            setInitialExpenses(expenseData)
          }}
        />
      ) : (
        <Dashboard
          room={room}
          initialEvents={initialEvents}
          initialLists={initialLists}
          initialListItems={initialListItems}
          initialNotes={initialNotes}
          initialBookmarks={initialBookmarks}
          initialExpenses={initialExpenses}
          sharedLink={sharedLink}
          onSharedHandled={handleSharedHandled}
          onLeave={handleLeave}
          onUpdateRoom={setRoom}
        />
      )}
    </>
  )
}
