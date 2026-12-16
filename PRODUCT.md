# Kando — Contexto completo del producto

> **Leer este archivo al inicio de cada sesión** para tener el contexto completo del proyecto.
> El contexto técnico de stack y arranque está en `CLAUDE.md`.
- Siempre tener todas las funcionalidades documentadas en este PRODUCT.md. Si se añade una nueva funcionalidad, se documenta que existe (así nunca se pierde funcionalidad)

---

## Qué es Kando

Aplicación de tablero Kanban personal. Una sola persona la usa (hay login pero es para acceso propio). Está pensada como herramienta de productividad personal, no colaborativa. Cada usuario puede tener varios tableros (p.ej. "Trabajo", "Casa") y cambiar entre ellos desde el selector de la navbar.

---

## Diseño visual

Referencia completa en `DESIGN.md`.

- **Temas**: Claro, Oscuro o Auto (sigue al sistema), desde el menú de perfil; se guarda en `localStorage` (`kando_theme`)
  - Claro, estética de papel: fondo `#f4f6f8`, tarjetas `#ffffff` con línea `#dfe3e9`, tinta `#0e1116`; acción principal en tinta, azul `#126ed3` para foco, selección y arrastre
  - Oscuro, neutros de Jira: fondo `#1d2125`, tarjetas `#282e33`, texto `#c7d1db`; acción principal y foco en azul `#579dff`, selección y arrastre en morado `#9f8fef`
- **Fuentes**: Sentient (nombre del tablero, columnas, títulos de modal) + Inter (UI y tareas) + Space Mono (fechas y contadores), servidas por la propia app desde `static/css/fonts/`
- **Estructura**: el nombre del tablero va arriba a la izquierda y es el selector de tableros; búsqueda, filtro, `+ Crear` y perfil van en un dock flotante abajo
- **Tarjetas**: radio 8px, franja recta de 3px con el color de la etiqueta a la izquierda, nombre de la etiqueta como texto
- **Columnas**: sin caja; título y número de tareas
- **Fechas**: en rojo si han vencido, en ámbar si vencen hoy
- **UI optimista**: crear tarea o subtarea, mover, marcar y borrar se ven al instante; la API va detrás y, si falla, se deshace y se avisa
- **Móvil**: dock a lo ancho abajo, filtros en un panel sobre el dock, modales como hoja inferior

---

## Características implementadas

### Múltiples tableros

- Cada usuario puede crear tantos tableros como quiera; cada uno tiene su propio conjunto de columnas y tareas
- **Selector en el título** (arriba a la izquierda): el propio nombre del tablero activo es un botón; al abrirlo lista todos los tableros del usuario y resalta el activo
- **Crear tablero**: opción "+ Nuevo tablero" al final del selector, abre el modal genérico de texto (el mismo que renombrar columna) para pedir el nombre y navega al tablero recién creado **directamente en modo "Editar columnas"** (vía `?editColumns=1`, que se limpia de la URL nada más consumirse) para poder ajustar las 4 columnas de serie antes de nada; se sale con el botón "✓ Listo" de siempre
- **Renombrar tablero**: icono de lápiz que aparece al pasar el ratón sobre cada fila del selector (hover-reveal, mismo lenguaje visual que renombrar columna); abre el mismo modal genérico precargado con el nombre actual
- Cambiar de tablero navega a `/board?boardId=X` (enlace normal, sin JavaScript de por medio); sin parámetro se muestra el primer tablero del usuario
- **Tableros nuevos vienen con las 4 columnas de serie**: Planificado, Hoy, En espera, Hecho (esta última marcada `done = true`, igual que en el tablero clásico). Se pueden renombrar, borrar o añadir más con el botón "+ Columna" ya existente
- **Las etiquetas son por tablero** (no globales): el tablero de trabajo y el personal tienen cada uno su propio conjunto, y pueden repetir nombre entre sí (`urgente` en ambos, por ejemplo) sin chocar. El perfil de usuario sigue siendo global
- **Borrar tablero**: icono de papelera junto al de renombrar en el selector (hover-reveal), pide confirmación con el modal propio de Kando (no diálogo nativo) y elimina el tablero con todas sus columnas y tareas. Si borras el tablero activo, vuelves a `/board` sin parámetro (se resuelve al siguiente tablero). **No se puede borrar si es el único tablero** del usuario — el icono ni siquiera aparece, y el backend lo rechaza igualmente por si acaso
- La migración que introdujo tableros (`V7__boards.sql`) crea un tablero por defecto ("Mi tablero") para cada usuario existente y adopta en él las columnas creadas antes de que existiera el concepto de tablero, la primera vez que ese usuario visita `/board` tras la actualización. Si no hay columnas que adoptar (usuario genuinamente nuevo), ese tablero por defecto también recibe las 4 columnas de serie. `V8`/`V9` hicieron lo mismo para las etiquetas (antes globales, ahora por tablero)
- **Aislamiento entre usuarios**: cada endpoint de tablero/columna/tarea/etiqueta verifica en el backend que el recurso pertenece a un tablero del usuario autenticado antes de leerlo o tocarlo — no solo la vista `/board`. Un usuario no puede ver, editar ni borrar nada de otro adivinando un id (columna, tarea o etiqueta), ni mover una tarea a una columna ajena, ni asignarle una etiqueta de otro tablero. Los mensajes de error son genéricos ("no encontrado") para no confirmar si el recurso existe

