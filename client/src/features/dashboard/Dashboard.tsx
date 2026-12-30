import { useEffect, useRef, useState } from 'react'
import { usePushSync } from '../push/usePushSync'
import PushPrompt from '../push/PushPrompt'
import './dashboard.css'
import { leaveRoom, switchRoom, holdWrites, clearQueue, usePresence } from '../../socket'
import type { Room, Event, List, ListItem, Note, Bookmark, RoomFile } from '../../types'
import { readableTextColor } from '../../shared/color'
import { formatRelativeTime } from '../../shared/relativeTime'
import ModuleGrid from './ModuleGrid'
import type { ModuleId } from './ModuleGrid'
import Calendar from '../calendar/Calendar'
import Lists from '../lists/Lists'
import Notes from '../notes/Notes'
import Bookmarks from '../bookmarks/Bookmarks'
import ShareLinkDialog from '../bookmarks/ShareLinkDialog'
import { findDuplicate } from '../bookmarks/bookmarkUtils'
import type { SharedLink } from '../bookmarks/shareTarget'
import RoomSettings from '../settings/RoomSettings'
import GlobalSearch from '../search/GlobalSearch'
import InviteDialog from '../invite/InviteDialog'
import { useRoomStyle } from '../settings/useRoomStyle'
import { useThemeColor } from '../../shared/useThemeColor'
import { useEvents } from '../calendar/useEvents'
import { useLists } from '../lists/useLists'
import { useNotes } from '../notes/useNotes'
import { useBookmarks } from '../bookmarks/useBookmarks'
import Expenses from '../expenses/Expenses'
import { useExpenses } from '../expenses/useExpenses'
import type { ExpenseData } from '../expenses/useExpenses'
import Menus from '../menu/Menus'
import { useMenus } from '../menu/useMenus'
import type { MenuData } from '../menu/useMenus'
import Files from '../files/Files'
import { useFiles } from '../files/useFiles'
import { useRoomLost } from './useRoomLost'
import { useUndo } from './useUndo'
import { useConnection } from '../../socket'
import UndoToast from './UndoToast'
import ErrorBoundary from '../../shared/ErrorBoundary'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

interface Props {
  room: Room
  initialEvents: Event[]
  initialLists: List[]
  initialListItems: ListItem[]
  initialNotes: Note[]
  initialBookmarks: Bookmark[]
  initialExpenses: ExpenseData
  initialMenu: MenuData
  initialFiles?: RoomFile[]
  // Enlace llegado desde "Compartir" del sistema: se ofrece guardarlo (con
  // confirmación) en cuanto se entra a la sala. `onSharedHandled` lo consume.
  sharedLink?: SharedLink | null
  onSharedHandled?: () => void
  // Aviso tocado: abre ese evento en el calendario.
  eventTarget?: { eventId: string } | null
  onEventTargetHandled?: () => void
  onLeave: (message?: string) => void
  onUpdateRoom: (room: Room) => void
}

// Avatares visibles en el header; el resto se resume en un círculo "+N".
const MAX_AVATARS = 3

const IconArrowLeft = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="19" y1="12" x2="5" y2="12"/>
    <polyline points="12 19 5 12 12 5"/>
  </svg>
)

const IconSwitch = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m7 15 5 5 5-5"/>
    <path d="m7 9 5-5 5 5"/>
  </svg>
)

const IconSettings = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3"/>
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
  </svg>
)

const IconSearch = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="8"/>
    <line x1="21" y1="21" x2="16.65" y2="16.65"/>
  </svg>
)

const IconInvite = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
    <circle cx="8.5" cy="7" r="4"/>
    <line x1="20" y1="8" x2="20" y2="14"/>
    <line x1="23" y1="11" x2="17" y2="11"/>
  </svg>
)

