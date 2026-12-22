import { useEffect } from 'react'
import { socket, forgetRoom, rejoinRoom, isCredentialsRejection, hasNewerCredentials, holdWrites, clearQueue } from '../../socket'

const RETRY_MS = 15_000
// Margen para que la pestaña que cambia la contraseña guarde su token nuevo: el
// aviso a las demás sale del servidor antes que su respuesta.
const REVOKED_GRACE_MS = 2_000

// `access-denied` al re-`join-room` de una reconexión. Si las credenciales ya no
// valen (sala limpiada por inactividad o contraseña cambiada) se vuelve a la
// pantalla de entrada. Si es pasajero (límite de intentos, servidor ocupado) se
// sigue en la sala y se reintenta; las escrituras quedan en cola mientras tanto.
//
// `access-revoked` llega al cambiar otro la contraseña: se sale de la sala, salvo
// que el cambio se hiciera en otra pestaña de este mismo dispositivo.
export function useRoomLost(roomName: string, onLeave: (message?: string) => void) {
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    const cancelRetry = () => clearTimeout(retry)

    function onDenied(_message: unknown, details?: unknown) {
      cancelRetry()
      if (!isCredentialsRejection(details)) {
        retry = setTimeout(rejoinRoom, RETRY_MS)
        return
      }
      lose('La sala ya no está disponible. Puede que se haya eliminado por inactividad o que la contraseña haya cambiado.')
    }

    function lose(message: string) {
      clearQueue(roomName)
      forgetRoom(roomName)
      onLeave(message)
    }

    function onRevoked({ name }: { name: string }) {
      if (name !== roomName) return
      cancelRetry()
      holdWrites()
      retry = setTimeout(() => {
        if (hasNewerCredentials()) rejoinRoom()
        else lose('La contraseña de la sala ha cambiado. Entra con la nueva.')
      }, REVOKED_GRACE_MS)
    }

    socket.on('access-denied', onDenied)
    socket.on('access-revoked', onRevoked)
    socket.on('access-granted', cancelRetry)
    socket.on('disconnect', cancelRetry)
    return () => {
      cancelRetry()
      socket.off('access-denied', onDenied)
      socket.off('access-revoked', onRevoked)
      socket.off('access-granted', cancelRetry)
      socket.off('disconnect', cancelRetry)
    }
  }, [roomName, onLeave])
}