### Tablero Kanban

- **Columnas configurables**: se pueden crear, renombrar, eliminar y reordenar (drag & drop)
- Columnas iniciales por defecto: Hoy, Planificado, En espera, Hecho
- Modo "Editar columnas" separado del modo normal para proteger la edición accidental
- **Ancho de columna ajustable**: en modo edición aparece un asa en el borde derecho de cada columna; arrastrando con el ratón se redimensiona (mínimo 220px, máximo 640px). El ancho se guarda por columna en `localStorage` (no es dato de servidor, es preferencia visual local, igual que los colores de etiqueta personalizados)
- Botón global **"Restablecer anchos"** en el dock (solo visible en modo edición en escritorio, junto a "✓ Listo") que borra los anchos guardados y devuelve todas las columnas a su ancho por defecto

### Tareas

- **Creación rápida (quick add)**: tarjeta al final de cada columna, placeholder "Nueva tarea"
  - Se activa con Enter
  - Requiere una etiqueta: una `#etiqueta` que resuelva a una existente o cercana o, si no se escribe ningún `#`, el nombre de una etiqueta del tablero mencionado en el texto como palabra completa (sin distinguir mayúsculas ni acentos). Si no se menciona ninguna o se mencionan varias, no se crea y se avisa. La regla vive en `BoardService.resolveMentionedLabel`
  - El título se guarda limpio (sin hashtags)
- **Una sola etiqueta por tarea**: en la UX actual cada tarea tiene exactamente una etiqueta visible/asignable
- **Modal completo**: abre al hacer clic en cualquier tarjeta existente o en el botón "Crear" del navbar
  - Campos: Título, Notas, Fecha límite, Tarea padre, Etiqueta
  - Etiqueta **obligatoria** al crear; opcional al editar
  - Tarea padre y Etiqueta usan pickers compactos tipo Jira: campo cerrado, búsqueda al abrir y selección dentro del propio control
  - El picker de etiqueta permite crear una etiqueta nueva directamente desde la búsqueda
  - Los dropdowns flotan sobre el modal y pueden abrir hacia arriba si abajo no hay espacio
  - En tareas raíz, el modal muestra todas las subtareas como checklist visual compacto dentro de la pestaña de detalles
  - Las tarjetas del board ajustan su altura al título; la distancia entre título y etiqueta se mantiene constante
- **Botón eliminar en tarjeta**: icono de papelera (top-right de la tarjeta), aparece al hover, pide confirmación
- **Exportación a Markdown**: `/export/md?boardId=X` genera un `.md` descargable con las tareas del tablero indicado (el activo, si no se pasa `boardId`) agrupadas por columna. El nombre del fichero es `kando-<nombre del tablero>.md` (caracteres no válidos en nombre de fichero se eliminan)

### Subtareas

