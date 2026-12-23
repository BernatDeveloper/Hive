import { Component, type ReactNode } from 'react'
import './error-boundary.css'

interface Props {
  children: ReactNode
  // Si se puede seguir usando el resto de la app, vuelve allí.
  onBack?: () => void
  onReload?: () => void
}

// Muestra un aviso en vez de la pantalla en blanco cuando algo falla al pintar.
// No captura errores de manejadores de eventos ni de código asíncrono. Para
// volver a intentarlo hay que remontarlo (cambiando su `key`) o recargar.
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const { onBack, onReload = () => window.location.reload() } = this.props
    return (
      <div className="error-boundary" role="alert">
        <h2>Algo ha fallado</h2>
        <p>{onBack ? 'Vuelve atrás o recarga la página para continuar.' : 'Recarga la página para continuar.'}</p>
        <div className="error-boundary-actions">
          {onBack && <button type="button" className="btn-ghost" onClick={onBack}>Volver</button>}
          <button type="button" className="btn-primary" onClick={onReload}>Recargar</button>
        </div>
      </div>
    )
  }
}
