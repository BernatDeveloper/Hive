import { useEffect } from 'react'
import { socket, forgetRoom, rejoinRoom, isCredentialsRejection } from '../../socket'

const RETRY_MS = 15_000

// `access-denied` al re-`join-room` de una reconexión. Si las credenciales ya no
// valen (sala limpiada por inactividad o contraseña cambiada) se vuelve a la
// pantalla de entrada. Si es pasajero (límite de intentos, servidor ocupado) se
// sigue en la sala y se reintenta; las escrituras quedan en cola mientras tanto.
export function useRoomLost(onLeave: (message?: string) => void) {
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined
    const cancelRetry = () => clearTimeout(retry)

    function onDenied(_message: unknown, details?: unknown) {
      cancelRetry()
      if (!isCredentialsRejection(details)) {
        retry = setTimeout(rejoinRoom, RETRY_MS)
        return
      }
      forgetRoom()
      onLeave('La sala ya no está disponible. Puede que se haya eliminado por inactividad o que la contraseña haya cambiado.')
    }

    socket.on('access-denied', onDenied)
    socket.on('access-granted', cancelRetry)
    socket.on('disconnect', cancelRetry)
    return () => {
      cancelRetry()
      socket.off('access-denied', onDenied)
      socket.off('access-granted', cancelRetry)
      socket.off('disconnect', cancelRetry)
    }
  }, [onLeave])
}