- Una tarea puede tener tareas hijas (subtareas); solo **un nivel de profundidad** (sin sub-subtareas)
- **Regla de etiqueta**: una subtarea **debe tener la misma etiqueta que su tarea padre** (incluido "ninguna etiqueta" en ambos lados; no vale que solo uno de los dos tenga etiqueta). El backend lo valida (`BoardService.resolveParentTask`) y el frontend solo muestra padres compatibles en el picker y bloquea tanto el drag-and-drop como el swipe entre tareas de etiquetas distintas
- **En el modal de tarea, el picker de etiqueta se bloquea (solo lectura) mientras la tarea sea subtarea**: hereda la etiqueta de su padre y no se puede tocar desde ahí; hay que desanidarla primero para poder cambiarle la etiqueta
- Las subtareas aparecen sangradas bajo su padre en la columna
- La sangría es la única marca visual de subtarea; no se muestra chip/badge específico
- La altura visual de la subtarea depende del título; mantiene el mismo aire arriba y abajo sin reservar hueco para una etiqueta inexistente
- Si se elimina el padre, las subtareas suben a nivel raíz
- **Botón + en tarjeta padre**: icono "+" en la esquina inferior derecha de las tarjetas raíz. Abre una subfila inline justo debajo del bloque del padre; no usa modal
- **Checklist de completado**: cada subtarea tiene un check en el board y otro en el modal de su tarea padre; ambos comparten el mismo estado persistido
- **Crear subtarea desde el modal**: la pestaña de detalles de una tarea raíz muestra siempre un cajetín "Nueva subtarea" (no un mensaje de "sin subtareas"); Enter la crea heredando la etiqueta de la tarea padre igual que el botón `+` de la tarjeta. "Agregar tarea existente" queda como enlace secundario, más pequeño, debajo del cajetín
- Drag & drop para anidar: **modelo de indentación horizontal** (estilo Notion/outliner). El eje vertical reordena como siempre; para convertir una tarea en subtarea se **empuja el cursor a la derecha** mientras se arrastra. Si la tarjeta ya es subtarea, se puede **empujar a la izquierda** para devolverla a nivel raíz. Al cruzar el umbral, la tarjeta arrastrada muestra una pista visual (`↳` al entrar como hija, `↰` al salir a raíz) y la tarjeta de arriba (su futuro padre) se resalta en verde. Soltar fuera del umbral = reordenar normal. Umbral con histéresis (entra a 32px, sale a 16px) para que no parpadee

### Drag & Drop

- Arrastrar tareas entre columnas
- Reordenar tareas usa el eje vertical; anidar y desanidar usa el eje horizontal
- Empujar una tarea a la derecha al arrastrar = convertirla en subtarea de la tarea raíz compatible inmediatamente superior
- Empujar una subtarea a la izquierda al arrastrar = devolverla a nivel raíz
- El feedback visual se activa antes de soltar: `↳` para entrar como hija, `↰` para salir a raíz y resaltado del futuro padre cuando aplica
- Si se arrastra una tarea padre, sus subtareas directas viajan con ella como bloque
- Si se arrastra una subtarea a otra columna como tarea normal, pasa a nivel raíz y recupera al instante su chip de etiqueta y su botón `+`
- Arrastrar columnas en modo edición
- Implementado con SortableJS
- En dispositivos táctiles, el drag usa una pulsación breve antes de iniciar el arrastre para evitar conflictos con el scroll normal
- SortableJS con `forceFallback: true` en ambas instancias (tareas y columnas): fuerza el drag simulado por JS (con las clases `sortable-ghost`/`sortable-chosen` ya con estilo propio) en vez del drag-and-drop nativo del navegador, que en Chrome/escritorio dejaba ver su rectángulo azul de arrastre por defecto, ajeno al tema de Kando
- La detección de intención de anidado (`updateNestIntent`) escucha `pointermove` (con `touchmove` como respaldo) en `document` durante el arrastre, no el evento nativo `dragover`: con `forceFallback` activo, Sortable emula el arrastre con eventos de puntero/touch y ya no dispara `dragover`, así que un listener basado en `dragover` nunca se ejecuta en escritorio (regresión real detectada y corregida). Probado también enganchar la detección al propio callback `onMove` de Sortable en vez de un listener aparte, pero `onMove` solo se dispara cuando Sortable está evaluando un cambio de orden en el DOM — puede quedarse en silencio justo cuando la tarjeta ya se ha asentado en una fila y el usuario solo empuja a la derecha para anidarla, que es exactamente el gesto final del anidado. `pointermove` sí llega en cada movimiento real del puntero, así que es la única fuente fiable
- Si el `move` falla en el backend (por ejemplo, etiqueta incompatible detectada solo en el servidor), se muestra el motivo con el modal de aviso antes de recargar la página, en vez de recargar en silencio sin explicación

### Ordenación por etiqueta

- Cada columna tiene un botón propio para **ordenar las tarjetas por etiqueta**
- El control muestra estado visual compacto `A-Z` / `Z-A` con flecha ascendente o descendente
- El primer clic ordena `A-Z`; el siguiente alterna a `Z-A`, y así sucesivamente
- La ordenación se persiste en backend
- Ordena por nombre de etiqueta y, a igualdad, por título
- Los bloques padre + subtareas se mantienen juntos durante la ordenación
- **El botón solo se ve "encendido" (highlighted) mientras el orden siga reflejando esa ordenación**: en cuanto se arrastra una tarjeta (reordenar, anidar, mover entre columnas), se añade una tarea nueva por quick-add, o se guarda una tarea con cambios que podrían romper el orden alfabético, el indicador vuelve a su estado apagado para esa columna (`clearColumnSortState`, estado guardado en `localStorage` por columna)

