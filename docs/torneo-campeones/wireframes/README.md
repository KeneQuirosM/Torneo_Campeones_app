# Wireframes de las 6 pantallas sin mockup (Fase 3 — borrador)

**Estado:** borrador para revisión del responsable. **No** están aprobados, **no** cierran la Fase 3 y **no** registran decisiones D3. Dependen de `../03-ux-ui.md` (§2.4) y de `../01-requisitos.md`.

## Qué son y qué no son

- Wireframes de **baja fidelidad** (SVG), coherentes con los mockups de Stitch (Q-14, referencia candidata) y con el prototipo V2 (`prototipo/`, no modificado, desechable).
- **Datos 100 % ficticios:** «Jugador n.º N», «Nombre interno ficticio NN», correos `*.invalid`, torneo «Liga Demo Norte». Sin datos personales reales.
- **Criterios visuales candidatos** (no son decisiones D3 ni acreditan RNF-02): azul `#021943`, oro `#FFD701`, blanco `#FCFEFE`; Red Hat Display / Instrument Sans / Red Hat Mono; naranja para «En juego» y verde para «Confirmado»; fecha `dd/mm/aaaa`; navegación móvil Inicio · Torneos · Posiciones · Partidos · Más; sin tiempo real en el MVP; sin modo oscuro; ayuda contextual integrada (ⓘ Ayuda · Aviso de privacidad). El oro se usa para una sola acción primaria por vista.
- **No** añaden funcionalidad ni campos públicos: Q-20 sigue pendiente (sin edad de corte, sin campos nuevos de jugadores; los menores se muestran como «Jugador n.º», PRV-02/PRV-04).
- Marcas numeradas (●) están **fuera** del marco de cada pantalla y se explican abajo. Los estados (vacío, carga, error, sin conexión, conflicto) se muestran como variantes dentro de cada lámina.
- Teclado y accesibilidad (aplican a todas): orden de tabulación = orden visual; foco visible de 3 px; objetivos táctiles ≥ 44 px; error asociado al campo con texto (no solo color); mensajes de estado anunciados (`role="status"`/`alert`); el cambio de pantalla mueve el foco al título; texto de contraste verificado en `03` §3.3. Verificación con dispositivos y lectores de pantalla sigue pendiente (`03` §8).

| Lámina | Pantalla | Archivo |
|---|---|---|
| W-01 | PA-05 Detalle de partido | `W-01-detalle-de-partido.svg` |
| W-02 | PA-07 Instalar la aplicación | `W-02-instalar-la-app.svg` |
| W-03 | PA-08 Inicio de sesión | `W-03-inicio-de-sesion.svg` |
| W-04 | PA-11 Creación de torneo (asistente de 5 pasos — **propuesta**) | `W-04-creacion-de-torneo.svg` |
| W-05 | PA-12 Equipos y plantillas | `W-05-equipos-y-plantillas.svg` |
| W-06 | PA-13 Usuarios y roles | `W-06-usuarios-y-roles.svg` |

## W-01 · Detalle de partido (PA-05) — público

Marcador, eventos **confirmados** (goles y tarjetas), compartir. Sin cronología ni «en vivo» (el estado «En juego» es una etiqueta, no tiempo real); sin identidad del editor (RF-PUB-03).

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | Barra superior con volver y compartir | RF-PUB-05 |
| 2 | Marcador con equipos; en juego muestra marcador provisional con etiqueta | RF-PUB-03, RD-RES |
| 3 | Estado del partido y «Resultado confirmado» (texto + ícono, no solo color) | RD-RES, §9 de `03` |
| 4 | Fecha `dd/mm/aaaa`, hora y sede | RNF-10 |
| 5 | Goles: jugador (n.º), equipo y minuto | RF-PUB-03, RD-EVT |
| 6 | Tarjetas | RF-PUB-03 |
| 7 | Aviso de menores («Jugador n.º» salvo autorización vigente) | PRV-02, PRV-04 |
| 8 | Hora de actualización y enlace al aviso de privacidad | RF-PUB-06, RF-PUB-08 |
| 9 | Navegación inferior (Partidos activo) | `03` §4 |
| 10 | Variante «En juego»: chip naranja, sin cronología | D3-06 pendiente |
| 11 | Estado de error: «Actualizar» | RF-PUB-07 |
| 12 | Estado vacío: «Sin tarjetas registradas» | RF-PUB-07 |
| 13 | Estado de carga (esqueleto) | RF-PUB-07 |
| 14 | Estado de error con «Reintentar» | RF-PUB-07 |
| 15 | Sin conexión: se muestra la versión guardada con la hora | RF-PUB-06 |
| 16 | 404 neutro (partido no visible indistinguible de inexistente) / en escritorio, panel «Compartir» con copiar enlace, compartir y QR del enlace estable | RF-PUB-04, RF-PUB-05 |

