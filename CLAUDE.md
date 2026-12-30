# Hive

App de organización colaborativa en tiempo real. Los usuarios crean salas protegidas con contraseña y comparten módulos (calendario, listas, notas, marcadores, gastos, menú semanal y ficheros).

**Marca: Hive** (antes "Calendario Compartido"; el nombre se quedó corto al crecer más allá del calendario). La interfaz sigue en español; solo la marca es en inglés. Icono: una celda de panal (hexágono) con otra rellena dentro — `client/src/shared/HiveLogo.tsx` (en la app, con `currentColor`: toma el primario de la sala) y, sobre fondo color miel (#FCC74A → #F29E12) con la marca en #2A1A00, `public/favicon.svg`, `icon-192.png`, `icon-512.png` (esquinas redondeadas) e `icon-maskable-512.png` (a sangre, marca dentro de la zona segura del 80 %), generados renderizando el SVG con Chrome sin ventana. Como la app aún no estaba desplegada, el cambio se hizo completo: base de datos `hive.db`, copias `hive-AAAA-MM-DD.db`, UID de la exportación `.ics` (`@hive`), paquete `hive-server`, carpeta del proyecto y repositorio `hive`. Las claves de `localStorage` (`identity`, `deviceId`, `rememberedRooms`, `bookmarksView`) no llevaban marca y se mantienen. Los documentos de planificación antiguos están en `docs/historial/` (escritos con el nombre anterior; no se reescriben) y la guía de notificaciones en `docs/NOTIFICACIONES.md`.

## Stack

- **client/**: React 19 + Vite + TypeScript + FullCalendar v6 + Socket.io-client
- **server/**: Node.js v22 + Express v5 + Socket.io v4 + better-sqlite3
- **pnpm** en ambos (nunca npm ni yarn)

## Comandos

```bash
# Servidor (puerto 3001)
cd server && node index.js

# Cliente (puerto 5173)
cd client && pnpm dev

# Tests del servidor (node:test, sin dependencias de test extra salvo socket.io-client)
cd server && pnpm test

# Tests del cliente (vitest — lógica pura: fechas, iCal, colores, contraseña)
cd client && pnpm test

# Tests e2e (Playwright, carpeta e2e/): servidor y cliente reales en los puertos 3101 y 5273,
# con base de datos desechable en e2e/.tmp. Requiere `pnpm install` en server, client y e2e.
cd e2e && pnpm exec playwright install chromium   # solo la primera vez
cd e2e && pnpm test                                # E2E_CHANNEL=chrome usa el Chrome instalado
```

### Nota Windows: build nativo de better-sqlite3

`server/package.json` declara `pnpm.onlyBuiltDependencies: ["better-sqlite3"]`, pero en pnpm 11 esto no basta por sí solo — `pnpm install` puede devolver `ERR_PNPM_IGNORED_BUILDS` y dejar el addon nativo sin compilar (el server falla con `Could not locate the bindings file`). Si pasa:

```bash
cd server
pnpm approve-builds   # interactivo: espacio para marcar, Enter, y luego 'y'
```

Si no hay TTY disponible (entorno no interactivo), como alternativa se puede forzar la descarga del binario precompilado directamente:
```bash
node node_modules/.pnpm/prebuild-install@*/node_modules/prebuild-install/bin.js --target node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3
```
(ejecutar dentro de `node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3`).

**Para el servidor antes de `pnpm install`/`pnpm update`.** Mientras `node index.js` está en marcha, Windows bloquea `better_sqlite3.node`: pnpm no puede reemplazar ni borrar ese paquete (`ERR_PNPM_EPERM` / "Failed to remove …better-sqlite3…"), puede quedarse colgado y deja `node_modules` a medias (sin los enlaces de primer nivel, o el paquete sin sus ficheros salvo `build/`), y el servidor ya no arranca al reiniciarlo. Si pasa: para el servidor y vuelve a ejecutar `pnpm install`. Para actualizar sin tocar `node_modules` se puede usar `pnpm update <paquetes> --lockfile-only` y aplicar el `pnpm install` después, con el servidor parado. Actualiza **solo** lo necesario (`pnpm update <paquete>`): un `pnpm update` a secas sube todo dentro de su rango, incluido `better-sqlite3`, cuyo binario nativo nuevo es lo que más guerra da en Windows.

## Arquitectura general

- Acceso por sala: nombre custom + contraseña obligatoria. Salas **nuevas**: mínimo 8 chars, validado en cliente (`CreateRoomForm` + indicador de fortaleza) y en servidor (`MIN_PASSWORD` en `sockets/validate.js`). `join-room` no re-valida longitud (salas antiguas con contraseñas cortas siguen funcionando)
- Toda la sincronización es por Socket.io (no REST para datos de app). Las únicas rutas HTTP son `GET /health` y las de subir/descargar ficheros (ver "Ficheros")
- SQLite guarda los datos en `server/hive.db`
- Limpieza automática (`server/services/cleanup.js`, `startCleanupScheduler`, al arrancar y cada 24h): salas sin **ninguna** actividad (evento/ítem/nota/marcador/gasto/menú/fichero) en más de **2 años** se eliminan; eventos cuyo `end` quedó hace más de **3 años** se borran fila a fila (nunca por `recurrence_id`, para no arrastrar instancias futuras de una serie con historial viejo)
- Backup automático (`server/services/backup.js`, `startBackupScheduler`, al arrancar y cada 24h): `VACUUM INTO` a `backups/hive-YYYY-MM-DD.db` (ruta configurable con `BACKUP_DIR`), conserva las últimas 14 copias
- Apagado ordenado: `SIGTERM`/`SIGINT` cierran `io` (que cierra el HTTP server), hacen `wal_checkpoint(TRUNCATE)` y `db.close()` (`closeDb()` en `db/index.js`) antes de salir, con un timeout de guardia de 5s. Una `uncaughtException` se registra, cierra la base de datos y sale con código 1 (`lib/crash.js`) para que la plataforma reinicie; los temporizadores deben capturar sus errores
- CORS de Socket.io (`server/config/cors.js`): fuera de producción acepta cualquier puerto de `localhost`/`127.0.0.1` **y de las IPs de red local** (192.168/16, 10/8, 172.16/12 — `isLocalDevHost`: así se prueba desde el móvil por `http://<ip-del-pc>:5173`); con `NODE_ENV=production` **solo** los orígenes de `CLIENT_ORIGIN`. `CLIENT_ORIGIN` admite varios separados por comas y se normaliza con `URL.origin` (una barra final o una ruta se ignoran; solo http/https). **Ya no se acepta cualquier `*.vercel.app`**: cualquiera puede publicar una página ahí que abriría conexiones a este servidor desde el navegador de un visitante; los dominios de Vercel (producción o previews) se listan explícitamente en `CLIENT_ORIGIN`. Si falta en producción, el servidor avisa en el log al arrancar. **CORS no protege las conexiones WebSocket** (el navegador no lo aplica a `ws://`): por eso `allowRequest` (`http/io.js`) comprueba también la cabecera `Origin` antes de crear la sesión y rechaza los orígenes no permitidos (sin cabecera `Origin` = cliente que no es un navegador: pasa, como con CORS). Un origen no permitido en HTTP simplemente no recibe cabeceras CORS (`corsOrigin` devuelve `false`, no un `Error`, que acababa en un 500 con traza en el log) Comprobador testeable: `createOriginChecker` / `parseOrigins` (`config/cors.test.js`)

## Base de datos (SQLite)

Modo **WAL** (`db/connection.js`) — mejores lecturas concurrentes; deja ficheros
`hive.db-wal` y `hive.db-shm` (gitignored). El esquema completo
(tablas + índices) vive en `db/schema.js`, con `CREATE TABLE IF NOT EXISTS` —
eso crea tablas que falten pero **no** añade columnas nuevas a una tabla que
ya existía en disco. Para eso está `db/migrations.js`: `runMigrations()`
(llamado después de `createSchema()` en `initDb()`) añade con `ALTER TABLE`
las columnas que una versión anterior del esquema no tenía, comprobando antes
con `PRAGMA table_info(<tabla>)` (`addColumnIfMissing`) — idempotente, una DB
nueva ya nace con la columna desde `createSchema()` así que no hace nada.

### Tabla `room`
| column | type | notes |
|--------|------|-------|
| name | TEXT PK | room name chosen by the user |
| password_hash | TEXT | scrypt with random salt |
| created_at | TEXT | ISO datetime |
| timezone | TEXT | zona IANA (`Intl.supportedValuesOf('timeZone')`); default `'Europe/Madrid'`. Gobierna cuándo disparan los recordatorios push — el display del calendario no cambia |

### Tabla `room_session`
| column | type | notes |
|--------|------|-------|
| token_hash | TEXT PK | SHA-256 del token; el token en claro solo lo tiene el navegador |
| room | TEXT FK→room.name | ON DELETE CASCADE |
| device_id | TEXT | nullable; una entrada con contraseña desde el mismo dispositivo sustituye la anterior |
| created_at / last_used_at | TEXT | ISO |

- Sesiones por dispositivo (`db/sessions.js`), para no guardar la contraseña en el navegador. **Sin caducidad a propósito** (no hay recuperación de contraseña): duran hasta "Salir de la sala", un cambio de contraseña o el borrado de la sala

### Tabla `room_style`
| column | type | notes |
|--------|------|-------|
| room | TEXT PK FK→room.name | ON DELETE CASCADE |
| primary_color | TEXT | hex, nullable |
| background_color | TEXT | hex, nullable |
| text_color | TEXT | hex, nullable |
| sidebar_color | TEXT | hex, nullable |

- Fila opcional: si no existe, el cliente usa los colores por defecto
- Permite añadir más propiedades de estilo sin tocar la tabla `room`
- No guarda paleta de colores de evento: esa paleta es fija y vive en el cliente (`EVENT_COLORS`, ver "Colores de evento"), no es configurable por sala

### Tabla `event`
| column | type | notes |
|--------|------|-------|
| id | TEXT PK | UUID generated on server |
| room | TEXT | room name |
| title | TEXT | |
| start | TEXT | ISO datetime (con o sin hora) |
| end | TEXT | ISO datetime |
| description | TEXT | default '' |
| color | TEXT | nullable; hex `#rrggbb`. null = hereda el `primary_color` de la sala |
| recurrence_rule | TEXT | nullable; `daily/weekly/monthly/monthly-first/monthly-last/annual` |
| recurrence_id | TEXT | nullable; UUID compartido por todas las instancias de una serie (comparten también `color`) |
| reminder_offset | INTEGER | nullable; minutos de antelación del recordatorio push |
| reminder_sent | INTEGER | 0/1; evita reenviar el mismo recordatorio |
| updated_at | TEXT | ISO con milisegundos y `Z` (`toISOString()`), estrictamente creciente (`nextTimestamp`) — testigo de versión para la concurrencia optimista del evento único, además de usarse para cleanup |
| last_editor_name | TEXT | nullable; identidad de dispositivo (Fase 9) de quien creó/editó por última vez — informativa, spoofeable |
| last_editor_color | TEXT | nullable; hex, color de esa identidad |

No existe columna `category`: se eliminó por completo (el color es el único eje de clasificación de un evento — ver "Colores de evento").

### Tabla `list`
| column | type | notes |
|--------|------|-------|
| id | TEXT PK | UUID generated on server |
| room | TEXT FK→room.name | ON DELETE CASCADE |
| title | TEXT | list name |
| position | INTEGER | orden manual en la sala; las nuevas y las clonadas al final |
| created_at | TEXT | ISO datetime |
| updated_at | TEXT | ISO datetime |
| last_editor_name / last_editor_color / edited_at | TEXT | nullable; **última modificación** de la lista o de cualquiera de sus ítems —crearla, renombrarla, clonarla, añadir/marcar/desmarcar/editar/borrar un ítem, vaciar completados—: quién (identidad de dispositivo, informativa y spoofeable) y cuándo. null = sin registro (listas anteriores a la columna y no tocadas desde entonces; el cliente muestra "Aún sin modificaciones registradas"). Añadidas con `ALTER TABLE` en `db/migrations.js` |

### Tabla `note`
| column | type | notes |
|--------|------|-------|
| id | TEXT PK | UUID generated on server |
| room | TEXT FK→room.name | ON DELETE CASCADE |
| title | TEXT | default 'Sin título' |
| body | TEXT | default '' |
| position | INTEGER | orden manual; las nuevas, y las que se fijan o desfijan, van arriba de su grupo (fijadas siempre delante). Editar no mueve la nota |
| pinned | INTEGER | 0/1, converted to boolean on read; fijar no toca `updated_at` ni pasa por concurrencia optimista (`toggle-note-pin`) |
| created_at | TEXT | ISO datetime |
| updated_at | TEXT | updated on each write, used for cleanup |
| last_editor_name | TEXT | nullable; igual que en `event` |
| last_editor_color | TEXT | nullable; igual que en `event` |

### Tabla `list_item`
| column | type | notes |
|--------|------|-------|
| id | TEXT PK | UUID generated on server |
| list_id | TEXT FK→list.id | ON DELETE CASCADE |
| room | TEXT | room name (for efficient room-level queries) |
| text | TEXT | item content |
| checked | INTEGER | 0/1, converted to boolean on read |
| position | INTEGER | orden manual dentro de la lista; los nuevos van al final. La migración numera los antiguos por creación |
| due_date | TEXT | nullable; fecha límite `YYYY-MM-DD`, sin hora ni zona. La copia de una lista no la hereda |
| created_at | TEXT | ISO datetime |
| updated_at | TEXT | ISO datetime |

### Tabla `bookmark`
| column | type | notes |
|--------|------|-------|
| id | TEXT PK | UUID generated on server |
| room | TEXT FK→room.name | ON DELETE CASCADE |
| position | INTEGER | orden manual en la sala; los nuevos arriba. Editar, favorito o visto no lo mueven |
| url | TEXT | siempre http(s), ≤2048; se normaliza (sin esquema → `https://`) |
| title | TEXT | al guardar es el dominio sin `www.` (provisional, `placeholderTitle`); la vista previa lo sustituye por el título real **solo si sigue siendo ese provisional** |
| description | TEXT | default ''; la vista previa la rellena solo si está vacía (lo que escribió una persona manda) |
| image | TEXT | nullable; URL http(s) de la imagen `og:image` (el navegador la carga directamente) |
| site_name | TEXT | nullable; `og:site_name` |
| tags | TEXT | array JSON de strings (≤10 de ≤30 chars, minúsculas, sin `#`, sin duplicados — `sanitizeTags`); en cliente es `string[]` |
| favorite | INTEGER | 0/1 → boolean |
| seen | INTEGER | 0/1 → boolean; "visto/leído" (false = pendiente) |
| preview_status | TEXT | `pending` → `done` \| `failed`. Al arrancar, los `pending` que quedaron a medias pasan a `failed` (`failStalePreviews` en `initDb`) |
| added_by_name / added_by_color | TEXT | nullable; identidad de dispositivo de quien lo guardó — informativa, spoofeable |
| created_at / updated_at | TEXT | ISO; `updated_at` cuenta como actividad para la limpieza de salas y se mueve con CUALQUIER cambio (también la vista previa o marcar favorito/visto) |
| last_editor_name / last_editor_color / edited_at | TEXT | nullable; **última edición de contenido** (título, descripción o etiquetas —incluido renombrar/borrar una etiqueta—): quién (identidad de dispositivo, informativa y spoofeable) y cuándo. null = nunca editado. **No** se actualiza al marcar favorito/visto, al cargar la vista previa ni al "guardar" sin cambios reales (`updateBookmark` compara con lo que había) — si no, cada clic en la estrella taparía quién tocó el contenido. Añadidas con `ALTER TABLE` en `db/migrations.js` (una DB con la tabla de antes las recibe sola) |

### Tabla `room_member`
| column | type | notes |
|--------|------|-------|
| room | TEXT FK→room.name | ON DELETE CASCADE; PK (room, device_id) |
| device_id | TEXT | id aleatorio del dispositivo (`getDeviceId`, cliente) — no es credencial |
| name | TEXT | último nombre de identidad visto (se actualiza al entrar y con `update-identity`) |
| color | TEXT | ídem, hex |
| last_seen_at | TEXT | ISO; al entrar, al renombrarse y al desconectarse (si no le queda otra pestaña en la sala) |

- Cada dispositivo que ha entrado alguna vez a la sala con `device_id` — permite listar también a quien no está conectado (ver "Presencia y miembros"). Un `join-room` sin `device_id` (o con formato inválido) tiene presencia en vivo pero no queda como miembro

### Gastos: `expense_person`, `expense`, `expense_share`
- `expense_person`: personas de la sala (`name`, `color?`, `archived`). No son dispositivos ni `room_member`. Solo se borra a quien no se llama como un miembro de la sala (`room_member`, sin distinguir mayúsculas), no tiene gastos, pagos ni repeticiones, no es la única de una cuenta y no está en un borrado que aún se pueda deshacer; si no, se archiva
- `expense`: `kind` (`expense` | `payment`), `description`, `amount_cents`, `paid_by`, `date` (`YYYY-MM-DD`), `split_mode` (`equal` | `exact`), `updated_at` (concurrencia optimista) y atribución
- `expense_share`: `(expense_id, person_id, share_cents)`. Céntimos enteros; la suma es el importe. Un pago tiene una sola parte: quien cobra
- `expense_account` (`name`, `closed`, `is_default`) y `expense_account_person`: cuentas que agrupan gastos (una cena, un viaje, el piso). `expense.account_id` es su cuenta y no cambia al editar. Participantes = subconjunto de las personas de la sala; no se quita a quien tiene gastos en la cuenta. Cerrada: no admite gastos nuevos, sí pagos
- Los gastos sin cuenta (anteriores, o de un cliente que no envía `account_id`) van a "General" (`is_default`): la migración mueve los existentes (`moveExpensesToDefaultAccount`) y los nuevos añaden a sus personas a esa cuenta
- Interfaz de cuentas: Gastos abre con la lista (`AccountList`: total, participantes, saldada o pendiente; cerradas aparte); `AccountModal` crea y edita (nombre, participantes, añadir persona, cerrar, eliminar; requiere conexión). Dentro de una cuenta van Gastos y Saldos, filtrados por `account_id`, que el cliente manda también al editar. Con un servidor sin cuentas (`access-granted` sin `expenseAccounts`) se ve como una sola lista. Al crear una cuenta salen ya marcados, además de las personas activas, los miembros de la sala (`roomCandidates`: por nombre, sin repetidos ni "Invitado"); se guardan como persona solo si quedan marcados. Al editar no se proponen
- Resumen (solo cliente, `Summary.tsx` + `summary.ts`): pestaña dentro de cada cuenta y en la lista de cuentas (suma de todas, cerradas incluidas). Por mes o año: total, diferencia con el periodo anterior, barra por mes (tocarla abre ese mes) y, por persona, pagado y lo que le toca. Los pagos para saldar no cuentan
- Etiquetas: `expense.tag`, una libre y opcional por gasto (así el desglose suma el total), ≤30, en minúsculas y sin `#` (`parseTag`). En `create/update-expense`, `tag` ausente conserva la que había (clientes anteriores) y `''`/`null` la quita. El campo se esconde tras "+ Etiqueta" mientras la sala no tenga ninguna; se sugieren las ya usadas y el Resumen las desglosa
- Gastos que se repiten: `expense_recurrence` (plantilla: cuenta, importe, pagador, `shares` en JSON, etiqueta, `frequency` `monthly`|`yearly`, `start_date`, `next_date`, `paused`) y `expense.recurrence_id`. `services/recurringExpenses.js` crea cada gasto al llegar su día (zona de la sala), al arrancar y cada hora (y al instante al crear o editar); avanza `next_date` en la misma transacción, así que no duplica y un gasto borrado no vuelve. Conserva el día de `start_date` (31 → último día en meses cortos). Cuenta cerrada o persona archivada o fuera de la cuenta: `paused`; al reanudar no se recupera lo saltado. Al crear, una fecha atrasada (máx. 1 año) genera los que ya tocaban. Editar o borrar no toca lo creado; borrar una cuenta se lleva sus repeticiones (deshacer las devuelve)
- Los gastos cuentan como actividad en la limpieza de salas; los generados sin tocar, no (llevan como `updated_at` el de su repetición, que solo cambia con ediciones de una persona). Interfaz en `features/expenses/` (`RecurrenceList`; `ExpenseModal` edita también la repetición)

### Menús semanales: `menu`, `menu_meal`
- `menu` (`id`, `room`, `name` ≤60, `slots` y `days` en JSON, `0` = lunes): semana sin fechas. Desactivar un día o una comida no borra sus platos. Máx. 30 por sala
- `menu_meal`: PK `(menu_id, weekday, slot)`, texto ≤200; gana la última escritura
- `room.active_menu_id`: el menú que se está siguiendo, o null

### Ficheros: `file`
- Metadatos en `file` (`id`, `room`, `name`, `mime`, `size`, `created_at`, `added_by_name/color`); el contenido en disco, en `FILES_DIR` (por defecto `files/` junto a `DB_PATH`), con el UUID como nombre. **No entran en las copias de seguridad**
- `POST /files` (cuerpo = el fichero) y `GET /files/:id` (`http/files.js`). Cabeceras: `X-Room` (URI-encoded), `Authorization: Bearer <token de sesión>`; al subir, `X-File-Name` (URI-encoded), `X-Editor-Name` (URI-encoded), `X-Editor-Color`. Exige `Content-Length`. La descarga va como adjunto y `no-store`
- Formatos (extensión y contenido deben coincidir, `services/fileType.js`): PDF, PNG, JPG, WebP, XLSX, CSV
- Límites (`LIMITS`): 10 MB por fichero, 200 MB y 500 ficheros por sala, 2 GB en total, 30 subidas/min por IP. Cuentan las subidas en curso y los borrados aún deshacibles
- Errores `{ error }`: `unauthorized` 401, `length-required` 411, `file-too-large` 413, `type-not-allowed` 415, `room-full` / `too-many-files` 409, `server-full` 507, `too-many-requests` 429
- `services/fileStore.js`: al arrancar y cada hora borra lo que no tiene fila (salas eliminadas, borrados cortados por un reinicio, temporales)
- Interfaz (`features/files/`): tarjeta de espacio usado con barra por colores según el tipo y, debajo, Docs / Imágenes / Hojas, que filtran la lista (tocar la activa o «Ver todos» quita el filtro) (suma de la lista; `MAX_ROOM_BYTES` en `files.ts` repite el límite del servidor), al subir se quita el filtro (`categoryOf`), botón flotante «Subir» con el progreso y los errores encima, nombre a 2 líneas como máximo, menú ⋯ por fila (renombrar, descargar, eliminar), lista de más nuevo a más antiguo, subida de varios ficheros de uno en uno con progreso (XHR, sigue al salir del módulo), descarga con `fetch` + blob (el token no va en la URL) y borrado con deshacer. `files.ts` repite formatos y tamaño máximo del servidor para avisar antes de subir: si cambian, cambiarlos en los dos sitios. Sin conexión no se sube ni se descarga. Sin `files` en `access-granted` (servidor anterior) el módulo no se ofrece
- Visor (`FileViewer`): imágenes, PDF y hojas de cálculo a pantalla completa, desde un blob; fondo del color de la sala y menú ⋯ (renombrar, descargar, eliminar). Zoom hasta 4× pellizcando, con doble toque, Ctrl + rueda o `+`/`-`/`0`. Deslizar (o las flechas) pasa de página y, al acabar el PDF, al fichero siguiente de la lista filtrada; no lo hace con zoom ni mientras la hoja pueda desplazarse en horizontal (`gestures.ts`, `useViewerGestures.ts`). "Atrás" y Escape cierran. `PdfView` (con `pdfjs-dist`, build `legacy`) se carga solo al abrir un PDF. El CSP no permite WebAssembly, así que va con `useWasm: false`; `pdfAssets.ts` copia al arrancar Vite las tipografías, CMaps y decodificadores a `client/public/pdfjs/` (ignorada en git). No hay selección de texto ni enlaces dentro del PDF
- Hojas de cálculo (XLSX y CSV): `SheetView` muestra una tabla de solo lectura con pestañas por hoja. La lectura va en `sheet.worker.ts` (se termina a los 15 s) con `read-excel-file/web-worker`; el CSV lo lee `sheet.ts` (UTF-8 o Windows-1252; separador `;`, `,` o tabulador). Topes: 1000 filas, 100 columnas, 500 caracteres por celda y 100 MB descomprimidos según el índice del ZIP. Se ven valores, sin formato de Excel (un 21 % sale como `0,21`); de una fórmula, el último resultado guardado

## Eventos Socket.io

| Client emits | Payload | Server responds |
|--------------|---------|-----------------|
| `create-room` | `{ name, password, timezone? }` | `room-created` / `room-error`. `timezone` = `Intl.DateTimeFormat().resolvedOptions().timeZone` del creador; si falta o es inválida, `'Europe/Madrid'` |
| `join-room` | `{ name, password, ... }` o `{ name, token, ... }`, más `editor_name?`, `editor_color?`, `device_id?` | `access-granted` / `access-denied`. Entrando **con contraseña**, `access-granted` incluye `session_token` (dos joins seguidos del mismo socket devuelven el mismo); con `token` no hay scrypt ni token nuevo, y un token no válido se rechaza con `{ reason: 'credentials' }`. `editor_name`/`editor_color` = identidad de dispositivo (Fase 9), usada para la presencia de este socket en la sala; ausente o inválida → `'Invitado'` / un hex por defecto. `device_id` (formato `[A-Za-z0-9_-]{8,64}`) lo da de alta/actualiza en `room_member`. El cliente siempre arma este payload con `buildJoinPayload` (`socket/client.ts`) |
| `create-menu` | `{ room, name, slots, days }` | `menu-created` `{ menu, meals }` (room broadcast) + **ack** `{ ok, menu? }`. El primer menú de la sala queda activo (`active-menu-updated`) |
| `update-menu` | `{ room, id, name?, slots?, days? }` | `menu-updated` (el menú, room broadcast). Solo cambia lo enviado |
| `duplicate-menu` | `{ room, id }` | `menu-created` con sus platos + **ack** `{ ok, menu? }`. La copia no queda activa |
| `delete-menu` | `{ room, id }` | `menu-deleted` `{ id }` (y `active-menu-updated` si era el activo) + ack `{ undoToken, label }`. Deshacer lo reactiva solo si no se ha elegido otro |
| `set-active-menu` | `{ room, id }` (`null` = ninguno) | `active-menu-updated` `{ activeMenuId }` |
| `set-menu-meal` | `{ room, menuId, weekday, slot, text, editor_name?, editor_color? }` | `menu-meal-updated`; `text` vacío borra: `menu-meal-deleted` `{ menu_id, weekday, slot }` |
| `change-room-password` | `{ name, currentPassword, newPassword, device_id?, pushEndpoint? }` | **ack** `{ ok: true, session_token }` o `{ ok: false, error }` (mensaje en español). Exige haber entrado en la sala **y** la contraseña actual; nueva de ≥8 y distinta; cuenta en el límite de intentos de acceso. Borra todas las sesiones de la sala (quien la cambia recibe un token nuevo) y sus suscripciones push salvo la de `pushEndpoint` (la del dispositivo que hace el cambio) y expulsa a los demás sockets (`access-revoked` `{ name }`, sin difusiones ni escritura). Un `join-room` que verificaba la contraseña antigua mientras tanto se rechaza. Cliente: `ChangePasswordDialog` (Ajustes → "Cambiar contraseña"). Con `access-revoked`, `useRoomLost` retiene las escrituras 2 s y, si otra pestaña guardó un token nuevo, vuelve a entrar; si no, vacía la cola offline, olvida la sala y sale con el aviso |
| `leave-room` | `{ name, token?, pushEndpoint? }` | ack sin datos. Borra los avisos de esa sala para `pushEndpoint` (si está dentro o el token vale). Borra la sesión de ese `token` (aunque el socket no haya entrado: quien salió sin conexión lo envía al volver). Saca el socket de la sala (sin difusiones ni permiso de escritura) y difunde `presence` al resto. Lo emite "Salir de la sala" |
| `update-room-style` | `{ name, styles }` | `style-updated` (room broadcast). Cada color es `#rrggbb` o null/ausente; si alguno no lo es, se descarta el mensaje entero. Al leer, un valor antiguo no válido sale como null |
| `update-room-timezone` | `{ name, timezone }` | `room-timezone-updated` (`{ name, timezone }`, room broadcast). Evento propio, no mezclado con `update-room-style` |
| `create-event` | `{ room, event }` (`event.timezone?`: zona IANA para generar series) | `event-created` si es evento único; `events-created` (array) si `event.recurrence_rule` genera una serie. `event.editor_name`/`event.editor_color` (opcionales) se guardan como `last_editor_name`/`last_editor_color` |
| `update-event` | `{ room, event, scope? }` (`event.series_time?`: `{ start, end, timezone }`, `HH:MM`, para `future`/`all`) | Evento único (sin `recurrence_id`): concurrencia optimista — `event.expected_updated_at` (opcional) es la versión base; si coincide → `event-updated`; si no → `event-conflict` (`{ current }`) **solo al emisor**, sin persistir; sin `expected_updated_at` → last-write-wins (compat). Instancia de serie según `scope` (siempre LWW, sin control de versión): `single` → `event-updated` (desengancha la instancia); `future` → `series-updated` (`{ events }`, subconjunto con `recurrence_id` nuevo); `all` (defecto) → `series-updated`. En todas las ramas, `event.editor_name`/`event.editor_color` actualizan `last_editor_name`/`last_editor_color` |
| `delete-event` | `{ room, id, scope? }` | evento único → `event-deleted`. Instancia de serie: `single` → `event-deleted`; `future` → `events-deleted` (`{ ids }`); `all` (defecto) → `series-deleted` (`{ recurrence_id }`). Ack `{ undoToken, label }` (ventana de deshacer) |
| `create-note` | `{ room, title, editor_name?, editor_color? }` | `note-created` (room broadcast) |
| `update-note` | `{ room, note: { id, title, body, updated_at, editor_name?, editor_color? } }` | **ack** `{ status: 'ok'\|'conflict'\|'not-found', note? }` al emisor; en `'ok'` además `note-updated` (room broadcast). `updated_at` = versión base para concurrencia optimista |
| `toggle-note-pin` | `{ room, id, pinned }` | `note-updated` (room broadcast) — fijar/desfijar arriba del todo; no toca `updated_at` ni pasa por concurrencia optimista (ver `setNotePinned`) |
| `delete-note` | `{ room, id }` | `note-deleted` (broadcast) + ack `{ undoToken, label }` |
| `create-bookmark` | `{ room, url, editor_name?, editor_color? }` | `bookmark-created` al instante (`preview_status: 'pending'`, título = dominio) y, cuando el servidor termina de leer la página, `bookmark-updated` con la tarjeta completa. URL inválida → `bookmark-error` `{ message }` solo al emisor. Máx. 30 altas+reintentos por minuto y socket |
| `update-bookmark` | `{ room, id, title?, description?, tags?, favorite?, seen?, editor_name?, editor_color? }` | `bookmark-updated` (room broadcast). Edición parcial: solo se tocan los campos presentes y con el tipo correcto; last-write-wins. Título vacío vuelve al provisional. `editor_name`/`editor_color` (identidad de dispositivo) se guardan como `last_editor_*` + `edited_at` **solo si cambia el contenido** (ver tabla `bookmark`) |
| `refresh-bookmark` | `{ room, id }` | `bookmark-updated` (`pending`) y luego otro con el resultado — reintenta la vista previa (botón "Reintentar" / "Recargar vista previa"); no pisa lo que se escribió a mano |
| `delete-bookmark` | `{ room, id }` | `bookmark-deleted` (broadcast, `id`) + ack `{ undoToken, label }` |
| `rename-bookmark-tag` | `{ room, from, to, editor_name?, editor_color? }` | `bookmarks-updated` (`{ bookmarks }`, room broadcast) con **solo los marcadores afectados**. Cambia la etiqueta en todos los de la sala, conservando el orden; si `to` ya existe en un marcador, se unen sin duplicar. `from`/`to` se sanean como al guardar (`sanitizeTags`); sin cambios, inexistente o inválido (vacío tras sanear, no string, >60 chars) → no difunde nada |
| `delete-bookmark-tag` | `{ room, tag, editor_name?, editor_color? }` | `bookmarks-updated` con los afectados + ack `{ undoToken, label: "Etiqueta «#x»" }`; si nadie la tiene, ack `{}`. Un solo token deshace todo (`kind: 'bookmark-tags'`: guarda las etiquetas **y la atribución de edición** anteriores de cada marcador; al deshacer se salta los que se borraron entretanto) |
| `create-list` | `{ room, title, editor_name?, editor_color? }` | `list-created` (room broadcast); quien la crea figura como autor de la última modificación |
| `update-list` | `{ room, id, title, editor_name?, editor_color? }` | `list-updated` (room broadcast) — renombrar, sin control de versión (last-write-wins) |
| `clone-list` | `{ room, id, editor_name?, editor_color? }` | `list-cloned` (`{ list, items }`, room broadcast) — duplica la lista con todos sus ítems, sin marcar; título `"<original> (copia)"` |
| `delete-list` | `{ room, id }` | `list-deleted` (broadcast) + ack `{ undoToken, label }` (borra en cascada los ítems; el undo los restaura) |
| `create-list-item` | `{ room, listId, text, editor_name?, editor_color? }` (ack opcional `{ ok }`) | `list-item-created` (room broadcast) y a continuación **`list-updated`** con la lista ya con su nueva atribución (`markModified` en `sockets/lists.js`; igual en las demás acciones sobre ítems) |
| `toggle-list-item` | `{ room, id, checked, editor_name?, editor_color? }` | `list-item-updated` (room broadcast) |
| `update-list-item` | `{ room, id, text, editor_name?, editor_color? }` | `list-item-updated` (room broadcast) — editar el texto; mismo evento que el toggle, el cliente solo reemplaza el ítem por id |
| `set-list-item-due` | `{ room, id, due_date, editor_name?, editor_color? }` | `list-item-updated` + `list-updated`. `due_date` = `YYYY-MM-DD` de un día que exista, o `null` para quitarla; otro valor o sin cambios no difunde nada |
| `reorder-list-items` | `{ room, listId, ids, editor_name?, editor_color? }` | `list-items-reordered` (`{ items }`: todos los de la lista con su `position`) + `list-updated`. Los ids de `ids` se reparten los huecos que ya ocupaban; los no incluidos no se mueven. Sin cambios no difunde nada. Last-write-wins |
| `delete-list-item` | `{ room, id, editor_name?, editor_color? }` | `list-item-deleted` (room broadcast) + `list-updated` + ack `{ undoToken, label }`; el tombstone guarda la atribución anterior de la lista y `undo-delete` la devuelve (con otro `list-updated`) |
| `clear-completed-items` | `{ room, listId, editor_name?, editor_color? }` | "Vaciar completados": borra de golpe los ítems ya marcados de esa lista. `list-items-deleted` (`{ ids }`, room broadcast) + ack `{ undoToken, label }` (deshace el lote entero con un token) |
| `reorder-lists` / `reorder-notes` / `reorder-bookmarks` | `{ room, ids }` | `lists-reordered` / `notes-reordered` / `bookmarks-reordered` (`{ positions: { id, position }[] }`, room broadcast). Igual que `reorder-list-items`: los ids se reparten los huecos que ocupaban (`db/order.js`). No cuenta como edición. Sin cambios no difunde nada |
| `create-expense-person` | `{ room, name, color? }` | `expense-person-created` + **ack** `{ status: 'ok', person }`. Nombre ≤40, sin repetir en la sala |
| `update-expense-person` | `{ room, id, name?, archived? }` | `expense-person-updated` + **ack**. Una archivada no entra en gastos nuevos, pero sí en pagos (para saldar) |
| `delete-expense-person` | `{ room, id }` | `expense-person-deleted` (`id`) y `expense-account-updated` de las cuentas de las que sale + **ack** `ok` / `not-found` / `invalid` (con `message`). `access-granted` lleva `expensePersonDelete: true` |
| `create-expense` | `{ room, expense: { kind?, description, amount_cents, paid_by, date, split_mode, participants \| shares, tag? }, editor_name?, editor_color? }` | `expense-created` + **ack** `{ status: 'ok', expense }`. Con `equal` llegan `participants` y las partes las calcula el servidor; con `exact`, `shares` (`{ person_id, share_cents }`) que sumen el importe. Datos no válidos → ack `{ status: 'invalid', message }` (sin ack: `expense-error`) |
| `update-expense` | `{ room, expense: { id, updated_at, …mismos campos }, editor_name?, editor_color? }` | `expense-updated` + **ack** `ok` / `conflict` (con el `expense` actual) / `not-found` / `invalid` |
| `delete-expense` | `{ room, id }` | `expense-deleted` (`id`) + ack `{ undoToken, label }` |
| `update-expense-recurrence` | `{ room, recurrence: { id, updated_at?, …campos del gasto, frequency?, next_date?, paused? } }` | `expense-recurrence-updated` + **ack** `ok` / `conflict` / `not-found` / `invalid`. Se crean con `create-expense` + `expense.repeat` (`monthly`\|`yearly`), que difunde además `expense-recurrence-created`. Solo se cambia lo que venga; `{ id, paused: true }` no valida la plantilla |
| `delete-expense-recurrence` | `{ room, id }` | `expense-recurrence-deleted` (`id`) + ack `{ undoToken, label }` |
| `create-expense-account` | `{ room, name, person_ids }` | `expense-account-created` + **ack** `{ status: 'ok', account }`. Nombre ≤60; al menos una persona no archivada |
| `update-expense-account` | `{ room, id, name?, closed?, person_ids? }` | `expense-account-updated` + **ack** `ok` / `not-found` / `invalid` |
| `delete-expense-account` | `{ room, id }` | `expense-account-deleted` (`id`; el cliente quita también sus gastos) + ack `{ undoToken, label }`. Deshacer re-emite la cuenta y sus gastos |
| `rename-file` | `{ room, id, name }` | `file-updated` (el fichero, room broadcast). La extensión no puede cambiar; sin cambios o no válido no difunde nada. Last-write-wins |
| `delete-file` | `{ room, id }` | `file-deleted` (`id`) + ack `{ undoToken, label }`; el contenido se borra del disco al caducar el deshacer. Las altas (por HTTP) difunden `file-created` |
| `undo-delete` | `{ room, token }` | re-inserta lo borrado y difunde su `*-created`; ack `{ ok, expired? }` |
| `get-presence` | `—` | `presence` (`{ people: { name, color, online, last_seen_at }[] }`) al emisor |
| `update-identity` | `{ name, identity: { name, color } }` | `presence` (room broadcast, mismo formato que `get-presence`). Refresca en vivo el nombre/color de este socket en la sala (MEJORAS-3) y, si entró con `device_id`, su fila de `room_member` — no toca `last_editor_*` de eventos/notas (esos son históricos a propósito) |
| `push-status` | `{ room, endpoint }` | **ack** `{ subscribed }`: si esta sala avisa a ese dispositivo (el interruptor de Ajustes lo consulta: la suscripción del navegador sola no lo dice) |
| `subscribe-push` / `unsubscribe-push` | `{ room, subscription }` / `{ room?, endpoint }` (sin `room`, cliente antiguo: borra la de todas las salas) | `push-subscribed` / `push-unsubscribed` / `push-error` |
| `subscribe-push-saved` | `{ subscription, rooms: [{ name, token }] }` (máx. 50; 30/h por socket) | **ack** `{ rooms }` con las que han quedado registradas. No hace falta haber entrado: prueba de acceso = token de sesión de cada sala. Las que no valen o no tienen cupo se saltan sin error |
| `import-events` | `{ room, importId, events, editor_name?, editor_color? }` (máx. 200 por mensaje, 60/min) | **ack** `{ ok, added, skipped }` o `{ ok: false, error }`; difunde `events-created`. Ver "Importar calendario" |
| `undo-import` | `{ room, importId }` | **ack** `{ ok, removed }`; difunde `events-deleted`. Sin caducidad |
| — | — | `rate-limited` (servidor → emisor, sin payload): se han descartado mensajes suyos por ir demasiado rápido (ver "Protección frente a abuso"); como mucho uno por segundo. Las cuotas y límites de acciones caras responden por el evento de error de su módulo (`event-error`, `list-error`, `note-error`, `bookmark-error`, `push-error`, `room-error`) con `{ message }` en español |

Además, el servidor difunde `presence` (`{ people: { name, color, online, last_seen_at }[] }`
— todos los miembros, conectados primero) a la sala al entrar/salir cualquier
socket (`sockets/presence.js`).

### Avisos push por sala
`push_subscription` es única por `(room, endpoint)`: un navegador tiene una sola suscripción y puede recibir avisos de varias salas (la migración rehace la tabla antigua). El cliente no llama a `PushSubscription.unsubscribe()`; el cuerpo del aviso termina en el nombre de la sala.

### Payload `access-granted`
```typescript
{
  room: { name, created_at, timezone, primary_color, background_color, text_color, sidebar_color },
  events: Event[],
  lists: List[],
  listItems: ListItem[],
  notes: Note[],
  bookmarks: Bookmark[]
  expenses: Expense[]
  expensePeople: ExpensePerson[]
  expenseAccounts: ExpenseAccount[]   // { id, room, name, closed, person_ids, created_at }
  expenseRecurrences: ExpenseRecurrence[]
  expensePersonDelete: true
  menus: Menu[]
  menuMeals: MenuMeal[]
  activeMenuId: string | null
  files: FileMeta[]   // { id, room, name, mime, size, created_at, added_by_name, added_by_color }
  session_token?: string   // solo al entrar con contraseña
}
```

## Eventos recurrentes

Al crear un evento con `recurrence_rule !== 'none'`, el servidor (`generateRecurrenceInstances` en `server/services/recurrence.js`) genera todas las instancias de golpe y `createEventsBatch` (`server/db/events.js`) las inserta en batch, compartiendo un `recurrence_id`:

| Regla | Horizonte generado |
|-------|---------------------|
| `daily` | 365 días |
| `weekly` | 104 semanas (2 años) |
| `monthly` | 36 meses, mismo día del mes (o el último, si el mes es más corto) |
| `monthly-first` | 36 meses, primer día de cada mes |
| `monthly-last` | 36 meses, último día de cada mes |
| `annual` | 10 años (29-feb → 28-feb en años no bisiestos) |

- Al editar/borrar una instancia de serie, el `EventModal` ofrece **alcance**: `single` (solo esa — la desengancha: `recurrence_id`/`recurrence_rule` → NULL), `future` (esa y las siguientes por `start` — reciben un `recurrence_id` nuevo, parte la serie) o `all` (defecto — `updateSeries`/`deleteSeries` por `recurrence_id`). Las instancias comparten `color`.
- Los eventos con hora conservan la **hora local** al cambiar el horario: el cliente manda `event.timezone` (la del dispositivo) al crear, y las fechas se calculan en esa zona (sin ella, la de la sala). Las series creadas antes no se recalculan
- Fecha: solo con alcance `single` (desengancha). Con `future`/`all` se puede cambiar la **hora** (`series_time`): cada instancia conserva su día en esa zona y acaba ese mismo día (`retimeInstance`); las de día completo no cambian y no se puede mover la serie de día
- El selector de recurrencia solo aparece al crear (no al editar un evento ya existente ni una serie)

## Importar calendario (.ics)

Ajustes → "Importar calendario (.ics)" (`ImportCalendarDialog`). El archivo se lee **en el navegador** (`features/calendar/icsImport.ts`, con `ical.js` cargado solo al importar) y al servidor llegan eventos ya resueltos.

- Las series se **expanden a eventos sueltos** con sus fechas reales (desde hace 1 año hasta 2 por delante; 10 si son anuales), con `recurrence_id` común y `recurrence_rule` NULL. La hora de pared se convierte por ocurrencia, así que respeta el cambio de horario
- Se omiten los sueltos de hace más de 3 años (la limpieza los borraría) y los cancelados. Sin color ni recordatorio
- Máximo 8.000 eventos y 10 MB por archivo; se envían en bloques (`chunkImport`)
- `event_import` (`event_id`, `room`, `source` = UID + ocurrencia, `import_id`): volver a importar no duplica (no actualiza lo cambiado en el origen) y permite deshacer una importación entera. Un UID `<id>@hive` cuyo evento sigue en la sala se omite
- Es una copia puntual: no hay sincronización con Google

## Zona horaria de sala (recordatorios)

Cada sala tiene una `timezone` IANA (`room.timezone`). **Un evento con hora se
guarda como instante UTC** (`…Z`, `buildEventDates`), así que `effectiveStart`
(`server/services/reminders.js`) usa ese instante tal cual. La zona de la sala
solo interviene cuando no hay instante: eventos de día completo (se avisa
respecto a las 09:00 de la sala) y datos antiguos sin zona. (Hasta diciembre de
2026 se reinterpretaban los dígitos UTC como hora local y los avisos salían 1-2 h
antes.)

### Envío de recordatorios
- Los eventos nuevos llevan por defecto 30 min antes (`DEFAULT_REMINDER` en `options.ts`); "Sin recordatorio" es la última opción. Los ya creados y los importados no cambian
- Tocar un aviso abre su evento. El enlace es `/#room=<sala>&event=<id>` (`reminderPayload`; lo lee `features/push/eventLink.ts`). Sin ventana de la app, `sw.js` abre una con ese enlace; con ella abierta, se lo pasa con `postMessage` (`open-url`), sin recargar. `App` cambia de sala si hace falta (solo a salas guardadas) y, con cambios sin guardar (`shared/unsaved.ts`, alimentado por `useDiscardGuard`), pregunta antes. Un evento borrado deja en el calendario
- Pasada cada 20 s. `reminderState`: `due` desde `inicio - antelación` hasta 15 min después del inicio; más tarde se descarta. El texto dice lo que falta de verdad ("Empieza en 1 h 30 min · sala")
- `deliver`: `urgency: 'high'` (sin ella Android lo aplaza en reposo), `TTL` hasta el fin de ese margen, 2 reintentos en fallos de red/429/5xx; 404/410 borra la suscripción. Cada recordatorio deja en el log cuántos envíos fueron bien
- `test-push` `{ room, endpoint }` → ack `{ ok, error? }`: aviso de prueba solo a este dispositivo (5/min por socket). Botón "Enviar aviso de prueba" en Ajustes
- **Activados por defecto** (`pushDefault` en `pushState.ts`): con el permiso ya concedido, cada sala se activa sola al entrar, salvo que se apagara en Ajustes (`localStorage['pushOffRooms']`); sin permiso, `PushPrompt` lo ofrece en la pantalla de módulos ("Ahora no" o cerrar el permiso → `pushPromptDismissed`, con la fecha: calla una semana en todas las salas). El permiso solo se pide tras un toque
- Al activar (y en cada registro posterior) `registerSavedRooms` manda `subscribe-push-saved` con las salas guardadas con token y no apagadas, para que avisen sin abrirlas
- Cliente (`features/push/`): `usePushSync` registra el dispositivo al entrar o reconectar si el permiso está concedido y la sala no está apagada. El interruptor solo se marca cuando `push-status` lo confirma
- **iPhone/iPad:** Web Push solo existe en la app añadida a la pantalla de inicio (iOS 16.4+); desde Safari, Ajustes lo explica. La app instalada tiene almacenamiento propio: hay que entrar en la sala y activar los avisos dentro de ella

- `RoomSettings` tiene un selector de zona (`Intl.supportedValuesOf('timeZone')`)
  que emite `update-room-timezone`.
- `getPendingReminderEvents` (`server/db/events.js`) hace `JOIN` con `room`
  para traer la `timezone` de cada candidato, con una ventana ±18h (más ancha
  que el propio disparo) para no descartar candidatos de borde antes de que
  `effectiveStart` los evalúe zone-aware.

## Marcadores y vista previa de enlaces

Módulo para guardar enlaces (tutoriales, productos, artículos…). Al pegar una URL el servidor crea la tarjeta **al instante** (título = dominio, `preview_status: 'pending'`, con un barrido de brillo en el cliente) y en segundo plano **descarga la página** para rellenar título, descripción, imagen y nombre del sitio desde sus etiquetas Open Graph (`server/services/linkPreview.js`, `loadPreview` en `sockets/bookmarks.js`); al terminar difunde `bookmark-updated`. Si falla (bloqueado, sin respuesta, HTTP de error) la tarjeta queda como `failed` con un botón "Reintentar".

**Seguridad (SSRF):** hacer que el servidor pida una URL elegida por un usuario es el patrón clásico de SSRF, así que `linkPreview.js`:
- solo acepta `http`/`https` sin credenciales en la URL;
- resuelve el DNS con un `lookup` propio (`guardedLookup`) que **rechaza cualquier dirección privada, loopback, link-local o reservada** (`isPrivateAddress`: 10/8, 127/8, 169.254/16 —incluye el servicio de metadatos de la nube—, 172.16/12, 192.168/16, CGNAT, multicast…, e IPv6 equivalentes, incluidas las mapeadas/NAT64/6to4 que llevan una IPv4 dentro). Se comprueba **en el momento de conectar**, así que un DNS que cambie entre la comprobación y la conexión (rebinding) no la esquiva; las IPs literales, que se saltan el `lookup`, se comprueban aparte. Si un nombre resuelve a una mezcla de públicas y privadas, se rechaza;
- sigue los redirects **a mano** (máx. 4) y cada salto vuelve a pasar por lo mismo;
- plazo total de 6 s, lee como mucho 2 MB (descomprimiendo gzip/deflate/br al vuelo) y deja de leer en cuanto ve `</head>`; solo parsea HTML (una imagen directa se usa como imagen de la tarjeta; un PDF u otro tipo = enlace válido sin metadatos);
- máx. 4 descargas simultáneas en todo el proceso (`withPreviewSlot`) y rate limit por socket.

`fetchLinkPreview(url, { allowPrivate })`: `allowPrivate` existe **solo para los tests** (servidor local); ningún handler lo pasa. YouTube y similares llevan ~700 KB de script inline antes de los meta tags, de ahí el tope de 2 MB.

**Privacidad:** la imagen (`og:image`) y el favicon (`<origen>/favicon.ico`) los carga directamente el navegador de cada miembro desde el sitio original (con `referrerPolicy="no-referrer"`), no pasan por el servidor — ese sitio ve la IP de quien abre el módulo. Aceptado a propósito para no convertir el servidor en un proxy de imágenes.

## Protección frente a abuso

Por capas. El límite de intentos de acceso solo frena que se adivinen contraseñas: **una vez dentro de una sala sigue haciendo falta protección** (quien tiene la contraseña, o un script con ella, podría inundar de escrituras o llenar el disco), y sin entrar en ninguna sala se pueden abrir conexiones o crear salas. Todos los valores viven en `server/config/limits.js` (`LIMITS`, objeto mutable a propósito: los tests lo bajan antes de arrancar el servidor). Nada de esto sustituye a la protección de la plataforma (DDoS volumétrico, TLS, WAF).

1. **Al conectar** (`allowRequest` en `http/io.js`, antes de crear la sesión; engine.io lo llama en CADA petición, incluido el long-polling de sesiones abiertas, que llevan `sid` y no cuentan como conexión nueva): origen permitido (ver CORS), IP no baneada, máx. **40 sockets abiertos por IP** y **90 conexiones nuevas por minuto y por IP** (`lib/ipGuard.js`). `maxHttpBufferSize` = 600 KB (la nota más grande son 100.000 caracteres): un mensaje mayor cierra la conexión.
2. **Por socket, antes de cualquier handler** (`sockets/guard.js`, `socket.use`): dos cubos de fichas (`lib/tokenBucket.js`) — uno para todo lo que llega, incluidos mensajes con nombres inventados (ráfaga 200, 30/s sostenido) y otro más estrecho para escrituras, es decir, todo menos `get-presence` (ráfaga 300, 10/s). Un mensaje descartado no llega al handler, el emisor recibe `rate-limited` y su IP suma una falta.
3. **Baneo temporal**: 40 faltas en un minuto (mensajes descartados o intentos de acceso por encima del límite) banean la IP **10 minutos**: se cierran sus sockets y se rechazan sus conexiones. Ojo: socket.io entrega los mensajes aceptados al handler en el siguiente ciclo y los ignora si el socket se cerró entretanto, así que lo aceptado en la misma ráfaga que provoca el baneo se pierde (correcto para una IP abusiva).
4. **Acciones caras**: `create-event` máx. 60/min por socket (cada uno puede ser una serie de 365 filas); `create-bookmark`/`refresh-bookmark` 30/min por socket (descargan una página ajena); `subscribe-push` 20/h por socket; crear salas **5 por hora y por IP** (un nombre ya cogido NO gasta cupo: se comprueba antes con `roomExists`) y un tope global de 10.000 salas.
5. **Cuotas por sala** (`db/quotas.js` + `withinQuota` en `sockets/quota.js`): 20.000 eventos, 300 listas, 10.000 ítems, 1.000 notas, 5.000 marcadores, 100 dispositivos con avisos. Una serie o una clonación que no cabe se rechaza **entera** (no se crea a medias); volver a suscribir un dispositivo que ya está no gasta cupo.
6. **Contraseñas**: `scrypt` corre en el pool de hilos de libuv, que comparte con el DNS de la vista previa de enlaces: máx. 2 a la vez y 50 en cola (`lib/concurrency.js`); con la cola llena, "El servidor está muy ocupado". **No se revela qué salas existen**: "no existe" y "contraseña incorrecta" dan el mismo mensaje (`BAD_CREDENTIALS`: "Sala o contraseña incorrectas") y, para que tampoco lo delate el tiempo de respuesta, con una sala inexistente se verifica contra un hash de relleno.
7. **HTTP** (`http/security.js`; el servidor solo expone `GET /health`): sin `X-Powered-By`, cabeceras `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`, HSTS solo en producción y detrás de HTTPS; 120 peticiones/min por IP (429 con `Retry-After`); 404 y errores en JSON genérico, sin trazas (413 `payload-too-large` para cuerpos >256 KB).
8. **IP fiable o no** (`http/ip.js`): si llega `X-Forwarded-For` y `TRUST_PROXY` no está activo, la IP es la del proxy — los límites y baneos **por IP** se desactivan (si no, un usuario castigaría a todos; el log lo avisa una vez). El límite de intentos de acceso sí sigue (y afectaría a toda la app): de ahí que `TRUST_PROXY` sea obligatorio detrás de un proxy.
   - **Destino de los avisos push** (`services/pushEndpoint.js`): el `endpoint` lo manda el cliente y el servidor le hace un POST, así que solo se aceptan los servicios push de los navegadores (FCM, Mozilla, Apple, Windows) por https y sin puerto ni usuario. Se comprueba al suscribir y otra vez al enviar (las filas antiguas que no cumplan se borran). Un navegador con otro servicio push necesita añadirlo ahí.
9. **Cliente (alojamiento estático)**: `client/vercel.json` añade CSP (`script-src 'self'`; `style-src 'unsafe-inline'` porque FullCalendar y React escriben estilos en línea; `font-src 'self' data:` porque FullCalendar incrusta su fuente de iconos como `data:` — sin eso se rompían los botones `<`/`>`, detectado probando la build bajo la CSP; `img-src https: data: blob:` por las imágenes de los marcadores y el visor de ficheros; `connect-src 'self' https: wss:`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, HSTS y caché inmutable para `/assets/`.

`access-denied` lleva un segundo argumento `{ reason: 'credentials' }` solo si la sala no existe o la contraseña es incorrecta; solo entonces el cliente olvida la sala recordada. Con límite de intentos o "servidor ocupado" la conserva y, si ya estaba dentro, reintenta cada 15 s (`useRoomLost`).

## Concurrencia optimista (eventos y notas)

**Notas** (`update-note`) y **eventos únicos** (`update-event` sin
`recurrence_id`) usan el mismo patrón, por `updated_at`:
- El cliente guarda con la versión base sobre la que empezó a editar
  (`baseRef` en `Notes.tsx`, resuelta por `features/notes/noteSaver.ts`; `event.updated_at` al abrir `EventModal`, enviado
  como `expected_updated_at`)
- El servidor (`db/notes.js` / `db/events.js`) compara esa versión con la
  actual:
  - vigente → aplica y difunde `note-updated`/`event-updated`; avanza la
    versión con `nextTimestamp` (`server/lib/time.js`, ISO ms estrictamente
    creciente — dos guardados en el mismo ms no pueden compartir testigo)
  - obsoleta → **no** aplica; notas responde por **ack** (`{ status: 'conflict', note }`)
    al emisor; eventos emiten **`event-conflict` (`{ current }`) solo al
    emisor** (no hay ack en `update-event`)
  - sin versión base → last-write-wins (compatibilidad)
- Notas: `noteSaver` (instanciado en `useNotes`, sobrevive a salir del módulo)
  mantiene un solo guardado en vuelo por nota, encadena el siguiente sobre la
  versión devuelta, guarda como borrador lo no confirmado y reconoce como
  propios los envíos sin respuesta cuando vuelven en `note-updated`. Lo
  pendiente del temporizador se envía al cambiar de nota, salir del módulo o
  esconder la app. En la cola offline, los `update-note` de una misma nota se
  funden (texto más reciente, versión base original). Ante un conflicto se
  puede "Guardar lo mío" o "Cargar la versión actual"
- Notas: un editor sin cambios sin guardar adopta en vivo las ediciones ajenas
  (lector en tiempo real). Eventos: el modal ya se cierra al guardar
  (optimista), así que el conflicto llega después — `Calendar.tsx` muestra un
  banner "Otra persona cambió «título»…" con "Ver cambios", que reabre
  `EventModal` con la versión del servidor (`Calendar.viewConflict`).
- **Alcance de eventos:** solo la rama de evento único. Las ediciones de serie
  (`single`/`future`/`all`, con `recurrence_id`) siguen en last-write-wins sin
  aviso — no llevan `expected_updated_at`.

## Identidad ligera (sin cuentas)

Nombre + color **por dispositivo**, guardados en `localStorage` (`client/src/features/identity/identity.ts`) — **sin registro, sin servidor**. Es puramente informativa y **spoofeable**: cualquiera en la sala puede ponerse el nombre que quiera. No debe usarse para construir permisos ni un "admin" real.

- `localStorage['identity']`: identidad global `{ name, color }`. `localStorage['identity:<room>']`: override opcional solo para esa sala. `getIdentity(room?)` resuelve: override de esa sala → global → un invitado con color aleatorio de emergencia.
- Alta única: `RoomEntry` intercala una pantalla (`IdentityForm`) antes del primer "Crear sala"/"Unirse a sala" si no hay identidad global aún (`hasIdentity()`); no vuelve a preguntar.
- Editable en cualquier momento desde `RoomSettings` → "Tu identidad" (nombre + `ColorPickerPopover` sobre la paleta de 8 colores + interruptor "Solo en esta sala", que decide si guarda como override de esa sala o como identidad global).
- Se adjunta como `editor_name`/`editor_color` en `join-room` (presencia) y en `create-event`/`update-event`/`create-note`/`update-note` (atribución) — ver más abajo. Servidor: nombre recortado a 40 caracteres, color validado como hex `#rrggbb`; cualquier valor ausente o con forma inválida cae a un valor por defecto (`'Invitado'` / un hex), nunca se rechaza el alta ni la escritura.
- `localStorage['deviceId']`: id aleatorio y estable del dispositivo (`getDeviceId`, generado con `crypto.getRandomValues` — no `randomUUID`, que no existe fuera de un contexto seguro, p. ej. probando desde el móvil por `http://<ip-local>`). Va como `device_id` en `join-room` para recordarlo como miembro de la sala. No es un secreto ni una credencial.

### Presencia y miembros

`server/sockets/presence.js` combina dos fuentes: la presencia en vivo, en memoria (`room → Map<socketId, {name, color, deviceId}>`, poblada en `join-room`, limpiada en `disconnecting`, actualizada por `update-identity`), y los miembros persistidos en `room_member` (todo dispositivo que entró alguna vez con `device_id`). `buildPeople` (pura, testeada aislada) arma la lista de `presence`: un dispositivo cuenta una vez aunque tenga varias pestañas (los sockets sin `deviceId` cuentan uno a uno); conectados primero (alfabético), luego el resto por `last_seen_at` descendente. **No se fusiona por nombre**: dos dispositivos con el mismo nombre (dos personas, o la misma persona en un navegador nuevo/con el almacenamiento borrado) salen como dos entradas.

El Dashboard muestra el componente (en el **centro** del header) siempre que haya al menos una persona (antes solo con 2+): hasta 3 avatares con la inicial (`readableTextColor` para el contraste; los conectados con un punto verde, los no conectados atenuados con un velo dentro del círculo — no `opacity`, que transparentaba los avatares solapados) + un círculo "+N" con el resto. Un clic abre un desplegable (`dashboard-presence-popover`, `role="dialog"`) con todos los miembros: avatar, nombre y estado — "En línea" en verde, o "Visto hace…" (`formatRelativeTime` sobre `last_seen_at`). Se cierra al tocar fuera o con Escape.

Al renombrarse en `RoomSettings`, el guardado emite `update-identity` (además de persistir en `localStorage`) para que el nuevo nombre se vea sin recargar — tanto en el propio header como en el de las demás pestañas de la sala. **Nota de diseño (Fase 9/MEJORAS-3):** `last_editor_name`/`last_editor_color` de eventos y notas son histórico a propósito (quién hizo esa edición en su momento) — `update-identity` no los toca ni debe tocarlos.

El re-join automático al reconectar (`client/src/socket/client.ts`, `socket.on('connect', ...)`) usa el mismo `buildJoinPayload` que el resto de joins, así que también manda `editor_name`/`editor_color`/`device_id` — la identidad se lee en el momento de reconectar (no cacheada junto a `currentRoom`, para no reemitir un nombre desactualizado si el usuario se renombró mientras tanto). Sin esto, tras un reinicio del servidor o un corte de red la presencia de ese socket habría vuelto a `'Invitado'`.

### Atribución ("Editado por…")

También guardan quién y cuándo, con su propia semántica: **marcadores** (`last_editor_*` + `edited_at`: solo cambios de contenido —título, descripción, etiquetas—, no favorito/visto ni la vista previa) y **listas** (`last_editor_*` + `edited_at`: cualquier cambio de la lista o de sus ítems). El saneado de la identidad (nombre ≤40 chars, color `#rrggbb`, si no `null`) vive en `server/db/editor.js` y lo comparten notas, marcadores y listas (eventos conserva el suyo).

`event`/`note` guardan `last_editor_name`/`last_editor_color` (se actualizan en cada create/update, incluidas las ramas de serie). `EventModal` (bajo el título, solo al editar) y `Notes` (en la cabecera de la nota seleccionada) muestran "Editado por **X** · hace N" usando `formatRelativeTime` (`client/src/shared/relativeTime.ts`) sobre `updated_at`.

## Colores de evento

No hay categorías ni paleta configurable por sala. Los colores de evento son una **paleta fija global**, igual en todas las salas: `EVENT_COLORS` en `client/src/features/calendar/eventColors.ts` (30 tonos — estilo pastel suave, dos intensidades (claro/medio) por cada una de 15 familias de color, ordenados por matiz; deliberadamente nada de rojo/verde/azul "de libro"). Al crear/editar un evento se elige uno de `EVENT_COLORS` o "Por defecto" (`color: null` → hereda el `primary_color` de la sala). Se usa para:
- Fondo del evento en FullCalendar (texto blanco/oscuro según contraste, `readableTextColor` en `client/src/shared/color.ts`), en vista mes y en vista día por igual (`eventDisplay="block"` — por defecto FullCalendar solo pinta de color los eventos de día completo en vista mes)
- La etiqueta del evento muestra solo el título, nunca la hora (`displayEventTime={false}` en Calendar.tsx) — en vista día la posición en la rejilla ya transmite la hora; en vista mes solo era ruido
- Selector en `EventModal` vía `ColorPickerPopover` ("Por defecto" + `EVENT_COLORS`)
- Constantes de recurrencia/recordatorio: `client/src/features/calendar/options.ts` (ex-`categories.ts`)

No existe `room_style.event_colors` (eliminado): no hay nada que gestionar en Ajustes para esto — "Colores de eventos" ya no es una sección de `RoomSettings`.

### Selector de color como desplegable (`ColorPickerPopover`)

`client/src/shared/ColorPickerPopover.tsx` — botón disparador (anillo/"donut" + nombre del color actual) que abre una lista vertical (anillo + nombre + check en el seleccionado), estilo "elige un color" de Google Calendar/Keep. El anillo (`.color-popover-dot`) es un círculo con el centro hueco (borde grueso de color, fondo = superficie), no relleno. Genérico: recibe `options: { value: string | null; name: string }[]`. Mismo componente y misma semántica (selección única, check) en los dos sitios donde se elige un color:
- `EventModal` — color del evento; opciones = `EVENT_COLORS` (paleta fija pastel, 30 colores con nombre) + "Por defecto"
- `IdentityForm` y `RoomSettings` ("Tu identidad") — color de identidad; opciones = la paleta fija `IDENTITY_COLORS` (`client/src/features/identity/identity.ts`, 16 colores vivos/saturados — tónica distinta a `EVENT_COLORS` a propósito, no pastel), con nombres de presentación en `IDENTITY_COLOR_NAMES` (p. ej. `#0071e3` → "Cobalto") — solo de presentación, no se guardan ni se usan como identificador. Ambas paletas están ordenadas por matiz (rueda de color) para que el popup se vea como una progresión de colores

## Flujo de usuario

1. Pantalla de inicio → "Crear sala" o "Unirse a sala"
2. Si es la primera vez en este dispositivo: pantalla de alta de identidad ("¿Cómo te llamamos?" — nombre + color) antes de continuar; no vuelve a aparecer
3. Crear: nombre + contraseña (mín. 8, con indicador de fortaleza) + confirmación → `create-room` → auto-join → Dashboard
4. Unirse: nombre + contraseña → `join-room` → Dashboard
   - Si el servidor no responde en 8s (o `connect_error`), el formulario muestra "No se puede conectar con el servidor…" y reactiva el botón (`awaitAuthResponse` en `socket/authFlow.ts`)
   - Al entrar con éxito (crear o unirse) la sala queda **guardada** en `localStorage['rememberedRooms']` (`{ rooms, last }`, `rememberRoom` en `socket/client.ts`) como `{ name, token }`, **sin la contraseña** (`socket/session.ts`: una contraseña antigua se usa una vez y se cambia por el token; contra un servidor que aún no da tokens se conserva). El antiguo `rememberedRoom` (una sola sala) se migra solo. Al abrir la app, `App.tsx` entra en la última usada (pantalla "Entrando a tu sala…"); si el servidor la rechaza se muestra el inicio con el motivo, y solo se olvida si el rechazo es por credenciales
   - **Salas guardadas** (`HomeScreen`): lista "Tus salas", un toque para entrar; "×" la quita (pide confirmar; emite `leave-room` con su token)
   - **Cambiar de sala** (pulsar el nombre en el header, o en Ajustes): `switchRoom()` emite `leave-room` sin token — el socket deja de recibir de esa sala, y la sesión y los avisos se conservan. **"Salir de la sala"** (`leaveRoom()`) borra sesión y avisos y la quita de la lista
   - La cola offline (`socket/queue.ts` + `queueRooms.ts`) es **por sala**: cada escritura solo se envía estando dentro de la suya, así que lo pendiente de A sale al volver a A (mientras la app siga abierta; la cola vive en memoria). Perder el acceso o salir vacía solo lo de esa sala, y descarta lo que se escriba para ella hasta volver a entrar
5. Dashboard: grid de módulos (Calendario, Listas, Notas, Marcadores, Gastos, Menú y Ficheros). Cada tarjeta tiene un asa para reordenarlos (arrastrando o con flechas arriba/abajo); el orden es **por dispositivo** y común a todas las salas (`localStorage['moduleOrder']`, `features/dashboard/moduleOrder.ts`)
   - **Menú**: lista de menús con «Qué toca hoy» (del activo y según la fecha del dispositivo; plegable) y «+ Nuevo menú» (nombre, días y comidas). Abierto un menú se ve día a día (se abre en hoy); tocar un hueco lo edita (Enter o salir guarda, Escape descarta, vacío borra) y debajo salen hasta 5 platos usados en cualquier menú. «Usar este menú», «Lista de la compra» (un ítem por línea, máx. 100, a la lista elegida con ack; lo no confirmado se queda en el texto), y en el menú «⋯» junto al título, Editar, Duplicar y Eliminar (con deshacer). Crear y duplicar requieren conexión; el resto es optimista y pasa por la cola offline
   - **Gastos**: antes de apuntar hay que añadir personas (`PeopleModal`: añadir, renombrar, archivar; requiere conexión). Lista por fecha; alta y edición en `ExpenseModal` (importe con coma o punto, pagador —preseleccionado el último usado, `localStorage['lastPayer:<room>']`—, reparto a partes iguales o por importes exactos). Conflicto de edición: aviso y "Cargar sus cambios". Borrado con deshacer. Limitación: una edición hecha sin conexión que entre en conflicto se descarta sin aviso. Pestaña **Saldos**: saldo de cada persona (calculado en el cliente, `balances.ts`; no se guarda) y pagos sugeridos para quedar a cero (como mucho n−1). "Marcar como pagado" (con confirmación; requiere conexión) crea un gasto `kind: 'payment'`, que aparece en la lista y solo se puede borrar
6. Click en módulo → abre el módulo (← Dashboard para volver; en móvil, el header muestra un menú hamburguesa con Ajustes/Salir)
7. Ajustes ⚙ → modal de colores por sala con presets claro/oscuro, **zona horaria de la sala** (gobierna los recordatorios, no el display), **tu identidad** (nombre/color de dispositivo, global o solo para esta sala) y, al final, **exportar calendario (.ics)**, "Restablecer colores" y "Salir de la sala". Los colores de evento no se configuran aquí — son una paleta fija (ver "Colores de evento")
8. Notificaciones push: si el usuario activa "Avisos en este dispositivo" (Ajustes de sala), recibe un aviso del sistema para cada evento según el recordatorio elegido en el modal, aunque la app esté cerrada — ver `docs/NOTIFICACIONES.md`
9. Miembros: el header del Dashboard (rejilla `minmax(0, 1fr) auto minmax(0, 1fr)`: nombre de sala · miembros · buscar/ajustes) muestra **en el centro** y siempre a los miembros de la sala — hasta 3 avatares (inicial + color; punto verde si está conectado, atenuado si no) y un círculo "+N" con el resto; un clic abre un desplegable con todos, cada uno con "En línea" o "Visto hace…" (ver "Presencia y miembros")
10. Tras un deploy: el SW nuevo espera; un banner "Hay una versión nueva — Recargar" (`src/pwa.ts`) lo activa (`skipWaiting` bajo demanda) y recarga
11. Calendario, vistas **mes** y **día** (sin semana), sin panel lateral. Crear un evento sin fecha concreta: botón flotante "+" (esquina inferior derecha). Exportar `.ics` con todos los eventos: fila "Exportar calendario (.ics)" en Ajustes de sala (no en el calendario — ver `features/calendar/ics.ts`, generado en cliente). Navegación estilo Google Calendar: en vista mes, un clic en cualquier parte de un día (hueco vacío o sobre un evento) cambia a la vista día de esa fecha; si ese día no tenía ningún evento, además abre de inmediato el modal de uno nuevo — si ya tenía, solo navega, y desde la vista día se toca el evento que se quiera editar. El enlace "+N más" de un día con muchos eventos lleva igual a su vista día (`moreLinkClick="day"`), en vez del popover propio de FullCalendar; en móvil ese enlace se abrevia a "···". En vista día, seleccionar un hueco de hora sigue abriendo el modal de nuevo evento como siempre. En móvil, deslizar el dedo horizontalmente sobre la rejilla cambia de mes/día (equivalente táctil de "<"/">"), con un pequeño "tirón" animado en la dirección del swipe (`.calendar-swiping-next/prev`, limpiado por `onAnimationEnd`) para que el cambio no se note instantáneo. Los días fuera del mes actual se muestran atenuados (`.fc-day-other { opacity: 0.9 }` — lo bastante tenue para notarse, lo bastante alto para seguir leyéndose), no ocultos; cada celda tiene un alto mínimo (`.fc-daygrid-day-frame`) para que la última fila (normalmente días del mes siguiente) no se comprima hasta perder el número, con scroll vertical de respaldo en `.calendar-main` si aun así no cupieran las 6 filas. Los cinco botones del header (`<`, `>`, Hoy, Mes, Día) son cuadrados y del mismo tamaño; Hoy/Mes/Día muestran un icono en vez de texto (persona / calendario / reloj, vía `mask-image` con `currentColor` — el texto real sigue en el DOM para lectores de pantalla, solo se colapsa visualmente con `font-size: 0`); `<`/`>` ya traían su propio icono de FullCalendar. El título del header es más corto en móvil (`titleFormat={ month: 'short', year: 'numeric' }` → "dic 2026" en vez de "diciembre de 2026"), porque el nombre largo del mes no cabía en una línea junto a los botones y se partía en dos descuadrando el toolbar entero. Arrastrar un evento (ratón, o mantenerlo pulsado en táctil — gesto por defecto de FullCalendar con `editable`) mueve su fecha/hora; arrastrar su borde (vista día) redimensiona la duración. Una instancia de serie se desengancha sola (`scope: 'single'`) en vez de mover la serie entera sin preguntar; un evento único manda `expected_updated_at` como cualquier edición por modal, así que un conflicto real sigue avisando con el mismo banner. **Ojo con `transition` en `.fc .fc-event` (calendar.css): nunca con `!important`.** Al soltar sin mutación válida (misma celda en vista mes, o fuera de la rejilla en vista día) FullCalendar NO dispara `eventDrop` (dispara su `_noEventDrop` interno) y devuelve el clon flotante del evento a su sitio con un `transition: top/left` inline, esperando su `transitionend` para cerrar el arrastre — sin timeout de respaldo. El clon conserva la clase `.fc-event`; un `transition: … !important` ahí pisaba la inline, `transitionend` no llegaba nunca y el calendario quedaba bloqueado (evento original oculto, clon fantasma flotando, ningún arrastre más hasta recargar). Diagnosticado reproduciéndolo en Chrome headless vía CDP. Soltar en OTRA celda en vista mes también se anima: mientras se arrastra, un clon flotante sigue al cursor y al soltar FullCalendar lo borra al instante y pinta el evento en su celda nueva (salto brusco). `handleEventDragStart` escucha el "soltar" (`pointerup`/`mouseup`/`touchend`) en fase de captura en `window` — llega antes que los listeners de FullCalendar en `document`, con el clon aún en su sitio — y guarda su posición; `handleEventDrop` (si el cambio se aceptó) busca el elemento real por `data-event-id` (puesto por `eventDidMount={tagEventEl}`) en un `requestAnimationFrame` y lo desliza desde ahí con un FLIP (`settleFrom`: `transform` + transición de `SETTLE_MS`, z-index alto en el harness mientras cruza la rejilla, y un `setTimeout` de respaldo por si `transitionend` no llega). En vista día no hace falta: la vista previa ya se dibuja en el destino, sin clon flotante. Comprobado que el eco del servidor (`event-updated`) no recrea el nodo a mitad de animación. En `commitEventChange` (que devuelve si el cambio se aceptó), una celda distinta que acaba en las mismas fechas (caso raro) no manda nada y llama a `info.revert()`, como FullCalendar espera de cualquier drop no aceptado. `fcEvents` está en `useMemo([events, primaryColor])`: el adaptador de React llama a `calendar.resetOptions()` en cada render de Calendar y FullCalendar compara `events` elemento a elemento por identidad — sin memo re-parseaba todos los eventos en cada render. `draggingEventRef` evita que el swipe de mes/día dispare navegación de más justo tras soltar en táctil; se marca ya al apoyar el dedo sobre un evento (no solo al confirmar FullCalendar que hubo arrastre), para cubrir también un arrastre fallido que acaba soltado en la misma celda. El color del evento durante el arrastre lo dan los props `eventColor`/`eventTextColor` (por defecto = primario de la sala, para el mirror de seleccionar un hueco nuevo) — un evento real manda el suyo propio y gana; antes se forzaba el primario por CSS en `.fc-event-mirror`, que FullCalendar reutiliza también para el mirror de arrastrar un evento YA coloreado en vista día, y lo pintaba mal mientras se arrastraba. El botón "Hoy" se marca como activo (misma clase `.fc-button-active` que Mes/Día) cuando el rango visible incluye la fecha de hoy — FullCalendar no lo hace solo por no ser un selector de vista; se calcula a mano en `datesSet`. Como FullCalendar además deshabilita (y atenúa) ese botón justo cuando hoy está a la vista, `.fc-today-button.fc-button-active:disabled` fuerza `opacity: 1` para que se vea igual de sólido que Mes/Día.
    Los ítems de lista pendientes con fecha límite salen como entradas de día completo (`calendar/dueEntries.ts`; clase `.fc-due`: borde y casilla, sin relleno). Son de solo lectura (ni se arrastran ni abren `EventModal`): en vista mes navegan al día —que cuenta como día con eventos— y en vista día abren su lista. No van en la exportación `.ics`
12. Al borrar evento/lista/nota/ítem: toast "«X» eliminado — Deshacer" durante 10s (`useUndo` + `UndoToast` en Dashboard). El servidor guarda una copia (`services/undo.js`, ventana de 12s) y re-inserta con `undo-delete`
13. Búsqueda global: icono 🔍 en el header del Dashboard abre `GlobalSearch`, un modal que busca por texto en eventos, notas, ítems de lista y marcadores ya cargados en el cliente (sin red). Elegir un resultado navega al módulo correspondiente y lo abre: un evento salta a su vista día y abre `EventModal`; una nota o una lista se seleccionan como si se hubiera tocado en su barra lateral; un marcador abre el módulo, limpia los filtros, se desplaza hasta su tarjeta y la resalta
14. Marcadores: arriba una barra con el campo "Pega un enlace…" (pegar un enlace válido lo guarda al instante; sin esquema se asume `https://`; un duplicado —`urlKey`: ignora esquema, `www.`, barra final y #fragmento— no se guarda, avisa "Ya tienes guardado este enlace" y resalta la tarjeta existente) y debajo **una sola fila** de controles: buscador (título, descripción, URL, sitio y etiquetas), botón **Filtros** e interruptor de vista **tarjetas / lista**. El botón Filtros (`BookmarkFilters`, popover) abre un panel con el estado (Todos / Favoritos / Pendientes, con contadores) y las etiquetas con su recuento (selección única; la etiqueta activa se suelta sola si deja de existir, salvo que acabe de renombrarse: el filtro la sigue al nombre nuevo — `lastRename` en `Bookmarks.tsx`, porque entre renombrar y recibir el eco del servidor el nombre nuevo aún no existe). Junto al título "Etiquetas" del panel hay un enlace **Gestionar** que abre `TagsModal`: lista de etiquetas con su recuento y, por fila, renombrar (en línea; si el nombre ya existe avisa "Ya existe #x: se unirán") y borrar de todos los marcadores (con toast de deshacer). Antes una etiqueta solo se editaba marcador a marcador, así que un error de escritura ("react"/"reactjs") dejaba duplicados sin arreglo; lleva un contador de filtros activos y, mientras haya alguno, aparece una fila fina de chips quitables ("Favoritos ×", "#react ×"). Antes eran tres filas de chips siempre visibles y en móvil se comían casi media pantalla; en móvil el botón se queda en el icono para dejarle el ancho al buscador. La vista elegida se recuerda en `localStorage['bookmarksView']` (`grid` por defecto).
    - **Tarjetas** (`BookmarkCard`, igual alto por fila): imagen 16:9 o, sin imagen, un degradado cuyo tono sale del dominio (`domainHue`); favicon + sitio, título de 2 líneas, descripción, etiquetas clicables, "Tester · hace 2 min" —o, si alguien lo editó, **"Editado por Beto · hace 5 min"** en lugar de quién lo guardó (`bookmarkActivity`/`activityText` en `bookmarkUtils.ts`)—. Acciones: favorito (estrella), visto (check; la tarjeta se atenúa), abrir, copiar enlace, editar y eliminar (con toast de deshacer).
    - **Lista** (`BookmarkRow`, ~64 px por fila, caben ~5 en un móvil frente a ~1,5 tarjetas): sin imagen, favicon sobre fondo tintado por dominio, título y una línea de detalle (sitio · #etiquetas · cuándo; en móvil sin el "cuándo"). Un favorito/visto se ve como una pequeña marca a la derecha. Si fue editado, la línea de detalle muestra "Editado por X · hace N" (también en móvil, donde el "hace N" de un marcador sin editar se oculta por espacio). Como no caben los botones de la tarjeta, todas las acciones van en un menú **⋯** (`BookmarkMenu`: Abrir, Copiar —la fila muestra "Enlace copiado" 1,5 s—, Favorito, Visto/Pendiente, Editar, "Reintentar vista previa" si falló, Eliminar). Tocar la fila abre el enlace. El botón ⋯ es una **columna de 44 px que ocupa todo el alto de la fila** y pegada al borde derecho (como el borrar/fijar de Notas: `.bookmark-row` es `align-items: stretch` y el disparador `height: auto`), con el fondo tintado del color primario al pasar el ratón o con el menú abierto. El menú es el mismo popover portado a `<body>` que los selectores (no lo recorta el scroll y se abre hacia arriba si no cabe).
    - Editar (`BookmarkModal`): título, descripción, etiquetas con coma/Enter —pegar «a, b» crea dos— y sugerencias de las ya usadas, "Recargar vista previa". El textarea de la descripción del modal tiene tamaño fijo (`resize: none`, 7,5 rem) y scrollea por dentro si el texto no cabe. **En escritorio el contenido va en una columna centrada de 900 px**: la barra superior (guardar, buscador, filtros, vista), el contador y la lista (`.bookmarks-scroll--list`) comparten ese ancho y se centran; la rejilla de tarjetas se queda en una columna centrada de **1240 px** (con el mínimo de 260 px por tarjeta caben **4 a lo ancho como máximo**; a 1900 px siguen siendo 4) en vez de añadir columnas. En móvil la barra superior scrollea junto con el contenido en vez de quedarse fija. Micro-animaciones: entrada escalonada, imagen que aparece con fundido, barrido de brillo mientras carga, "pop" al marcar favorito/visto/copiado y en el contador de filtros, resalte (tarjeta o fila) al llegar desde la búsqueda. `.bookmark-card` usa `animation-fill-mode: backwards` (no `both`): con `forwards`, el `transform: none` final pisaría el `translateY` del hover
15. Guardar un enlace desde **"Compartir"** del sistema (Web Share Target): en el navegador del móvil → Compartir → la app → aparece "Guardar en Marcadores". `public/manifest.webmanifest` declara `share_target` (`action: "/"`, `method: "GET"`, parámetros `title`/`text`/`url`), así que el sistema abre la app en `/?title=…&text=…&url=…`; no hace falta servidor ni ruta nueva (reutiliza `create-bookmark`). Flujo:
    - `App` lee los parámetros UNA vez al montar (`parseShareParams` en `features/bookmarks/shareTarget.ts`) y los quita de la URL (`history.replaceState`, en un efecto — no en el inicializador del estado, que StrictMode ejecuta dos veces), para que recargar no vuelva a ofrecerlo. El enlace vive en el estado de `App`, así que **sobrevive a la pantalla de entrada**: si no hay sala guardada —o hay varias y toca elegir— se muestra "Entra en tu sala para guardar el enlace que has compartido." (tono informativo, `.auth-info`, no el rojo de error — `noticeTone` en `RoomEntry`/`HomeScreen`) y, tras entrar, continúa.
    - `Dashboard` muestra `ShareLinkDialog`: **pide confirmar** (dominio, título de la página si lo mandó la app, URL) en vez de guardar a ciegas — así un enlace manipulado (`/?url=…`) no añade marcadores sin que se vea. "Guardar" → `createBookmark`, abre el módulo Marcadores (la tarjeta entra arriba con su vista previa cargando). Si el enlace **ya estaba guardado** (`findDuplicate`) no se duplica: dice "Ya lo tienes guardado" y "Ver marcador" abre el módulo y resalta la tarjeta existente.
    - `extractUrl`/`parseShareParams`: muchas apps (Chrome Android incluido) ponen el enlace dentro de `text` —a veces con más palabras— y dejan `url` vacío, así que se prueban `url`, `text` y `title` por ese orden; se recorta la puntuación que pega la frase ("…post.") pero se conservan los paréntesis que son de la URL (Wikipedia `Foo_(bar)`); solo http(s) (`normalizeUrl` rechaza `javascript:`, `file:` y credenciales); un título que es la propia URL se ignora. Una carga normal de la app (sin esos parámetros) o con parámetros ajenos no hace nada.
    - **Limitaciones de la plataforma:** solo **Android** (Chrome/Edge/Samsung Internet) con la PWA **instalada** y HTTPS; iOS Safari no soporta Web Share Target. Al desplegar este cambio, una PWA ya instalada no ve el destino nuevo hasta que el navegador actualiza su manifest (puede tardar un día) o se reinstala. Probado simulando la URL que abre el sistema; la hoja de compartir real del móvil solo se puede comprobar en un dispositivo.
16. Páginas fuera de la app: **`/privacidad`** (política de privacidad) y **404**. No hay librería de rutas: `src/routes.ts` (`resolveRoute`) decide UNA vez al arrancar en `main.tsx`, que solo importa la app (de forma dinámica) en `/` — la app crea el socket y se conecta al importarse, y estas páginas no deben abrir conexión ni intentar entrar en una sala. Se enlazan con navegación normal (pestaña nueva desde la pantalla de inicio y desde Ajustes de sala), no con `pushState`, así que el estado de la app no se mezcla con ellas. En Vercel, `vercel.json` reescribe `/privacidad` a `index.html`, y cualquier otra ruta o fichero inexistente lo sirve `public/404.html` (autocontenido, con **estado 404 real**); donde el alojamiento sirve la app para cualquier ruta (desarrollo, preview), la propia app muestra `NotFoundPage` (con `noindex`). El texto de la política describe lo que la app hace de verdad (datos, `localStorage`, vista previa de enlaces, retención, copias de seguridad): **si cambia lo que se recoge o cómo, hay que actualizarlo** y su fecha (`LAST_UPDATED` en `PrivacyPage.tsx`). El correo de contacto es `faenabernat@gmail.com` (`DEFAULT_CONTACT` en `PrivacyPage.tsx`), sobrescribible al construir con `VITE_PRIVACY_CONTACT`.
17. Invitaciones: el icono de persona con "+" del header abre `InviteDialog` (código QR del enlace, copiar enlace y, si el navegador lo permite, "Compartir"). El enlace es `<origen>/#room=<nombre>` (`features/invite/inviteLink.ts`; el QR lo genera `qrPath.ts` con `uqr` y va siempre en negro sobre blanco, sin colores de sala): **solo el nombre, nunca la contraseña**, y en el fragmento para que no llegue al servidor ni a sus logs. `App` lo lee al montar y lo quita de la URL; `RoomEntry` abre directamente "Unirse" con el nombre puesto (tras la pantalla de identidad si es la primera vez). Si esa sala ya está guardada, se entra sola; si no, al entrar se añade a la lista. Con la app ya abierta, un `hashchange` con invitación recarga la página

## Botón "atrás"

`shared/useBackLayer(active, BACK_LEVEL.x, onBack)`: cada cosa que se abre es una capa con su entrada en el historial (`backStack.ts`), y atrás cierra solo la de arriba (desplegable > diálogo > panel > módulo). Sin capas, atrás sale de la app. Escape cierra el diálogo con `useDiscardGuard` solo si su capa es la de arriba (`useBackLayer` devuelve `isTop`); no añadas listeners de Escape propios en esos paneles. **Todo panel nuevo debe registrarse**; los que usan `useDiscardGuard` ya lo hacen (con cambios, atrás pregunta). No llamar a `history.pushState` por fuera. Las pantallas de entrada (crear/unirse) no son capas

## Estructura de componentes

```
SocketProvider           # context de estado de conexión
└── App                  # + useServiceWorkerUpdate() → banner "versión nueva"; enlace llegado desde "Compartir" (Web Share Target) en estado propio, pasado al Dashboard tras entrar; si hay sala guardada, reintenta join-room sola al montar (pantalla "Entrando a tu sala…") antes de decidir RoomEntry vs Dashboard
    ├── ConnectionBanner # barra fija "Sin conexión…" cuando el socket lleva >3s sin conectar
    ├── RoomEntry        # home/identity/create/join — auth con timeout de red (awaitAuthResponse); IdentityForm si no hay identidad de dispositivo aún
    └── Dashboard        # composición: useRoomStyle/useEvents/useLists/useNotes/useBookmarks/useRoomLost/usePresence + navegación (header con los miembros de la sala + buscador 🔍)
        ├── RoomSettings # color modal con presets + zona horaria (emits update-room-style, update-room-timezone, subscribe-push)
        ├── GlobalSearch # buscador global (modal) — busca en events/notes/listItems ya cargados; onOpenEvent/onOpenNote/onOpenList navegan y abren el módulo correspondiente
        ├── Calendar     # calendar module (vistas mes/día, sin panel lateral) — recibe events + onCreate/Update/DeleteEvent por props; banner de conflicto de edición concurrente; jumpToEvent/onJumpHandled = apertura desde la búsqueda global
        │   └── EventModal   # create/edit/delete evento — color de la paleta, recurrencia, hora opcional
        ├── Lists        # lists module (sidebar + detail panel) — datos + callbacks por props; clonar lista (sidebar), anillo de progreso mini en el sidebar; focusListId/onFocusHandled = apertura desde la búsqueda global
        ├── Notes        # notes module (sidebar + editor panel, auto-save 600ms) — datos + callbacks por props; Markdown y checklist en el cuerpo, fijar nota, contador de palabras/caracteres; focusNoteId/onFocusHandled = apertura desde la búsqueda global
        └── Bookmarks    # bookmarks module (barra de guardar/filtros + rejilla de tarjetas) — datos + callbacks por props; BookmarkModal para editar; focusBookmarkId/onFocusHandled = apertura desde la búsqueda global
```

- `Calendar`, `Lists` y `Notes` son responsive: por debajo del breakpoint móvil (`useIsMobile`, 640px) muestran un solo panel a la vez (toggle sidebar ↔ detalle/calendario) en vez del layout de dos columnas de escritorio

## Sistema de colores por sala

El Dashboard calcula CSS custom properties inline a partir de los colores de la sala, derivando extras según si el fondo es oscuro o claro (`isColorDark`):
```
--primary   → primary_color     (botones, highlights, color de evento por defecto)
--bg        → background_color  (fondo principal)
--text      → text_color        (texto)
--surface   → sidebar_color     (tarjetas, header, modales)
--border    → derivado: rgba blanco/negro según luminosidad del fondo
--surface-2 → derivado: superficie secundaria (hover, inputs)
--muted     → derivado: texto secundario
--primary-rgb → derivado: "r, g, b" de `primary_color` (`hexToRgb` en `shared/color.ts`) — para componer `rgba(var(--primary-rgb), alfa)` en vez de hardcodear el azul por defecto; lo usan "hoy" en el calendario, hovers de botones, fila activa de listas/notas y el resto de brillos semitransparentes basados en el primario
--primary-text → derivado: `readableTextColor(primary_color)` — mismo criterio claro/oscuro que ya usan los eventos (`readableTextColor` por evento en Calendar.tsx), aplicado a todo lo que pinta texto/icono sobre un relleno SÓLIDO del primario: `.btn-primary`, el FAB de nuevo evento, el botón activo de vista (Mes/Día) y el círculo de "hoy" en el calendario, el check de listas marcado, el logo de la pantalla de inicio, el banner de "nueva versión" y `.fc-event-mirror` (la vista previa al arrastrar para seleccionar hora). Antes todos tenían `color: #fff` fijo — con un primario claro (p. ej. un lima) quedaba ilegible
```
Si una propiedad es null, el componente usa el valor por defecto (paleta clara: `#3B82F6` / `#F5F5F7` / `#1D1D1F` / `#FFFFFF` — azul algo más pastel/claro que el original, elegido para quedar bien tanto en superficies claras como oscuras sin perder legibilidad del texto blanco de `.btn-primary`). `RoomSettings` ofrece presets "Claro" y "Oscuro" que rellenan las 4 propiedades base de golpe (el preset "Oscuro" usa su propio azul, `#0A84FF`, ya pensado para fondos oscuros).

## Tipos TypeScript (client)

Cliente y servidor **no comparten tipos** (servidor JS ESM). `client/src/types.ts`
es la fuente; `server/test/contract.test.js` fija la forma exacta de lo que emite
el servidor y falla si deriva.

```typescript
type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'monthly-first' | 'monthly-last' | 'annual'

interface Event {
  id: string; room: string; title: string
  start: string; end: string; description: string
  color: string | null   // hex #rrggbb; null = hereda primary_color
  recurrence_rule: RecurrenceRule | null
  recurrence_id: string | null
  reminder_offset: number | null; reminder_sent: 0 | 1
  updated_at: string   // testigo de versión (concurrencia optimista, evento único)
  last_editor_name: string | null; last_editor_color: string | null   // identidad de dispositivo (Fase 9)
}

interface Room {
  name: string; created_at?: string
  primary_color: string | null; background_color: string | null
  text_color: string | null; sidebar_color: string | null
  timezone: string   // zona IANA; gobierna los recordatorios, no el display
}

interface PresencePerson {   // miembro de la sala, conectado o no
  name: string; color: string
  online: boolean; last_seen_at: string | null   // null si está conectado
}

interface List {
  id: string; room: string; title: string; created_at: string
  last_editor_name: string | null; last_editor_color: string | null
  edited_at: string | null   // última modificación de la lista o sus ítems; null = sin registro
}

interface ListItem {
  id: string; list_id: string; room: string
  text: string; checked: boolean
  position: number; due_date: string | null   // YYYY-MM-DD
}

type PreviewStatus = 'pending' | 'done' | 'failed'

interface Bookmark {
  id: string; room: string; url: string; title: string; description: string
  image: string | null; site_name: string | null
  tags: string[]; favorite: boolean
  seen: boolean   // false = pendiente
  preview_status: PreviewStatus
  added_by_name: string | null; added_by_color: string | null
  created_at: string; updated_at: string
  last_editor_name: string | null; last_editor_color: string | null
  edited_at: string | null   // última edición de contenido; null = nunca editado
}

interface Note {
  id: string; room: string; title: string
  body: string; pinned: boolean; created_at: string; updated_at: string
  last_editor_name: string | null; last_editor_color: string | null
}
```

## Convenciones

- Código en inglés (variables, socket events, function names, CSS classes)
- Texto de UI para el usuario en español
- TypeScript en el cliente, JavaScript ESM en el servidor
- Contraseñas hasheadas con `crypto.scrypt` **async** (`promisify`, Node built-in) — formato `<salt hex>:<hash hex>` (64 bytes); `createRoom`/`verifyRoomAccess` y sus handlers son `async`
- `socket.once` + cleanup manual para evitar listeners huérfanos en flujos de autenticación (`RoomEntry`); los hooks por dominio usan `socket.on` + cleanup en `useEffect`
- La instancia del socket vive en `client/src/socket/` (URL de `VITE_SOCKET_URL`, fallback `http://localhost:3001`)
- Iconos como componentes SVG inline (sin librería de iconos externa)

## Estructura de archivos (client/src)

```
features/
  auth/         RoomEntry (intercala IdentityForm antes de create/join si hace falta), HomeScreen (incluye aviso del modelo sin cuentas + retención), CreateRoomForm, JoinRoomForm + auth.css, password-strength.ts (MIN_PASSWORD=8 + heurística) + password-strength.test.ts
  identity/     identity.ts (Identity, IDENTITY_COLORS, IDENTITY_COLOR_NAMES, getIdentity/get·setGlobalIdentity/get·setRoomOverride/clearRoomOverride, getDeviceId — localStorage) + identity.test.ts (entorno jsdom vía `// @vitest-environment jsdom`), IdentityForm (alta única de nombre+color, color vía `ColorPickerPopover`)
  dashboard/    Dashboard (miembros de la sala **centrados** en el header —columna central de la rejilla— con hasta 3 avatares + "+N" y desplegable de todos y su estado al clic, centrado bajo ellos) + dashboard.css, ModuleGrid + module-grid.css (`MODULES`), moduleOrder.ts (orden de módulos por dispositivo) + moduleOrder.test.ts, useRoomLost (access-denied por credenciales → onLeave; si es pasajero, reintenta), useUndo + UndoToast (toast de deshacer borrado)
  files/        Files (lista, subida con progreso) + files.css, FileMenu, RenameForm, FileViewer, ImageView, PdfView, SheetView, sheet.ts (lectura y topes; puro) + sheet.test.ts, sheet.worker.ts, useElementWidth, useFiles (ver "Ficheros"), files.ts (validación y textos; puro) + files.test.ts, Files.test.tsx
  expenses/     Expenses (barra, lista agrupada por día) + expenses.css, ExpenseModal, PeopleModal, PaymentModal, AccountList, AccountModal, accounts.ts (resumen por cuenta; puro) + accounts.test.ts, Summary (pestaña Resumen), summary.ts (totales por periodo y persona; puro) + summary.test.ts, Balances (pestaña Saldos), balances.ts (computeBalances, suggestTransfers; puro) + balances.test.ts, useExpenses (tolera un `access-granted` sin gastos), money.ts (parseAmount, formatCents, splitEqual — misma regla que el servidor; puro) + money.test.ts
  calendar/     Calendar (vistas mes/día con FullCalendar — dayGridPlugin + timeGridPlugin; navegación mes→día estilo Google Calendar vía dateClick/eventClick/moreLinkClick="day", ver "Flujo de usuario"; sin panel lateral, botón flotante `.calendar-fab` para nuevo evento; swipe horizontal táctil = prev/next, vía onTouchStart/onTouchEnd; `jumpToEvent`/`onJumpHandled` = abrir un evento desde la búsqueda global — abrir el modal es estado derivado de la prop (durante el render), navegar la vista toca `calendarRef` (imperativo) y por eso sigue en un efecto aparte) + calendar.css (banner de conflicto de evento + atribución; `.fc-day-today .fc-daygrid-day-number` dimensionado a propósito para ocupar el mismo alto que un número normal — si no, la fila con "hoy" sale más alta que el resto), EventModal (exporta el tipo EventSavePayload = Partial<Event> & { expected_updated_at? }; muestra "Editado por…" al editar; color vía `ColorPickerPopover` + `EVENT_COLORS`; validación visual solo tras un intento de guardar fallido — `.input-error`/`.field-error` en modal.css — para título vacío y hora de fin ≤ inicio, se desactiva sola en cuanto el dato deja de ser inválido; fechas vía `DateField` (`shared/DateField.tsx`), wrapper sobre `<input type="date"/"month">` que (a) oculta el icono nativo del navegador y superpone uno propio coloreado con `var(--text)` y (b) pinta el propio texto del input transparente y superpone el valor ya formateado `dd/mm/aaaa` — el formato del `<input type="date">` nativo lo decide el locale del navegador, no `lang` del HTML ni nada en CSS, igual que con `<input type="time">` y el porqué de TimeSelect; el `<input>` real sigue ahí intacto (valor, teclado, calendario nativo), solo cambia lo que se lee), dueEntries.ts (ítems de lista pendientes con fecha, para pintarlos en el calendario; puro) + dueEntries.test.ts, eventColors.ts (paleta fija de colores de evento, ~30 tonos con nombre — ver "Colores de evento"), options.ts (recurrencia/recordatorio), useEvents (expone `conflict`/`dismissConflict`, escucha `event-conflict`, adjunta editor_name/editor_color a create/update vía getIdentity), dateUtils.ts (helpers de fecha puros: addDaysToDateStr, isoToLocalDate/Time, buildEventDates, formatLocalDate, localDateKey) + dateUtils.test.ts, ics.ts (export .ics: un VEVENT por evento, también en las series, sin RRULE; usado desde RoomSettings) + ics.test.ts, icsImport.ts (lectura de .ics, puro) + icsImport.test.ts, importApi.ts, ImportCalendarDialog.tsx
  menu/         Menus (lista, navegación y capa de «atrás») + menu.css, TodayCard, MenuDetail, MenuForm, MealCell (edición y sugerencias), ShoppingDialog, useMenus (sin `menus` en `access-granted` —servidor anterior— el módulo no se ofrece), menus.ts (etiquetas, resumen y sugerencias; puro) + menus.test.ts, Menus.test.tsx
  lists/        dueDate.ts (texto de la fecha límite —"Hoy", "Mañana", "12 ene", con año si no es el actual; vencida = día anterior a hoy y sin marcar— y filtro de valores a medio teclear; puro) + dueDate.test.ts. Cada ítem tiene un botón de calendario que abre bajo la fila un panel (`DuePanel`: `DateField`, "Quitar", "Listo"; capa de "atrás"); `setItemDue` es optimista, así que sin conexión se ve al momento
  lists/        Lists (**indicador de última modificación** bajo la cabecera de la lista: avatar + "Modificada por Ana · hace 2 min", alineado con la columna de ítems; se actualiza en vivo con `list-updated`; la línea se muestra SIEMPRE —en listas sin registro dice "Aún sin modificaciones registradas", en cursiva—, porque si no la función parecía no existir hasta el primer cambio; texto en `listActivity.ts` + `listActivity.test.ts`; `useLists` manda `editor_name`/`editor_color` en cada acción, leídos frescos con `getIdentity`; en pantallas anchas el detalle (cabecera, ítems y campo de nuevo ítem) va en una **columna centrada de 760 px** (`--lists-col`, `--lists-gutter` en `.lists-detail`): las barras de cabecera/pie siguen a todo el ancho y solo se centra su contenido; el scroll sigue a todo el ancho y se centra con padding lateral `max(0px, calc((100% - 760px) / 2))`, así su barra queda en el borde y el hover de cada ítem llena solo la columna; en móvil queda igual que antes; título de lista e ítems editables en línea — `<input>`/lápiz al pasar el ratón, Enter/perder el foco guarda, Escape descarta; botón "Vaciar" junto a "Completados · N" para borrar de golpe los ya marcados; anillo de progreso SVG en vez de "N/M" plano — también en miniatura junto a cada lista del sidebar —, check con un pequeño "pop" al marcarse, aviso breve "¡Lista completada!" al marcar el último ítem — ver nota sobre `prevDone`/ajustar estado durante el render, no en un efecto, para no disparar el aviso al re-abrir una lista ya completa; botón "Clonar" solo en el sidebar (al pasar el ratón — no en la cabecera del detalle, para no duplicar la acción) duplica la lista con sus ítems sin marcar; editar/eliminar un ítem están siempre visibles (no solo al hover — en táctil no hay hover); `focusListId`/`onFocusHandled` = abrir una lista desde la búsqueda global, aplicado durante el render en vez de en un efecto puro de sincronizar prop→estado) + lists.css, useLists
  settings/     RoomSettings (colores de sala como lista de filas `.room-color-row` — donut + nombre + hex, cada `<label>` envuelve su `<input type="color">` real (oculto visualmente, no con `display:none`, para que el navegador delegue el click en todo el área y siga abriendo el selector nativo) + selector de zona horaria vía Intl.supportedValuesOf + sección "Tu identidad" + exportar .ics, vía `../calendar/ics`; sin sección de colores de evento — paleta fija, no configurable) + room-settings.css, useRoomStyle (colors + cssVars; fusiona — no sustituye — el estado de sala al recibir style-updated/room-timezone-updated, vía un ref con el valor más reciente)
  notes/        noteSaver.ts (guardado en serie y borradores), Notes (muestra "Editado por…" en la nota seleccionada; sin buscador propio — lo cubre la búsqueda global del Dashboard; Markdown reducido en el cuerpo (`markdown.ts`, puro, línea a línea, devuelve datos y nunca HTML: `#`–`###`, `**negrita**`, `*cursiva*`, listas `-` y `1.`, casillas `- [ ]`/`- [x]`, `` `código` ``, `[texto](url)` y URL sueltas, solo http/https; tramos acotados para que una línea enorme no congele la app). Una nota con algún formato (`hasFormatting`) se muestra renderizada con `NoteView` mientras el textarea no tiene el foco; tocarla fuera de una casilla o un enlace vuelve a editar (useEffect sobre `bodyFocused`); tocar una casilla NO entra en modo edición, solo alterna esa línea (`toggleChecklistLine`, checklist.ts) y guarda como cualquier cambio; las notas sin formato siempre muestran el textarea; sobre el textarea, barra de formato (`FormatBar`: título, negrita, lista, casilla) cuya lógica pura está en `format.ts` (`applyFormat`; los de línea se quitan al repetirlos y valen para varias líneas); la barra no quita el foco al editor (`preventDefault` en `mousedown`) y el foco se controla en `.notes-editor`, para poder llegar a ella con teclado; al saltar de línea en una lista o casilla, `continueList` repite la marca (numeradas: la siguiente, sin renumerar las de debajo) y en un elemento vacío la quita —se detecta por `inputType: 'insertLineBreak'`, no por la tecla—; la vista previa del sidebar y el subtítulo en la búsqueda global usan `previewText` (markdown.ts): primeros 60 caracteres sin símbolos de formato, aunque la búsqueda sigue mirando el texto tal cual; contador "N palabras · M caracteres" bajo el cuerpo; fijar arriba del todo con `IconPin` en el sidebar (siempre visible, no solo al hover — en táctil no hay hover) vía `toggle-note-pin`, que no toca `updated_at`; orden del sidebar: fijadas primero y, en cada grupo, `position` (orden manual); `focusNoteId`/`onFocusHandled` = abrir una nota desde la búsqueda global, aplicado durante el render en vez de en un efecto puro de sincronizar prop→estado) + notes.css, useNotes (concurrencia optimista por updated_at, ack de update-note, adjunta editor_name/editor_color vía getIdentity, `togglePin`)
  bookmarks/    Bookmarks (barra de guardar + filtros + etiquetas, rejilla de `BookmarkCard`; pegar un enlace válido lo guarda al instante; duplicados vía `findDuplicate`; apertura desde la búsqueda global con `focusBookmarkId` aplicado durante el render, igual que Lists/Notes) + bookmarks.css, BookmarkModal (edición: título, descripción, etiquetas; `useSwipeToDismiss`), BookmarkFilters (botón + popover de filtros, con el enlace "Gestionar"), TagsModal (renombrar/unir/borrar etiquetas de toda la sala), BookmarkRow (fila de la vista lista) + BookmarkMenu (menú ⋯), copyText.ts (portapapeles con `execCommand` de respaldo), BookmarkIcons (SVG inline), useBookmarks (`bookmark-created/updated/deleted/error` y `bookmarks-updated` por lotes; `renameTag`/`deleteTag`, se refresca desde `access-granted`; expone `error`/`clearError`), shareTarget.ts (Web Share Target: `extractUrl`, `parseShareParams`; puro) + shareTarget.test.ts, ShareLinkDialog (confirmación al compartir), bookmarkUtils.ts (lógica pura: FILTER_LABELS, bookmarkActivity/activityText —quién y cuándo, edición o alta—, normalizeUrl, urlKey/findDuplicate, getDomain, faviconUrl, domainHue, filterBookmarks, countFilters, collectTags, cleanTag) + bookmarkUtils.test.ts. **El módulo puro NO se llama `bookmarks.ts`**: en Windows (sistema de ficheros sin distinción de mayúsculas) chocaba con `Bookmarks.tsx` y TypeScript fallaba con TS1149
  invite/       InviteDialog (enlace de invitación: QR / copiar / compartir) + invite.css, inviteLink.ts (buildInviteLink, parseInviteHash; puro) + inviteLink.test.ts, qrPath.ts (QR como path SVG; puro) + qrPath.test.ts
  search/       GlobalSearch (modal de búsqueda global — input + resultados agrupados por Eventos/Notas/Listas/Marcadores, Escape cierra) + globalSearch.css, search.ts (searchAll: filtro de texto puro, sin red, sobre events/notes/listItems/bookmarks ya cargados; insensible a mayúsculas, tope `perGroupLimit` por sección) + search.test.ts
socket/
  client.ts             el io() singleton (reconnection explícita, timeout 8s) + rememberRoom/forgetRoom (en memoria + persistidas en `localStorage`, ver getStoredRoom) + buildJoinPayload (payload único de join-room: credenciales + editor_name/editor_color + device_id, identidad leída fresca en cada llamada) + re-join al reconectar con ese mismo payload
  queue.ts              cola de escrituras offline: emitWrite / emitWriteAck encolan si no hay conexión y vacían en orden al recibir `access-granted`
  session.ts            qué se recuerda de una sala (`{name, token}` o el formato antiguo con contraseña): parseRememberedRoom, toRemembered — puro + session.test.ts
  usePendingWrites.ts   hook → nº de escrituras encoladas
  SocketProvider.tsx    context: estado de conexión ('connecting'|'connected'|'disconnected'). El estado vive en un **store a nivel de módulo** (listeners registrados al importar el archivo, `useSyncExternalStore`), no en `useState`+`useEffect`: con el efecto, React se suscribe después de pintar y si el servidor conectaba en ese hueco el evento `connect` se perdía — el estado quedaba en 'connecting' y a los 3s `ConnectionBanner` mostraba "Sin conexión" estando conectado (reproducido en ~50% de cargas con servidor local; 0/8 tras el cambio)
  useConnection.ts      hook → estado de conexión
  usePresence.ts        hook → PresencePerson[] (todos los miembros, conectados primero); pide `get-presence` al montar
  ConnectionBanner.tsx  barra fija "Sin conexión…" tras 3s de gracia (+ "N cambios sin sincronizar" si hay cola), montada en App
  authFlow.ts           awaitAuthResponse(): listeners `once` + timeout de red (8s) + connect_error, con cleanup único
  connection-context.ts / connection-banner.css / index.ts (barrel)
main.tsx        decide la página con resolveRoute: app (import dinámico de App + socket), PrivacyPage o NotFoundPage
routes.ts       resolveRoute(pathname) → app | privacy | not-found (+ routes.test.ts)
pages/          PrivacyPage, NotFoundPage + pages.css (independientes de la sala y del socket)
pwa.ts          useServiceWorkerUpdate(): registra el SW, detecta versión en espera, apply() = skipWaiting + reload
app.css         estilos del banner de actualización
shared/
  ErrorBoundary.tsx + error-boundary.css   «Algo ha fallado» en vez de pantalla en blanco si algo falla al pintar (+ ErrorBoundary.test.tsx). Dos niveles: en `Dashboard` envuelve el módulo abierto ("Volver" + "Recargar"; `key={activeModule}` lo reinicia al cambiar) y en `main.tsx` toda la app ("Recargar"). No captura errores de eventos ni asíncronos, y no avisa a nadie (no hay registro de errores del cliente)
  order.ts (orden por `position`, mover y aplicar en cliente; puro) + order.test.ts
  useDragReorder.ts + DragHandle.tsx + drag.css   arrastre desde un asa (ratón y táctil; flechas con el asa enfocada) de ítems pendientes, listas, notas (dentro de fijadas o del resto) módulos del Dashboard y marcadores (tarjetas o filas; con filtros se reordenan entre sí los visibles). La fila sigue al puntero; las filas se marcan con `data-item-id`
  useFlip.ts   las filas `[data-item-id]` que cambian de sitio se deslizan (respeta `prefers-reduced-motion`)
  modal.css     estilos base del modal (usado por EventModal y RoomSettings; `.modal-close` = botón "×" arriba a la derecha, además de tocar fuera; en móvil es una hoja inferior con `.modal-drag-handle` — ver useSwipeToDismiss)
  useSwipeToDismiss.ts   hook (móvil): deslizar hacia abajo desde cualquier punto del panel lo cierra; devuelve el ref del panel. Si algo está desplazado por encima, primero se hace scroll (el handle arrastra siempre); no actúa sobre un campo enfocado. Lo usan los 7 paneles inferiores, incluida la búsqueda global. Listeners nativos porque `touchmove` de React es pasivo
  useDiscardGuard.ts + DiscardDialog.tsx   «¿Descartar los cambios?» al cerrar con cambios sin guardar (deslizar, tocar fuera, × o Escape; «Cancelar» cierra directamente). Lo usan EventModal, BookmarkModal y RoomSettings; el gesto lo consulta vía el segundo argumento `holdBack` de useSwipeToDismiss
  installPrompt.ts + InstallButton.tsx   botón «Instalar app» (pantalla de inicio y grid del Dashboard): usa `beforeinstallprompt` (se captura en main.tsx) o, en iOS, muestra los pasos; oculto dentro de la app instalada (display-mode standalone). En Safari de iOS no se puede saber si ya está instalada (+ installPrompt.test.ts)
  hasChanges.ts          comparación campo a campo de un formulario con su estado al abrirse (+ hasChanges.test.ts)
  sheetGesture.ts        lógica pura del gesto (cuándo arrastrar, cuándo cerrar) + sheetGesture.test.ts
  color.ts      isColorDark / readableTextColor (usado por useRoomStyle, Calendar) + color.test.ts
  relativeTime.ts   formatRelativeTime (ISO → "hace N min/horas/días"; usado por la atribución en EventModal y Notes) + relativeTime.test.ts
  popover.css   CSS base compartida de los desplegables "popup" (disparador + lista vertical con check) — SelectPopover la usa tal cual; ColorPickerPopover le añade el anillo de color (`.popover-color-dot`)
  usePopover.ts   hook de estado compartido por SelectPopover y ColorPickerPopover: abierto/cerrado, click fuera (comprueba tanto el disparador como la lista, portada aparte), Escape, y posición de la lista (`position: fixed`, recalculada en scroll/resize mientras está abierta). Ambos componentes renderizan su lista vía `createPortal` a `document.body` (`.popover-list` con `z-index: 1100`, por encima de `.modal-overlay`) en vez de como hijo normal con `position: absolute`, por dos motivos: (1) dentro de un modal con `overflow-y: auto`, un hijo `absolute` que se sale del modal cuenta igual como contenido desbordado y hace que el modal entero "crezca" (más scroll) para encajarlo; (2) `.modal-overlay` tiene `backdrop-filter`, que crea containing block para descendientes `fixed` — sin portal, el `fixed` quedaría posicionado respecto a ese overlay (con su padding) en vez del viewport, descuadrando las coordenadas. `usePopover(onClose?, minWidth = 160)` acepta un ancho mínimo para la lista (la lista nunca es más estrecha que el disparador): el menú ⋯ pide 210 y el panel de filtros de marcadores 300, y se recorta al ancho del viewport. `measure` es un `useCallback([minWidth])`. También calcula un `maxHeight` ajustado al espacio real disponible (y abre hacia arriba si no cabe hacia abajo), para que un disparador cerca del final del formulario (p. ej. el selector de hora) no deje opciones inalcanzables fuera de la pantalla. Acepta un `onClose` opcional (p. ej. SelectPopover lo usa para vaciar el buscador al cerrar). Como la lista vive en `<body>` (fuera de `.dashboard`, donde se fijan los colores de la sala como custom properties inline — ver useRoomStyle), `usePopover` lee con `getComputedStyle` el valor ya resuelto de cada token de color en el disparador (que sigue en su sitio real del árbol) y la lista los vuelve a declarar inline sobre sí misma — si no, el desplegable se veía siempre con los colores por defecto de `:root` (claros) sin importar el tema de la sala
  SelectPopover.tsx   desplegable genérico de selección única como popup (sin color) — disparador con la opción actual, lista con check; genérico en el tipo del valor (sirve para string y para number | null); prop `searchable` añade un buscador arriba de la lista (listas largas, p. ej. zona horaria). Usado por: hora/minutos de evento (`TimeSelect` en EventModal, dos instancias De/A), recordatorio de evento (EventModal) y zona horaria de la sala (RoomSettings, con `searchable`) — sustituyen a los `<select>` nativos que tenían antes
  ColorPickerPopover.tsx   selector de color en popup (anillo + nombre + check), construido sobre popover.css — ver "Selector de color como desplegable"; usado por EventModal, IdentityForm y RoomSettings ("Tu identidad")
hooks/
  useIsMobile           breakpoint responsive (default 640px)
push.ts         helpers de suscripción a Web Push (subscribeToPush, getCurrentSubscription)
index.css       reset, tokens :root, body, inputs, botones, scrollbars (solo global)
```

- **Hooks por dominio** (`useEvents`, `useLists`, `useNotes`, `useRoomStyle`): cada
  uno posee su `useState` (sembrado con los `initial*` de `access-granted`),
  registra sus `socket.on(...)` + cleanup, se auto-refresca desde `access-granted`
  en reconexión, y expone acciones tipadas que envuelven `emitWrite`/`emitWriteAck`
  (cola offline). Los componentes de módulo (`Calendar`, `Lists`, `Notes`) reciben
  datos + callbacks por props y **no importan `socket` ni reciben `room`**.
- `Dashboard` es composición pura (~130 líneas): monta los 4 hooks + navegación.
- `<App>` va envuelto en `<SocketProvider>` (en `main.tsx`).

## Estructura de archivos (server)

```
index.js              bootstrap: env → webpush → initDb → app/io → handlers → schedulers → listen; SIGTERM/SIGINT → apagado ordenado
config/
  env.js              process.loadEnvFile() + valida VAPID_* (falla rápido, exit 1) + objeto `config` (incluye `backupDir`)
  webpush.js          webpush.setVapidDetails con config.vapid
  cors.js             parseOrigins (CLIENT_ORIGIN: varios, normalizados, solo http/https), createOriginChecker({ allowedOrigins, allowLocalhost }), isOriginAllowed, corsOrigin (firma (origin, cb)); aviso al arrancar si falta CLIENT_ORIGIN en producción
  cors.test.js        unit: normalización, solo los orígenes configurados (otro esquema/puerto/subdominio fuera), ya no vale cualquier *.vercel.app, localhost solo en desarrollo, orígenes inválidos o "null"
lib/
  color.js            isHexColor (`#rrggbb`), para los colores de sala
  logger.js           logger mínimo con niveles (error/warn/info/debug, umbral `LOG_LEVEL`, default info)
  rateLimit.js        createRateLimiter({ windowMs, max }) — ventana deslizante en memoria
  tokenBucket.js      createTokenBucket({ capacity, refillPerSec }) — ráfaga + ritmo sostenido (límite de mensajes por socket)
  ipGuard.js          createIpGuard — sockets abiertos y conexiones/minuto por IP, faltas y baneo temporal, sweep
  concurrency.js      createConcurrencyLimiter({ concurrency, maxQueue }) — scrypt acotado; BUSY con la cola llena
  protection.test.js  unit (con reloj falso) de tokenBucket, ipGuard y concurrency
  clientIp.js         resolveClientIp({ forwardedFor, address, trustProxy, hops }) — IP para el rate limiting: la que añadió NUESTRO proxy (última entrada de X-Forwarded-For; `hops` para varios proxies), nunca la primera
  clientIp.test.js    unit: sin TRUST_PROXY, un proxy, primera entrada falseada, dos proxies, hops mayor que las entradas, encabezado ausente/vacío/no string
  time.js             zonedWallTimeToInstant/tzOffsetMs (zona horaria de sala), isValidTimeZone, nextTimestamp (ISO ms monótono, compartido por notas y eventos)
  time.test.js        unit: zonedWallTimeToInstant en varias zonas/estaciones, isValidTimeZone, nextTimestamp
db/
  connection.js       instancia better-sqlite3 (export `db`) + PRAGMA journal_mode=WAL, foreign_keys=ON
  editor.js           sanitizeEditorName/sanitizeEditorColor — saneado de la identidad de quien edita, compartido por notes/bookmarks/lists
  schema.js           createSchema() — CREATE TABLE IF NOT EXISTS + todos los índices (esquema completo, sin ALTER)
  migrations.js       runMigrations() — addColumnIfMissing(table, column, definition): ALTER TABLE ADD COLUMN si PRAGMA table_info dice que falta (idempotente); hoy añade note.pinned y las tres columnas de atribución de bookmark y de list (ignora una tabla que aún no existe); convierte a ISO con `Z` los `event.updated_at` antiguos sin zona
  migrations.test.js  unit: crea a mano la tabla `note` con el esquema ANTERIOR (sin la columna nueva, simulando una hive.db real de antes de este cambio) y comprueba que runMigrations() la añade con un valor por defecto sano; idempotencia
  imports.js          eventos importados de .ics: pendingImports / insertImported / deleteImport sobre `event_import`
  quotas.js           countInRoom / hasRoomFor (lista cerrada de tablas), countRooms, countItemsInList
  index.js            initDb() = createSchema + runMigrations; closeDb() = wal_checkpoint(TRUNCATE) + db.close(); barrel de las queries
  menus.js            queries de los menús semanales (`menu`, `menu_meal`, `room.active_menu_id`)
  rooms.js / sessions.js / events.js / lists.js / notes.js / push.js / members.js / bookmarks.js   queries por dominio (rooms.js: createRoom/verifyRoomAccess/getRoom/replacePasswordHash/updateRoomTimezone; sessions.js: createSession/useSession/deleteSession; events.js: updateEvent con concurrencia optimista; members.js: upsertRoomMember/touchRoomMember/getRoomMembers sobre `room_member`; bookmarks.js: create/update parcial/applyPreview/failStalePreviews/delete/restore + renameTag/deleteTag/restoreBookmarkTags —una transacción por sala— + sanitizeTags/placeholderTitle)
auth/
  password.js         hashPassword / verifyPassword (scrypt)
services/
  recurringExpenses.js  crea los gastos que se repiten al llegar su día (al arrancar y cada hora)
  recurrence.js       generateRecurrenceInstances (+ helpers de fecha) — puro, sin DB
  recurrence.test.js  unit: todas las reglas/horizontes, propagación, spans, hora
  reminders.js        effectiveStart (zone-aware, ver "Zona horaria de sala"), sendPushToRoom, scheduler de recordatorios (setInterval 60s)
  reminders.test.js   unit: effectiveStart para día completo y con hora, distintas zonas
  cleanup.js          cleanInactiveRooms (salas sin actividad > 2 años) + cleanOldEvents (eventos con `end` > 3 años, fila a fila) + startCleanupScheduler (setInterval 24h)
  cleanup.test.js     retención: protege salas con actividad reciente en cualquier tabla, borra inactivas, conserva instancias futuras de una serie vieja
  backup.js           runBackup (VACUUM INTO + poda a 14 copias) + startBackupScheduler (setInterval 24h)
  backup.test.js      backup válido y abrible; poda a 14 con 15 presentes
  pushEndpoint.js     isAllowedPushEndpoint: lista cerrada de servicios push (anti-SSRF) + pushEndpoint.test.js
  linkPreview.js      fetchLinkPreview (título/descripción/imagen Open Graph de una URL) con defensas anti-SSRF — ver "Marcadores y vista previa de enlaces"; también isPrivateAddress, parseHttpUrl y parsePreview, puros y exportados para los tests
  linkPreview.test.js unit: rangos privados IPv4/IPv6, parseo OG (entidades, imagen relativa, esquema peligroso), y contra un servidor local: gzip, charset, redirects, bucle, imagen/PDF, HTTP de error, plazo, tope de tamaño, y que localhost/IPs privadas/redirects hacia la red interna NO llegan a conectar
  undo.js             stash/pop — tombstones de borrados en memoria (ventana 12s)
http/
  app.js              createApp({ httpLimitPerMinute? }) — sin x-powered-by, securityHeaders, cors, límite HTTP por IP, json (límite 256kb, alineado con MAX.noteBody), health, 404 y errores en JSON
  security.js         securityHeaders, createHttpLimiter, notFoundHandler, errorHandler
  ip.js               ipOf(headers, address) → { ip, reliable } (+ aviso único si llega X-Forwarded-For sin TRUST_PROXY)
  io.js               createIo(httpServer) — new Server con cors, maxHttpBufferSize y allowRequest (origen, baneo, límites de conexión por IP); monta sockets/guard.js
  health.js           GET /health
sockets/
  index.js            registerSocketHandlers(io) — io.on('connection') registra los 7 grupos
  helpers.js          isNonEmptyString, isAuthedFor, markAuthed, broadcast(io, room, ev, payload)
  guard.js            attachSocketGuard(io, ipGuard) — contabilidad de conexiones por IP, cubos de fichas por socket (todo / escrituras), faltas → baneo; expone socket.data.strike
  quota.js            withinQuota(socket, errorEvent, kind, room, adding) — cuota por sala con mensaje en español
  handler.js          safeOn / safeAuthedOn — try/catch + logger + emit de error; reenvían el ack de socket.io al handler; safeAuthedOn además exige isAuthedFor(payload.room)
  validate.js         MAX (longitudes) + MIN_PASSWORD, str/optStr/isObject/isDateish, isValidEventInput, isValidPushSubscription
  presence.js         `presence`/`get-presence`/`update-identity` con identidad (room → Map<socketId, {name, color, deviceId}>, poblado por setPresence() en join-room —que además hace upsert en `room_member` si el device_id es válido— y refrescado en vivo por update-identity) + handler `disconnecting` (touch de `last_seen_at` cuando se va el último socket de ese dispositivo) + `buildPeople` puro (fusiona sockets vivos + miembros persistidos: uno por dispositivo, conectados primero)
  undo.js             `undo-delete` → restaura desde la ventana de `services/undo.js`
  rooms.js / events.js / lists.js / notes.js / bookmarks.js / push.js   un registrador de handlers por dominio (bookmarks.js: `loadPreview` en segundo plano + `withPreviewSlot`, tope de 4 descargas a la vez)
test/
  push-test.test.js   aviso de prueba: solo a este dispositivo, motivo del fallo
  setup.js            --import de `pnpm test`: env de prueba + DB_PATH y BACKUP_DIR temporales por proceso (se borran al salir)
  helpers.js          startTestServer() (compone app/io/handlers sin index.js ni webpush), connect(), once()
  guard.test.js       protección por conexión/socket con límites bajos: uso normal intacto, inundación descartada con "rate-limited", cubo de escrituras, baneo por faltas (cierra sockets, rechaza conexiones, caduca), máx. sockets por IP, conexiones/minuto, IP no fiable sin límites, mensaje demasiado grande, origen comprobado también en WebSocket y polling
  hardening.test.js   mismo mensaje para sala inexistente y contraseña incorrecta, salas por IP y hora (nombre cogido no gasta), tope global, cuotas de notas/eventos (serie entera)/listas e ítems (clonación)/marcadores/push, create-event por minuto
  http-security.test.js  cabeceras, sin x-powered-by, 404 y errores en JSON sin traza, 413, 429 con Retry-After, origen ajeno sin cabeceras CORS
  handlers.test.js    integración socket: create/join-room, auth por sala, CRUD de eventos, serie, payload inválido, rate limit (también que falsear la primera entrada de X-Forwarded-For no lo salta)
  change-password.test.js  cambio de contraseña: credenciales viejas fuera, expulsión de los demás, push borrado, validaciones, límite de intentos y carrera con join-room
  sessions.test.js    tokens de sesión: entrar con token, solo el hash en DB, token ajeno o inventado, sustitución por dispositivo, doble join, leave-room, cascada
  notes.test.js       concurrencia optimista de notas: ok / conflict / dos editores / LWW sin updated_at / not-found
  series.test.js      alcances de edición/borrado de series: single / future / all + compat sin scope
  presence.test.js    presence con nombre/color al entrar y salir; identidad ausente/inválida cae a valores por defecto; update-identity refresca en vivo (uno mismo y el resto) y exige estar autenticado en la sala; miembros: el desconectado sigue en la lista con `last_seen_at`, varias pestañas del mismo dispositivo cuentan una vez, renombrarse no deja fantasma, sin device_id válido no se persiste, orden de `buildPeople`
  bookmarks.test.js   marcadores: alta pending→failed (IP privada, sin red real), URL sin esquema/inválida, aislamiento entre salas, edición parcial y saneado de etiquetas/tipos, refresh, borrar+undo, rate limit; capa de datos: applyPreview no pisa lo escrito a mano, failStalePreviews, cascada
  list-activity.test.js   última modificación de las listas: crear/renombrar/clonar y cada acción sobre ítems (añadir, marcar, desmarcar, editar, borrar, vaciar) dejan a su autor; acciones que no se aplican no la tocan; deshacer borrar un ítem o vaciar completados devuelve la atribución anterior; deshacer borrar una lista la devuelve con la suya; `touchList` acotado por sala
  bookmark-editor.test.js  atribución de edición de marcadores: alta sin editar, título/descripción/etiquetas guardan quién y cuándo (sin tocar quién lo creó), favorito/visto y "guardar sin cambios" no cuentan, editor inválido, renombrar etiqueta marca solo los afectados, deshacer devuelve la atribución anterior (también al deshacer un borrado), la vista previa no cuenta
  bookmark-tags.test.js   gestión de etiquetas: renombrar solo donde está y difundir solo los afectados, unir con una existente sin duplicar, saneado de nombres, entradas inválidas sin difusión, aislamiento entre salas, sin sesión en la sala no hace nada, borrar + deshacer (orden original) y que deshacer no resucita un marcador borrado entretanto
  import.test.js      import-events/undo-import: series entre bloques, sin duplicados, deshacer, validación, cuota
  undo.test.js        undo de evento/serie/lista(+ítems)/ítems completados vaciados de golpe/nota; token caducado; undo de otra sala rechazado
  event-concurrency.test.js   concurrencia optimista de eventos: ok / conflict (event-conflict) / dos editores / LWW sin expected_updated_at / not-found
  attribution.test.js  last_editor_name/color en create/update de eventos (incl. series) y notas; se restaura correctamente con undo
  contract.test.js    fija la forma exacta de cada objeto/payload que emite el servidor (drift detector vs client/src/types.ts — no hay tipos compartidos automáticos)
```

- **Tests** (`node:test`, Node 22): `cd server && pnpm test`. `pnpm-workspace.yaml`
  lleva `verifyDepsBeforeRun: false` porque el chequeo previo de pnpm 11 en Windows
  falla con `ERR_PNPM_IGNORED_BUILDS` de better-sqlite3 aunque el `.node` ya exista.
- **Tests del cliente** (Vitest): `cd client && pnpm test`. Cubren lógica pura
  (las excepciones de componente son `Files.test.tsx`, `Menus.test.tsx`, `Notes.test.tsx`, `NoteView.test.tsx` y `ErrorBoundary.test.tsx`): `dateUtils.test.ts`, `ics.test.ts`,
  `password-strength.test.ts`, `color.test.ts`, `relativeTime.test.ts`,
  `checklist.test.ts`, `markdown.test.ts`, `format.test.ts`, `NoteView.test.tsx`, `noteSaver.test.ts`, `search.test.ts`, `bookmarkUtils.test.ts`, `money.test.ts`, `balances.test.ts`, `accounts.test.ts`, `summary.test.ts`, `recurrence.test.ts`, `session.test.ts`, `shareTarget.test.ts`, `listActivity.test.ts`, `dueDate.test.ts`, `dueEntries.test.ts`, `moduleOrder.test.ts`, `files.test.ts`, `sheet.test.ts`, `inviteLink.test.ts`, `qrPath.test.ts`.
  `vite.config.ts` declara `test.environment: 'node'` (no hace falta DOM para
  estos) — las excepciones son `identity.test.ts`, `Notes.test.tsx`, `NoteView.test.tsx` y `ErrorBoundary.test.tsx`, que necesitan
  DOM y por eso fijan `// @vitest-environment jsdom` en su propia cabecera.

- **Errores de handler:** cada handler se registra con `safeOn`/`safeAuthedOn`; una
  excepción se loguea (`logger.error('socket:<event>', err)`) y emite su evento de
  error al cliente (`event-error`/`list-error`/`note-error`/`room-error`/`access-denied`/`push-error`),
  nunca tumba el proceso. Nada de `console.*` en el server salvo el mensaje fatal de `env.js`.
- **Autorización por sala:** los 20 handlers de escritura/lectura de datos van por
  `safeAuthedOn` → un socket que no hizo `join-room`/`create-room` para esa sala no
  puede actuar sobre ella (rechazo silencioso). `update-room-style` lo comprueba a
  mano (su clave de sala es `name`). `unsubscribe-push` exige solo estar autenticado
  en alguna sala (el `endpoint` es opaco).
- **Aislamiento entre salas:** estar autorizado en una sala no basta: todo handler que reciba un id comprueba con `belongsToRoom` (`db/ownership.js`) que la fila es de `payload.room` antes de leer o escribir, y la sala de una fila nueva nunca sale de los datos del cliente. Cubierto por `test/room-isolation.test.js`
- **Rate limiting:** `create-room` y `join-room` limitan a 10 intentos por IP y
  minuto (`sockets/rooms.js`). La IP la resuelve `resolveClientIp` (`lib/clientIp.js`):
  `socket.handshake.address` salvo con `TRUST_PROXY=true`, que usa `X-Forwarded-For`.
  **Se toma la entrada que añadió NUESTRO proxy (la última; la antepenúltima con
  `TRUST_PROXY_HOPS=2`, etc.), nunca la primera**: ese encabezado se construye por
  anexión y lo que va delante lo escribe el cliente — con la primera entrada bastaba
  variarla en cada intento para saltarse el límite y probar contraseñas de sala sin freno
  (test de integración en `handlers.test.js`). Detrás de un proxy `TRUST_PROXY=true` es
  **obligatorio**: sin él todos los usuarios comparten la IP del proxy y el límite de 10/min
  es para toda la app; el servidor avisa una vez en el log si ve `X-Forwarded-For` con
  `TRUST_PROXY` desactivado. Sin proxy delante, déjalo desactivado (con `true` el cliente
  podría falsear su IP).
- **Validación de payloads:** cada handler valida forma y longitudes en el borde
  (`sockets/validate.js`); un payload inválido → `return` sin persistir.

## Tests e2e (`e2e/`)

Cubren flujos completos en el navegador: crear/unirse y sincronización, contraseña incorrecta, guardado de una nota al salir enseguida, reordenar listas y marcadores, fecha límite en un ítem y en el calendario, subir, descargar y borrar ficheros, y verlos en el visor. `start-server.mjs` arranca el servidor con `TRUST_PROXY=true` y cada navegador de prueba manda su propia `X-Forwarded-For`, para no chocar con los límites por IP. Job `e2e` en `.github/workflows/ci.yml`; si falla, sube el informe y las trazas como artefacto.

## Para deploy

- **Servidor** (necesita un proceso siempre activo con WebSockets y un **disco persistente** para SQLite: no vale una plataforma serverless como Vercel; sí Fly.io/Railway/Render con volumen o un VPS). Variables (ver `server/.env.example`): `NODE_ENV=production`, `CLIENT_ORIGIN` (origen(es) exacto(s) del cliente, obligatorio), `TRUST_PROXY=true` (+ `TRUST_PROXY_HOPS` si hay más de un proxy) detrás de un proxy, `VAPID_*` (obligatorias), `PORT`, y `DB_PATH` / `BACKUP_DIR` apuntando al volumen persistente. Los backups se guardan en el mismo disco que la base de datos: si hace falta protegerse de perder el disco, copiarlos fuera.
- **Cliente** (build estático): `VITE_SOCKET_URL` (URL pública del servidor, con `https://`) y `VITE_VAPID_PUBLIC_KEY` (la MISMA clave pública que el servidor) se fijan **al construir**. La URL del socket se lee en `client/src/socket/client.ts`.
- **Privacidad**: el correo de contacto de `/privacidad` es `faenabernat@gmail.com` por defecto (`VITE_PRIVACY_CONTACT` lo cambia). Si el servicio se abre al público o tiene fines comerciales, que revise el texto un profesional.
- **CSP del cliente**: `connect-src` en `client/vercel.json` permite cualquier `https:`/`wss:` porque la URL del servidor no se conoce en el repo; tras desplegar conviene restringirlo a esa URL (`connect-src 'self' https://api.tu-dominio wss://api.tu-dominio`). `vercel.json` es específico de Vercel: en otro alojamiento hay que replicar sus cabeceras, el rewrite de `/privacidad` y el `404.html`.
- HTTPS en cliente y servidor: la PWA instalable, las notificaciones push, el portapapeles y "Compartir" no funcionan sin él (y un cliente https no puede hablar con un servidor http: contenido mixto).