### Etiquetas

- Página de gestión: `/labels`
- **Por tablero**: cada tablero tiene su propio conjunto de etiquetas, independiente del resto
- Cada etiqueta tiene nombre y color
- Si cambia la etiqueta de una tarea padre, la nueva etiqueta se propaga automáticamente a todas sus subtareas directas
- **Edición inline**: el nombre es directamente editable, se guarda al perder foco o pulsar Enter
- **Color inline**: selector de color junto al nombre con 20 colores predefinidos (paleta Catppuccin Mocha) + botón "+" para colores personalizados
- **Creación al vuelo desde quick-add**: si el `#etiqueta` escrito no coincide exactamente ni por poco (distancia Levenshtein ≤ 2) con ninguna etiqueta existente del tablero, en vez de un error se abre un modal para crearla ahí mismo (nombre precargado con el texto escrito + selector de color); al confirmar, se crea la etiqueta y se reintenta la creación de la tarea con ella. El backend distingue este caso devolviendo `404` en vez de `400` para que el cliente sepa cuándo ofrecer el modal
  - Los colores personalizados se guardan en `localStorage` y son eliminables desde el propio selector
- **Nueva etiqueta**: fila compacta al final de la lista, Enter para crear
- **Eliminar**: icono de papelera al final de cada fila (aparece al hover), pide confirmación

### Navbar

- Solo "+ Crear" y el botón de avatar de perfil son visibles
- A la derecha del logo hay filtros combinables de tablero:
  - búsqueda por título en línea, con estilo de subrayado y `×` para limpiar
  - selector desplegable de etiqueta con menú y búsqueda interna; si hay una etiqueta activa se ve como chip coloreada con `×` para quitar el filtro
- El avatar es un círculo con la inicial del nombre (color personalizable)
- Un botón "✓ Listo" aparece en la navbar solo cuando el modo edición de columnas está activo
- El resto de acciones se agrupan en un **dropdown de perfil** (clic en el avatar):
  - Nombre y email del usuario
  - Editar perfil
  - Etiquetas (abre modal)
  - Exportar MD
  - Editar columnas
  - Cerrar sesión

### Perfil de usuario

- Modal "Editar perfil" accesible desde el dropdown
- Campos: avatar (color), nombre visible, login, email, cambiar contraseña
- Cambio de contraseña con validación de seguridad: 8+ chars, mayúscula, minúscula, número
- Indicador de fortaleza de contraseña en tiempo real
- Si el login cambia → sesión invalidada, re-login requerido
- Check de disponibilidad de username en tiempo real (GET /api/profile/check-username)
- `displayName` separado del `username` (login); el avatar muestra la inicial del `effectiveName`

### Historial de columnas por tarea

- Cada vez que una tarea cambia de columna (creación, drag-and-drop, modal) se graba un registro en `task_column_history` con la columna destino, su nombre, si es "done", el tipo de evento y el timestamp
- La creación inicial de cualquier tarea o subtarea se guarda explícitamente como evento `CREATED`
- El modal de edición de tarea tiene dos pestañas: **Detalles** (campos actuales) e **Historial** (línea de tiempo de columnas)
- La pestaña de historial carga los registros via `GET /api/tasks/{id}/history`; las entradas de creación se resaltan con badge azul "Creada" y las columnas marcadas como `done` con badge verde "Finalizado"
- La columna "Hecho" viene marcada como `done = true` por la migración V4 (auto-detect por nombre al instalar)
- Exportación MD: las tareas en columnas `done` usan `- [x]` y añaden ✅ + fecha de finalización
- Icono de edición y borrado en columnas: SVGs limpios (sin emojis)
- Arrastrar columnas en modo edición: desde cualquier punto del header (cursor `grab`), sin los 6 puntos

### Quick-add mejorado

- El cajetín de entrada **está arriba del todo** en cada columna (no al final)
- Las tareas creadas por quick-add se insertan en **primera posición** (top de la columna)
- Al crear una tarea, la card nueva aparece con una **animación de entrada**: cae desde arriba, rebota levemente y muestra un breve glow púrpura
- **Sugerencia de etiqueta inline**: al escribir `#` en el quick-add aparece un desplegable con las etiquetas que coinciden; se navega con `↑↓`, se acepta con `Enter` o `Tab`, se descarta con `Escape`; el clic también funciona