## W-02 · Instalar la aplicación (PA-07) — público

Guía por plataforma; sin permiso de notificaciones (RF-PWA-04); la instalación de escritorio no es requisito del MVP.

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | Encabezado de la guía | RF-PWA-01 |
| 2 | Selector Android · Chrome / iPhone · Safari (pestañas operables con flechas) | RF-PWA-01 |
| 3 | Pasos numerados con ilustraciones propias (marcadores de «captura») | RF-PWA-01 |
| 4 | «Instalar ahora» (solo si el navegador ofrece la instalación) | RF-PWA-01 |
| 5 | Qué ocurre al instalar: abre sin conexión con páginas ya visitadas; no se piden notificaciones | RF-PWA-02, RF-PWA-04 |
| 6 | Ayuda y aviso de privacidad integrados | RF-PUB-08 |
| 7 | iPhone: aviso «Use Safari» (iOS 16.4 o superior) | RF-PWA-01 |
| 8 | Pasos de Safari («Añadir a pantalla de inicio») | RF-PWA-01 |
| 9 | Estados: ya instalada · navegador no compatible · instalación cancelada · sin conexión | `03` §7 |
| 10 | Escritorio: copiar enlace y QR para continuar en el celular | RF-PUB-05 |

## W-03 · Inicio de sesión (PA-08) — acceso

Sin registro abierto: solo con invitación. Mensajes que no revelan si una cuenta existe.

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | Identidad de la app | RNF-02 (pendiente) |
| 2 | Correo (autocompletar y pegar permitidos) | RF-ACC, WCAG 3.3.8 |
| 3 | Contraseña con «Mostrar» | RF-ACC, WCAG 3.3.8 |
| 4 | «¿Olvidó su contraseña?» | RF-ACC |
| 5 | «Iniciar sesión» (acción primaria) | RF-ACC |
| 6 | Aviso: acceso solo por invitación | RF-ACC-02 |
| 7 | Ayuda y aviso de privacidad | RF-PUB-08 |
| 8 | Segundo factor: código pegable, sin pruebas cognitivas | RF-ACC-10 |
| 9 | «No puedo usar mi segundo factor» (recuperación) | RF-ACC-10 |
| 10 | Aviso de obligatoriedad según rol (dueño y organizadores; opcional para editores y delegados) | RF-ACC-10 |
| 11 | Rechazos: credenciales incorrectas (mensaje neutral) y demasiados intentos | RF-ACC |
| 12 | Sesión vencida: lo capturado sin conexión se conserva | OFF-23 |
| 13 | Cuenta no disponible (sin detalle del motivo) | RF-ACC |

## W-04 · Creación de torneo (PA-11) — panel

El asistente de **5 pasos es una propuesta** (Informe §8.2); los pasos y su contenido no están decididos. En el MVP: solo liga todos contra todos, puntos 3/1/0 y W.O. 3–0 fijos en la vista, sin campos públicos nuevos.

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | Progreso «Paso n de 5» con nombre del paso | HU-ORG-01 |
| 2 | Formato bloqueado «Liga» (MVP) | Q-18, RF-TOR |
| 3 | Vueltas (1 o 2) configurables antes de iniciar | HU-ORG-02 |
| 4 | Se crea en borrador: nada es público hasta publicar | RF-TOR, PRV |
| 5 | «Cancelar / Siguiente»; progreso guardado y validación por paso | WCAG 3.3.7 |
| 6 | Agregar equipo | RF-EQP |
| 7 | Error: nombre duplicado en el torneo | RF-EQP |
| 8 | Color del equipo (con nombre, no solo color) | `03` §3 |
| 9 | Resumen de revisión con «Cambiar» por sección | WCAG 3.3.7 |
| 10 | Aviso: los partidos se generan todos o ninguno | RD-REG |
| 11 | Éxito: «Quedó asignado como organizador de este torneo» | RF-ACC |
| 12 | Reglamento: puntos y criterios fijos en el MVP | RD-TAB |
| 13 | Criterios de desempate (orden visible) | RD-TAB |
| 14 | W.O.: el ganador debe tener más goles que el perdedor | RD-WO |
| 15 | Orden de los equipos: manual o sorteo | RF-TOR |
| 16 | Calendario con jornadas | RF-TOR |
| 17 | Vista previa (nada se guarda hasta confirmar) | RF-TOR |

