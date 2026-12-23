// Tras una excepción no capturada el estado del proceso ya no es de fiar: se
// sale con error y la plataforma lo reinicia.
export function createCrashHandler({ close, exit, log }) {
  return (err) => {
    log('uncaughtException', err)
    try { close() } catch (closeError) { log('closeDb', closeError) }
    exit(1)
  }
}