### Sincronización web ↔ app

- La web consulta el tablero activo cada 5 s (`startBoardSync` en `board.js`) y, si ha cambiado respecto a lo que muestra (p. ej. por un cambio desde la app iOS), recarga conservando el scroll
- Los cambios hechos desde la propia página no provocan recarga: cada escritura va en cola, entre dos lecturas del tablero. La de antes detecta lo que otro cliente cambió desde el último sondeo y la de después pasa a ser la referencia nueva
- No recarga mientras haya un modal abierto, texto escrito en un campo, un arrastre en curso, un cajetín de subtarea abierto o el modo "Editar columnas"; tampoco con la pestaña en segundo plano (comprueba al volver)

### Scroll preservado en recarga

- Al guardar, eliminar o añadir subtareas, el tablero **mantiene la posición de scroll** exacta (no vuelve al principio)
- **Subtareas encadenadas**: al crear una subtarea con el cajetín inline de la tarjeta (Enter), el cajetín vuelve a abrirse con foco bajo la misma tarea para meter la siguiente sin tocar el ratón; Escape o salir del campo vacío lo cierra
- Afecta a: guardar tarea (modal), eliminar tarea (card y modal), añadir subtarea inline, quick-add de tarea raíz

### Colapso de tareas antiguas en columnas "done"

- En columnas marcadas como `done`, las tareas (y sus subtareas) que llevan más de **7 días** en esa columna se ocultan automáticamente
- Al final de la columna aparece un botón `──── Ver más (N tareas) ────` que las revela
- El cálculo se hace en el backend consultando `task_column_history`; la detección es por tarea raíz — las subtareas heredan el estado de su padre
- El estado de colapso no se persiste: cada carga de página vuelve a colapsar

### Columnas sin límite de altura

- Las columnas crecen con su contenido — no hay `max-height` ni altura fija
- La columna con más tareas marca la altura; el resto se estiran hasta igualarla
- El tablero hace scroll vertical cuando el contenido supera la pantalla

### Sesión persistente

- Sesión de **30 días** de duración (`server.servlet.session.timeout=30d`)
- Cookie `remember-me` con validez de 30 días (`SecurityConfig`): el login persiste aunque se cierre y reabra el navegador

### Mobile Safari / iPhone

- El tablero mantiene el modelo Kanban en iPhone: las columnas se recorren en horizontal, ocupan casi todo el ancho útil y el cambio de columna se hace de forma deliberada desde la cabecera
- Si existe la columna `Hoy` y tiene tareas, el tablero móvil arranca directamente ahí
- El layout móvil está aislado bajo breakpoint móvil para no cambiar la experiencia de escritorio
- Safari iOS usa `viewport-fit=cover`, `100dvh` cuando está disponible y `env(safe-area-inset-*)` para ajustar notch, Dynamic Island y esquinas sin cortar la zona visible
- La navbar móvil es fija, compacta y pegada al borde superior: marca a la izquierda, filtros plegables cerrados por defecto y perfil arriba a la derecha
- El botón `Crear` pasa a ser un FAB circular superpuesto abajo derecha en móvil, sin reservar una barra inferior vacía
- El scroll horizontal entre columnas en móvil solo se habilita desde la cabecera/título de columna; si el gesto empieza en tarjetas o cuerpo del tablero se bloquea el desplazamiento horizontal, también durante la inercia/asentado del scroll
- Hay indicadores laterales discretos para dejar claro si existen columnas a izquierda y/o derecha
- El scroll vertical móvil ocurre en el tablero, con cabecera de columna sticky y una máscara superior para evitar que las tarjetas se vean por encima del título de columna
- Las tarjetas soportan swipe rápido izquierda/derecha para anidar/desanidar sin esperar al long-press de SortableJS
- El gesto horizontal de anidar/desanidar tiene umbral bajo, muestra indentado visible en móvil y reordenar tareas verticalmente exige intención vertical clara para evitar movimientos accidentales
- La cabecera de columna no se desplaza verticalmente al arrastrarla; al hacer scroll del contenido se compacta ligeramente, queda sticky y respeta las esquinas redondeadas
- Inputs y pickers suben a `16px` en móvil para evitar el auto-zoom de Safari al enfocar campos
- Las acciones de tarjeta que en escritorio aparecen al hover se muestran siempre en touch, porque iPhone no tiene hover real
- Modales, dropdown de perfil y pickers respetan safe-area y usan scroll interno con inercia táctil
- El borrado de tareas usa un modal propio de Kando en lugar del diálogo nativo del navegador

### Etiquetas (como modal)

