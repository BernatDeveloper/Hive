import { useEffect } from 'react'
import { socket } from '../../socket'
import { syncRoomPush } from './roomPush'

export function usePushSync(room: string) {
  useEffect(() => {
    function sync() {
      syncRoomPush(room).catch(err => console.error('[push] sync', err))
    }
    sync()
    socket.on('access-granted', sync) // tras reconectar
    return () => { socket.off('access-granted', sync) }
  }, [room])
}