export default function Dashboard({ room, initialEvents, initialLists, initialListItems, initialNotes, initialBookmarks, initialExpenses, initialMenu, initialFiles, sharedLink, onSharedHandled, eventTarget, onEventTargetHandled, onLeave, onUpdateRoom }: Props) {
  const [activeModule, setActiveModule] = useState<ModuleId | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showPeople, setShowPeople] = useState(false)
  const [showInvite, setShowInvite] = useState(false)
  const peopleRef = useRef<HTMLDivElement>(null)

  // Navegación desde la búsqueda global: cada módulo consume su "pedido" en
  // un efecto y lo limpia (ver jumpToEvent/focusNoteId/focusListId).
  const [calendarJump, setCalendarJump] = useState<Event | null>(null)
  const [notesFocusId, setNotesFocusId] = useState<string | null>(null)
  const [listsFocusId, setListsFocusId] = useState<string | null>(null)
  const [bookmarksFocusId, setBookmarksFocusId] = useState<string | null>(null)

  const { colors, cssVars, surface, roomWithColors } = useRoomStyle(room, onUpdateRoom)
  // La barra de estado del móvil se funde con la cabecera de la sala.
  useThemeColor(surface)
  const presence = usePresence()
  usePushSync(room.name)
  const onlineCount = presence.filter(p => p.online).length
  const cal = useEvents(room.name, initialEvents)
  const lists = useLists(room.name, initialLists, initialListItems)
  const notes = useNotes(room.name, initialNotes)
  const bookmarks = useBookmarks(room.name, initialBookmarks)
  const expenses = useExpenses(room.name, initialExpenses)
  const menu = useMenus(room.name, initialMenu)
  const files = useFiles(room.name, initialFiles)
  const undo = useUndo(room.name)
  const online = useConnection() === 'connected'
  useRoomLost(room.name, onLeave)

  function openSearchEvent(event: Event) {
    setActiveModule('calendar')
    setCalendarJump(event)
  }
  function openSearchNote(noteId: string) {
    setActiveModule('notes')
    setNotesFocusId(noteId)
  }
  function openList(listId: string) {
    setActiveModule('lists')
    setListsFocusId(listId)
  }
  function openSearchBookmark(bookmarkId: string) {
    setActiveModule('bookmarks')
    setBookmarksFocusId(bookmarkId)
  }

  // Se aplica durante el render, como el resto de "pedidos" de navegación. Si el
  // evento ya no existe, se queda en el calendario.
  const [appliedTarget, setAppliedTarget] = useState<typeof eventTarget>(null)
  if (eventTarget && eventTarget !== appliedTarget) {
    setAppliedTarget(eventTarget)
    setActiveModule('calendar')
    setCalendarJump(cal.events.find(e => e.id === eventTarget.eventId) ?? null)
    setShowSettings(false)
    setShowSearch(false)
    setShowInvite(false)
    setShowPeople(false)
  }
  useEffect(() => {
    if (eventTarget) onEventTargetHandled?.()
  }, [eventTarget, onEventTargetHandled])

  // "Atrás" vuelve al Dashboard desde un módulo en vez de salir de la app.
  useBackLayer(activeModule !== null, BACK_LEVEL.module, () => setActiveModule(null))
  useBackLayer(showPeople, BACK_LEVEL.popover, () => setShowPeople(false))

  // Cierra el desplegable de presencia al tocar fuera o al pulsar Escape.
  useEffect(() => {
    if (!showPeople) return
    function onPointerDown(e: PointerEvent) {
      if (!peopleRef.current?.contains(e.target as Node)) setShowPeople(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setShowPeople(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [showPeople])

  const sharedDuplicate = sharedLink ? findDuplicate(bookmarks.bookmarks, sharedLink.url) : undefined

  function saveSharedLink() {
    if (!sharedLink) return
    bookmarks.createBookmark(sharedLink.url)
    setActiveModule('bookmarks') // se ve entrar la tarjeta nueva arriba
    onSharedHandled?.()
  }

  function showSharedDuplicate(id: string) {
    setActiveModule('bookmarks')
    setBookmarksFocusId(id)
    onSharedHandled?.()
  }

  function leave() {
    leaveRoom(room.name)
    clearQueue(room.name)
    holdWrites()
    onLeave()
  }

  function changeRoom() {
    holdWrites()
    switchRoom(room.name)
    onLeave()
  }

  return (
    <div className="dashboard" style={cssVars}>
      <header className="dashboard-header">
        <div className="dashboard-header-left">
          {activeModule !== null && (
            <button
              className="btn-ghost btn-back-module"
              onClick={() => setActiveModule(null)}
              aria-label="Volver al dashboard"
            >
              <IconArrowLeft />
            </button>
          )}
          <button type="button" className="dashboard-room-switch" onClick={changeRoom} aria-label={`Sala ${room.name}. Cambiar de sala`} title="Cambiar de sala">
            <span className="dashboard-room-name">{room.name}</span>
            <IconSwitch />
          </button>
        </div>

        {/* Centro del header: los miembros de la sala (columna propia de la rejilla,
            así queda centrado de verdad aunque el nombre de la sala sea largo). */}
        <div className="dashboard-header-center">
        {presence.length > 0 && (
          <div className="dashboard-presence-wrap" ref={peopleRef}>
            <button
              type="button"
              className="dashboard-presence"
              onClick={() => setShowPeople(v => !v)}
              aria-haspopup="dialog"
              aria-expanded={showPeople}
              aria-label={`Miembros de la sala: ${presence.length}, ${onlineCount} en línea`}
            >
              {presence.slice(0, MAX_AVATARS).map((p, i) => (
                <span
                  key={i}
                  className={`dashboard-presence-avatar${p.online ? ' is-online' : ' is-offline'}`}
                  // El primero encima: así el punto verde (abajo a la
                  // derecha) no lo tapa el avatar siguiente.
                  style={{ background: p.color, color: readableTextColor(p.color), zIndex: MAX_AVATARS - i }}
                >
                  {p.name.charAt(0)}
                </span>
              ))}
              {presence.length > MAX_AVATARS && (
                <span className="dashboard-presence-avatar dashboard-presence-more">+{presence.length - MAX_AVATARS}</span>
              )}
            </button>

            {showPeople && (
              <div className="dashboard-presence-popover" role="dialog" aria-label="Miembros de la sala">
                <p className="dashboard-presence-popover-title">
                  Miembros · {presence.length}
                  <span className="dashboard-presence-popover-online">{onlineCount} en línea</span>
                </p>
                {presence.map((p, i) => (
                  <div key={i} className={`dashboard-presence-popover-item${p.online ? '' : ' is-offline'}`}>
                    <span
                      className={`dashboard-presence-avatar dashboard-presence-avatar--list${p.online ? ' is-online' : ''}`}
                      style={{ background: p.color, color: readableTextColor(p.color) }}
                    >
                      {p.name.charAt(0)}
                    </span>
                    <span className="dashboard-presence-popover-name">{p.name}</span>
                    <span className={`dashboard-presence-status${p.online ? ' is-online' : ''}`}>
                      {p.online ? 'En línea' : p.last_seen_at ? `Visto ${formatRelativeTime(p.last_seen_at)}` : 'Desconectado'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </div>

        <div className="dashboard-header-right">
          <button className="btn-ghost btn-icon" onClick={() => setShowInvite(true)} aria-label="Invitar">
            <IconInvite />
          </button>
          <button className="btn-ghost btn-icon" onClick={() => setShowSearch(true)} aria-label="Buscar">
            <IconSearch />
          </button>
          <button className="btn-ghost btn-icon" onClick={() => setShowSettings(true)} aria-label="Ajustes">
            <IconSettings />
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        {/* Un fallo al pintar un módulo no se lleva el resto de la sala. */}
        <ErrorBoundary key={activeModule ?? 'grid'} onBack={activeModule === null ? undefined : () => setActiveModule(null)}>
          {activeModule === null && <ModuleGrid onSelect={setActiveModule} hidden={[...(menu.menus ? [] : ['menu' as const]), ...(files.files ? [] : ['files' as const])]} notice={!showSettings && <PushPrompt room={room.name} />} />}
          {activeModule === 'calendar' && (
            <Calendar
              lists={lists.lists}
              listItems={lists.listItems}
              onOpenList={openList}
              events={cal.events}
              primaryColor={colors.primary_color ?? '#3B82F6'}
              conflict={cal.conflict}
              onCreateEvent={cal.createEvent}
              onUpdateEvent={cal.updateEvent}
              onDeleteEvent={(id, scope) => { cal.deleteEvent(id, scope).then(undo.offer) }}
              onDismissConflict={cal.dismissConflict}
              jumpToEvent={calendarJump}
              onJumpHandled={() => setCalendarJump(null)}
            />
          )}
          {activeModule === 'lists' && (
            <Lists
              lists={lists.lists}
              listItems={lists.listItems}
              onCreateList={lists.createList}
              onUpdateListTitle={lists.updateListTitle}
              onDeleteList={(id) => { lists.deleteList(id).then(undo.offer) }}
              onCloneList={lists.cloneList}
              onCreateItem={lists.createItem}
              onToggleItem={lists.toggleItem}
              onUpdateItemText={lists.updateItemText}
              onSetItemDue={lists.setItemDue}
              onDeleteItem={(id) => { lists.deleteItem(id).then(undo.offer) }}
              onClearCompleted={(listId) => { lists.clearCompleted(listId).then(undo.offer) }}
              onReorderItems={lists.reorderItems}
              onReorderLists={lists.reorderLists}
              focusListId={listsFocusId}
              onFocusHandled={() => setListsFocusId(null)}
            />
          )}
          {activeModule === 'notes' && (
            <Notes
              notes={notes.notes}
              onCreateNote={notes.createNote}
              saver={notes.saver}
              onDeleteNote={(id) => { notes.deleteNote(id).then(undo.offer) }}
              onTogglePin={notes.togglePin}
              onReorderNotes={notes.reorderNotes}
              focusNoteId={notesFocusId}
              onFocusHandled={() => setNotesFocusId(null)}
            />
          )}
          {activeModule === 'bookmarks' && (
            <Bookmarks
              bookmarks={bookmarks.bookmarks}
              error={bookmarks.error}
              onClearError={bookmarks.clearError}
              onCreate={bookmarks.createBookmark}
              onUpdate={bookmarks.updateBookmark}
              onRefreshPreview={bookmarks.refreshPreview}
              onDelete={(id) => { bookmarks.deleteBookmark(id).then(undo.offer) }}
              onRenameTag={bookmarks.renameTag}
              onReorder={bookmarks.reorderBookmarks}
              onDeleteTag={(tag) => { bookmarks.deleteTag(tag).then(undo.offer) }}
              focusBookmarkId={bookmarksFocusId}
              onFocusHandled={() => setBookmarksFocusId(null)}
            />
          )}
          {activeModule === 'menu' && menu.menus && (
            <Menus
              menus={menu.menus}
              meals={menu.meals}
              activeId={menu.activeId}
              error={menu.error}
              onClearError={menu.clearError}
              online={online}
              lists={lists.lists}
              onAddItem={lists.addItemConfirmed}
              onCreate={menu.createMenu}
              onUpdate={menu.updateMenu}
              onDuplicate={menu.duplicateMenu}
              onDelete={(id) => { menu.deleteMenu(id).then(undo.offer) }}
              onActivate={menu.setActive}
              onSetMeal={menu.setMeal}
            />
          )}
          {activeModule === 'files' && files.files && (
            <Files
              files={files.files}
              progress={files.progress}
              errors={files.errors}
              online={online}
              onClearErrors={files.clearErrors}
              onUpload={files.upload}
              onLoad={files.load}
              onDownload={files.download}
              onDelete={(id) => { files.deleteFile(id).then(undo.offer) }}
              onRename={files.renameFile}
            />
          )}
          {activeModule === 'expenses' && (
            <Expenses
              room={room.name}
              expenses={expenses.expenses}
              people={expenses.people}
              accounts={expenses.accounts}
              recurrences={expenses.recurrences}
              onUpdateRecurrence={expenses.updateRecurrence}
              onDeleteRecurrence={(id) => { expenses.deleteRecurrence(id).then(undo.offer) }}
              roomMembers={presence}
              onCreateAccount={expenses.createAccount}
              onUpdateAccount={expenses.updateAccount}
              onDeleteAccount={(id) => { expenses.deleteAccount(id).then(undo.offer) }}
              error={expenses.error}
              onClearError={expenses.clearError}
              onCreate={expenses.createExpense}
              onUpdate={expenses.updateExpense}
              onDelete={(id) => { expenses.deleteExpense(id).then(undo.offer) }}
              onAddPerson={expenses.addPerson}
              onUpdatePerson={expenses.updatePerson}
              onDeletePerson={expenses.personDelete ? expenses.deletePerson : undefined}
            />
          )}
        </ErrorBoundary>
      </main>

      {undo.toast && (
        <UndoToast label={undo.toast.label} message={undo.toast.message} onUndo={undo.undo} onDismiss={undo.dismiss} />
      )}

      {showSettings && (
        <RoomSettings room={roomWithColors} events={cal.events} onClose={() => setShowSettings(false)} onLeave={leave} onSwitch={changeRoom} />
      )}

      {showInvite && <InviteDialog room={room.name} onClose={() => setShowInvite(false)} />}

      {sharedLink && (
        <ShareLinkDialog
          link={sharedLink}
          duplicate={sharedDuplicate}
          onSave={saveSharedLink}
          onShowExisting={() => sharedDuplicate && showSharedDuplicate(sharedDuplicate.id)}
          onCancel={() => onSharedHandled?.()}
        />
      )}

      {showSearch && (
        <GlobalSearch
          events={cal.events}
          notes={notes.notes}
          lists={lists.lists}
          listItems={lists.listItems}
          bookmarks={bookmarks.bookmarks}
          onOpenEvent={openSearchEvent}
          onOpenNote={openSearchNote}
          onOpenList={openList}
          onOpenBookmark={openSearchBookmark}
          onClose={() => setShowSearch(false)}
        />
      )}
    </div>
  )
}