- La gestión de etiquetas abre como modal desde el dropdown del perfil
- Misma UX que la página standalone (`/labels`): edición inline, color picker, nueva etiqueta
- Sin recarga de página; actualiza `window.KANDO.labels` en memoria tras cada cambio

### Documentación de la API (API First)

- Toda la app aspira a ser **API first**: cualquier funcionalidad nueva se expone primero como endpoint JSON bajo `/api/**`, y la UI Thymeleaf lo consume
- **Documentación automática vía Swagger UI** (springdoc-openapi): navegable en `/api-docs/ui`, spec cruda en `/api-docs`. Solo documenta `/api/**` (`springdoc.pathsToMatch`), no las páginas Thymeleaf
- Los endpoints se agrupan por dominio con `@Tag`/`@Operation(tags=...)` (Boards, Columns, Tasks, Labels, Profile) — inspirado en el explorador de Web API de SonarQube, con el resumen de cada operación visible sin desplegarla
- **Acceso desde el dropdown de perfil**: opción "API" (junto a "Editar columnas"), abre `/api-docs/ui` en pestaña nueva. Requiere sesión iniciada, como el resto de la app
- **Regla para nuevas funcionalidades**: todo endpoint nuevo o modificado bajo `/api/**` debe llevar `@Operation(summary = "...")` (y `tags = "..."` si el controlador mezcla varios recursos, como `BoardController`); no se documenta en un fichero aparte — la spec se genera del código en cada arranque

### App iOS

- App nativa SwiftUI en `ios/`, contra el servidor Kando. Se entra con la dirección del servidor, usuario y contraseña (HTTP Basic sobre `/api/**`; la contraseña se guarda en el llavero). Fuera de la red local el servidor necesita HTTPS
- Tableros: el nombre del tablero, en el título, es el selector; "Nuevo tablero" está en el menú `···` y al crearlo se abre. Columnas en páginas deslizables, arranque en `Hoy` si tiene tareas
- Tareas: alta rápida con `#etiqueta` o selector (cajetín fijo abajo del todo; la tarea nueva entra arriba de la columna), edición (título, notas, fecha límite, etiqueta, columna), borrar con confirmación
- **Menú y arrastre de tareas** (tareas y subtareas): mantener pulsada una tarjeta y soltar sin moverla abre el menú nativo de iOS con Editar, Añadir subtarea (solo tareas raíz), Mover a (submenú con las demás columnas) y Eliminar (con confirmación). Si se mueve el dedo sin soltar, la tarjeta se arrastra como copia flotante; cerca del borde izquierdo o derecho cambia de columna cada 0,7 s. Soltada en otra columna queda arriba (una subtarea pasa a tarea raíz); soltada en la suya se reordena, las raíces entre raíces y las subtareas entre sus hermanas
  - Gesto con `UILongPressGestureRecognizer` (`UIGestureRecognizerRepresentable`): un gesto de SwiftUI sobre las filas bloqueaba el scroll vertical, y el drag & drop del sistema se cancelaba al cambiar de página
  - El movimiento es optimista: la tarjeta aparece en destino al momento y la API se llama después; la recarga posterior la devuelve a su sitio si la petición falla