## W-05 · Equipos y plantillas (PA-12) — panel

Los nombres internos solo los ven dueño, organizador y el delegado de ese equipo. No se pide fecha de nacimiento (PRV-04). La autorización de publicación del nombre es **solo metadato** (PRV-05); la app no almacena documentos de consentimiento.

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | «Inscribir equipo» | HU-ORG-03, RF-EQP |
| 2 | Equipo: estado (inscrito/retirado) y delegado | RF-EQP |
| 3 | Delegado con invitación pendiente | RF-ACC-02 |
| 4 | Aviso: nombres internos con visibilidad restringida | PRV-02 |
| 5 | Jugador adulto activo (dorsal, nombre interno, nombre público, posición) | RF-EQP |
| 6 | Menor sin autorización: se publica como «Jugador n.º» | PRV-02, PRV-04 |
| 7 | Pendiente de verificación (posible duplicado): no figura en plantillas públicas | HU-ORG-14 |
| 8 | Nombre público opcional; helper sobre menores | PRV-02 |
| 9 | ¿Es menor? Sí/No, sin fecha de nacimiento | PRV-04, Q-20 |
| 10 | Autorización: relación del otorgante y referencia (código), sin documentos | PRV-05 |
| 11 | Escritorio: maestro/detalle | `03` §6 |
| 12 | Tabla de plantilla con encabezados | WCAG 1.3.1 |
| 13 | Acciones por fila; cierre, mínimos/máximos y categorías por edad **pendientes** | Q-31 |

## W-06 · Usuarios y roles (PA-13) — panel

La matriz mostrada es un **extracto ilustrativo** de `01` §7 (la vigente es `01` §7). Las acciones visibles coinciden con el rol; la revocación explica su efecto.

| N.º | Elemento y comportamiento | Requisitos |
|---|---|---|
| 1 | Filtros por rol y estado | RF-ADM-05 |
| 2 | «Invitar usuario» | RF-ACC-02 |
| 3 | Usuario con rol, ámbito y estado (con texto) | RF-ADM-05 |
| 4 | Pendiente / revocado | RF-ACC |
| 5 | Rechazo: no puede invitarse a sí mismo | RF-ACC |
| 6 | Rol limitado por el rol de quien invita | `01` §7 |
| 7 | Ámbito; rol y ámbito fijos tras enviar | RF-ACC-02 |
| 8 | Resumen: vence en 7 días (**valor propuesto**), un solo uso, queda en el historial | RF-ACC-02, RF-AUD |
| 9 | Acciones: reenviar, cambiar asignaciones, revocar | RF-ADM-05 |
| 10 | Diálogo de revocación: efecto inmediato; «No se puede revocar al último dueño» | RF-ACC |
| 11 | Escritorio: tabla de usuarios | `03` §6 |
| 12 | Matriz de permisos (extracto ilustrativo) | `01` §7 |
| 13 | Detalle del usuario; designar segundo dueño con autenticación reforzada (flujo aparte) | RF-ACC-09 |

## Limitaciones

- Las referencias de requisitos son de trazabilidad para revisión; si una cita no coincide con la versión vigente de `01`, prevalece `01`.
- Fidelidad baja: tipografía, espaciado y colores son aproximaciones; no sustituyen un diseño final ni acreditan RNF-02.
- Pendientes: D3-01 a D3-10 (`03` §12), Q-14 (evidencia), Q-20, Q-31, pruebas con usuarios y dispositivos.
