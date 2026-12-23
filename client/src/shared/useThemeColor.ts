import { useEffect } from 'react'

// Color que el navegador usa para la barra de estado del móvil (y para el gesto
// de recargar). Al desmontar se devuelve el que había.
export function useThemeColor(color: string) {
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    if (!meta) return
    const previous = meta.getAttribute('content')
    meta.setAttribute('content', color)
    return () => {
      if (previous !== null) meta.setAttribute('content', previous)
    }
  }, [color])
}