- **Acciones deslizando**: deslizar despacio una tarjeta descubre su acción ocupando todo el hueco (como WhatsApp). A la izquierda, Eliminar; a la derecha, en tareas raíz, Hacer subtarea (si está justo debajo de otra con la misma etiqueta y no tiene subtareas) o Nueva subtarea. A media distancia queda abierta, hasta el final se ejecuta, y al cambiar de columna se cierra. Un golpe rápido cambia de columna. Es un `UIPanGestureRecognizer` con prioridad sobre el paginador; no se usan `swipeActions`, que competían con él
- **Previsualización al arrastrar**: un hueco con borde discontinuo muestra dónde y cómo quedará la tarjeta al soltar, tanto en otra columna como en la suya al reordenar
- **Cajetín de nueva tarea**: uno solo para todo el tablero, flotante abajo (Liquid Glass en iOS 26) con el selector de etiqueta a la izquierda. No se mueve al cambiar de columna, conserva el texto a medias y crea en la columna visible
- **Crear tareas y subtareas**: la tarjeta aparece al momento y la API se llama después; si la petición falla desaparece y se devuelve el texto. Si no se elige etiqueta ni se escribe `#tag`, se usa la etiqueta cuyo nombre aparezca en el texto como palabra completa (sin distinguir mayúsculas ni acentos); si no aparece ninguna o aparecen varias, se avisa y no se pinta ni se envía nada; con un `#tag` que no coincide exactamente se espera al servidor, que es quien resuelve erratas
- **Marcar subtareas y eliminar**: el check cambia y la tarjeta borrada desaparece al momento; la API se llama después. Las subtareas de una tarea borrada pasan a raíz, como en el servidor
- **Aspecto**: el mismo que la web (tokens en `ios/Kando/Theme.swift`): papel en claro, neutros de Jira en oscuro, siguiendo la apariencia del sistema, sin selector en la app. Sentient en títulos y pestañas de columna, Space Mono en fechas y contadores (los `.woff2` de la web, en `ios/Kando/Fonts/`), SF en el resto. Fechas en rojo si han vencido y en ámbar si vencen hoy. Cada tarea y subtarea es una tarjeta separada con una franja del color de su etiqueta a la izquierda, las subtareas indentadas y pegadas a su tarea. `List` en estilo `.plain`: la agrupada impone esquinas muy redondas y en iOS 27 pierde un margen lateral en la primera y la última columna. La pestaña de la columna activa se centra, también la primera y la última
- **Caché de tableros**: el último estado de cada tablero se guarda en el teléfono. Al abrir la app o cambiar de tablero se pinta al momento y se refresca por detrás; los tableros nunca abiertos se precargan. Se borra al cerrar sesión
- **Errores de red**: si hay un tablero en pantalla, un refresco automático que falla (abrir la app, volver a ella, sondeo) no avisa y se reintenta solo. Sí se avisa si falla una recarga pedida a mano, una acción del usuario o no hay nada que mostrar
- **Buscar**: lupa arriba a la izquierda, que abre un campo por título, notas o etiqueta; si coincide una subtarea se muestra también su tarea padre
- **Opciones** (menú `···`): nuevo tablero, columnas (crear, renombrar, reordenar, eliminar avisando de que se borran sus tareas), etiquetas (crear, renombrar, color, eliminar), editar perfil (nombre, correo, usuario, contraseña), recargar y cerrar sesión
- Subtareas: crear (swipe o menú de la tarjeta) y marcar como hechas
- Se refresca al volver a primer plano, tirando hacia abajo y **cada 5 s en segundo plano silencioso**, así que los cambios hechos en la web aparecen solos
- Solo en la web: crear/renombrar/borrar tableros, historial, exportación, ordenar, reordenar tareas arrastrando dentro de una columna y colapso de tareas antiguas hechas
- Con firma gratuita de Apple la app caduca a los 7 días y hay que reinstalarla desde Xcode

### Autenticación

- Login con usuario/contraseña (Spring Security)
- Sesión persistente

### Setup / Migraciones

- `/setup`: página que ejecuta las migraciones de Flyway pendientes
- Se muestra automáticamente si la BD está vacía o hay migraciones nuevas
- **Reparar histórico**: si un fichero de migración ya aplicada cambió después (checksum mismatch — nunca debería pasar, pero puede ocurrir), aparece un botón "Reparar histórico de migraciones" que realinea el checksum guardado con el fichero actual, sin re-ejecutar ni tocar el esquema

---

## Decisiones de diseño tomadas

| Decisión | Razón |
|---|---|
| Etiqueta obligatoria en quick-add | Mantiene las tareas siempre clasificadas |
| Una sola etiqueta por tarea | Reduce complejidad visual y simplifica pickers, drag & drop y ordenación |
| Solo 1 nivel de subtareas | Evita complejidad de árbol; kanban es plano por naturaleza |
| Subtarea debe tener misma etiqueta que padre | Coherencia de contexto; permite filtrar padres disponibles |
| Edición inline sin botón guardar | UX más rápida; guardar en blur/Enter es el patrón esperado |
| 20 colores predefinidos | Paleta pastel heredada del tema anterior; en la franja se oscurecen para leerse sobre blanco |
| Botones navbar estilo Atlassian | Petición explícita del usuario; más cuadrados, tipografía 14px |
| Papelera en tarjeta (hover) | Acción destructiva; hover-reveal protege contra clics accidentales |
| Botón `+` en tarjeta | Flujo rápido para crear subtareas inline, sin interrumpir el tablero con otro modal |
| Pickers compactos tipo Jira | Evita listas desplegadas permanentes y reduce ruido visual en el modal |
| Toggle `A-Z` / `Z-A` por columna | Hace explícito el sentido de ordenación y evita clicks “a ciegas” |
| Fonts: Inter + DM Sans | Inter es el estándar de UI, DM Sans da carácter en headings |
| Ancho de columna en `localStorage`, no en servidor | Es preferencia visual del dispositivo, no dato del tablero; evita migración de BD para algo cosmético |

---

## Estado actual del código

### Backend (Java 25 / Spring Boot 4.0.6)
- `Board`: entidad de tablero (nombre, `owner`, posición); `BoardColumn` ahora pertenece a un `Board` vía `board_id`
- `BoardService`: además de lo de siempre, `resolveActiveBoard` (resuelve o crea el tablero activo y adopta columnas huérfanas pre-multi-tablero), `listBoards`, `createBoard`, `renameBoard`
- `BoardService`: lógica de tablero, tareas, subtareas, drag-and-drop, filtros visibles soportados por el DOM, ordenación por etiqueta asc/desc, cascada de etiqueta padre-hijas, completado de subtareas e historial de columnas
- `ColumnHistoryService`: persistencia y lectura del historial de columnas por tarea
- `LabelService`: CRUD de etiquetas con fuzzy matching (Levenshtein)
- `GlobalModelAdvice`: inyecta `appVersion` y `appBuildTime` en todos los modelos (vía `BuildProperties`, opcional)
- `OpenApiConfig`: metadatos (título, versión) de la spec OpenAPI servida por springdoc en `/api-docs` y `/api-docs/ui`
- `BoardController`: endpoints REST bajo `/api/**`
- `LabelController`: endpoints REST para etiquetas
- `ProfileController`: perfil de usuario y validaciones de login/nombre visible
- `ApiExceptionHandler`: convierte `IllegalArgumentException` en 400 JSON
- Validaciones: título requerido, etiqueta requerida al crear, sin sub-subtareas, etiqueta compartida padre-hijo, una sola etiqueta activa por tarea

### Frontend
- `board.html` + `board.js`: tablero principal con quick add, filtros combinados (título + etiqueta), pickers compactos, subtareas inline, checklist de completado de subtareas, drag-and-drop e historial visual de creación/movimientos; modal "Acerca de" con versión y build; modal de input propio (sin `prompt()` nativo), modal de confirmación propio (sin `confirm()` nativo, `showConfirmModal(title, message)`) y modal de aviso propio (sin `alert()` nativo, `showAlertModal(message, title)`) — usados en todas las confirmaciones/avisos del tablero. Regla del proyecto: nunca `confirm()`/`alert()`/`prompt()` nativos, ver CLAUDE.md
- `labels.html` + `labels.js`: gestión de etiquetas, rediseñada con edición inline y creación compacta; incluye su propia copia mínima de `showConfirmModal`/`showAlertModal` (página standalone, no comparte JS con `board.js`) para no depender de diálogos nativos
- `main.css`: única hoja de estilos, una sola capa; tokens en `:root` al principio
- `favicon.svg`: favicon SVG con el logo `◈` en color primario

### CI/CD
- `.github/workflows/build.yml`: build + test + SonarCloud + Docker (develop→`latest`, main→`master`+versión semántica). El job Docker solo corre si el quality gate pasa (`-Dsonar.qualitygate.wait=true`). Actions Docker pinadas a SHA completo.
- `.github/workflows/release.yml`: al mergear develop a main, strip SNAPSHOT en main y bump menor en develop automáticamente.
- Imagen Docker: multi-plataforma (`linux/amd64`, `linux/arm64`), base Alpine, usuario no-root.

### Tests
- Hay cobertura de servicio, controller e integración para tablero, etiquetas, auth, export, setup e historial
- Validación mínima habitual: `mvn -B test-compile` y los tests del área tocada

---

## Pendiente / posibles mejoras futuras

- [ ] Validar en dispositivo físico iPhone 17 Pro con Safari real además de emulación de viewport

---

## Workflow obligatorio para cambios de código

### Antes de generar código
1. Invocar el skill **`anthropic-skills:excentia-ai-rules-coding`** para aplicar las reglas de calidad Java (cobertura, diseño, logging, JavaDoc, complejidad).
2. Consultar el estado de Sonar en `sonarcloud_mariote` (proyecto `kando`) para conocer issues previos en la zona a tocar.

### Después de generar código
3. Analizar con `sonarcloud_mariote` y corregir **todos los issues CRITICAL/HIGH** antes de cualquier commit.
4. Ejecutar `mvn -B verify` y asegurar **100% de líneas nuevas/modificadas cubiertas** en tests.
5. Entregar matriz de cobertura por clase modificada.

### Ramas y commits
- Siempre trabajar en una rama `feature/<nombre>` desde `develop`. Nunca commitear directo a `develop` ni a `main`.
- El merge a `develop` lo hace el desarrollador tras revisión.
