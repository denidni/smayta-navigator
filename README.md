# SmaytaGo · app del conductor

App para los transportistas de **SmaytaGo**, el servicio de entregas
de [Smayta](https://smayta.com) en España y Argelia. El conductor ve los
viajes que le ofrecen cerca, los acepta, navega a la recogida y a la entrega,
y confirma con firma y fotos.

Está basada en **[Fleetbase Navigator](https://github.com/fleetbase/navigator-app)**
(versión 2.0.12), de Fleetbase Pte Ltd, con licencia
[AGPL-3.0](LICENSE.md). Este repositorio es público porque la licencia lo
exige: cualquier cambio que hagamos a la app se publica aquí, con la misma
licencia y manteniendo los avisos de autoría de Fleetbase. El README original
está en [README.fleetbase.md](README.fleetbase.md).

## Qué cambia respecto a Navigator

- Nombre, logo, colores e identificador de SmaytaGo.
- La conexión con el servidor de Fleetbase de Smayta ya viene puesta: el
  conductor no tiene que configurar nada.
- Idiomas: español, francés y árabe (además del inglés).
- Enlace al código fuente dentro de la app (lo pide la AGPL).
- GPS en segundo plano propio en Android (ver abajo), sin la licencia de pago
  de Transistorsoft.

El marketplace de Smayta habla con Fleetbase solo por su API; este repositorio
no lleva código de Smayta ni Smayta lleva código de Fleetbase.

## App común y país (13-12-2026)

Una sola app SmaytaGo, con identificador `com.smayta.transporte` y retorno
`smaytatransporte`, para España y Argelia. La primera apertura propone el
país por la región del dispositivo, sin GPS. La persona confirma o corrige
antes de cargar clientes, sesiones y conexiones. El país se conserva al
reabrir y no cambia por viajar o cambiar de idioma. No hay un cambio de país
durante la sesión; requiere una futura transición explícita y segura.

La API, Fleetbase, socket, almacenamiento y enlaces son los del país elegido.
Los datos DZ van a su instalación argelina. Un destino ausente o incompatible
bloquea el servicio, sin recurrir a España ni a Fleetbase Cloud. Los antiguos
datos locales se conservan; los dos mercados empiezan en almacenes separados,
con nuevo acceso, sin interpretar la sesión antigua como una cuenta nacional.
La ayuda y las guías enlazan la web nacional con el idioma de la persona.

## Configuración

1. Copia `.env.example` a `.env` y confirma los servidores de cada país.
2. Usa perfiles `ES_*` y `DZ_*` en el mismo binario. No incluyas claves
   secretas de servidor. El fichero de entorno no se publica en Git.
3. Configura la clave de mapas restringida a la app antes de publicar.
4. Para pruebas locales, `node scripts/configurar-pruebas.cjs comun` genera
   ambos perfiles. DZ no tiene todavía Fleetbase de pruebas: su continuación
   está deshabilitada hasta disponer de una instalación propia.

## Cola GPS y comprobaciones de esta adaptación

Android guarda cada cola por URL completa, incluido el conductor, y captura
URL y cabeceras juntas. La migración detiene el seguimiento antiguo, conserva
las posiciones en su destino original y aparta datos ilegibles. Nunca sigue
una redirección HTTP ni retira de la cola una respuesta de error. Al volver
a un APK anterior, su cola visible pertenece solo al destino actual.

En iOS, el adaptador detiene el seguimiento y consulta URL y número de
posiciones del SDK antes de configurar. Si cambia el destino y hay posiciones,
rechaza el cambio sin borrarlas. Falta validar este comportamiento en un iPhone
real; no se acredita un ensayo nativo iOS por pasar una prueba JavaScript.

Comprobado: 36 pruebas Jest (selector, fallo y reintento de país, configuración,
API, OAuth, permisos y protección iOS con SDK simulado). Prueba JVM real de
LocationRouting: migración, aislamiento ES/DZ y de conductores, credenciales,
confirmación sin perder nuevas posiciones, persistencia y límite de 100.
La prueba JVM está en android/app/src/test/java/io/fleetbase/navigator/location.
Android común compilado en 268340e (firma local, paquete de pruebas, sin claves de servidor).
El selector retira su propia pantalla de inicio antes de cargar la aplicación.
Sin comprobar aún: recorrido físico completo de la revisión actual, iPhone, alta/pedido y entrega real,
Fleetbase DZ de pruebas, conectividad y credenciales de producción.

## GPS en segundo plano

Navigator usa el plugin `react-native-background-geolocation` de Transistorsoft,
que en Android pide una licencia de pago para las versiones publicadas. En
Android lo hemos sustituido por un módulo propio y libre
(`android/app/src/main/java/io/fleetbase/navigator/location`):

- Mientras el conductor está conectado, un servicio con aviso fijo («Ubicación
  en uso») sigue su posición con el GPS y la red del propio Android, también
  con la app en segundo plano o cerrada.
- El teléfono envía cada posición (cada 10 m, y la última cada minuto si está
  quieto) directamente al servidor de Fleetbase (`drivers/{id}/track`). Sin
  cobertura guarda hasta 100 posiciones y las manda al volver.
- Al desconectarse o cerrar sesión se para. Tras reiniciar el teléfono vuelve
  solo si la ubicación está en «Permitir siempre»; si no, al abrir la app.
- No necesita Google Play Services ni ninguna clave.

En iOS se sigue usando el plugin de Transistorsoft, que allí es gratuito.
La app llama a los dos igual (`src/utils/background-location*.js`).

## Compilar

Igual que Navigator (ver [README.fleetbase.md](README.fleetbase.md)):

```bash
yarn install
yarn android   # o: yarn pod:install && yarn ios
```

Para Google Play hace falta una cuenta de desarrollador de Google; para la App
Store, una de Apple.

## Licencia

GNU Affero General Public License v3.0 o posterior ([LICENSE.md](LICENSE.md)).
Copyright © Fleetbase Pte Ltd por Navigator; los cambios de Smayta, con la
misma licencia.

## Perfiles nacionales de pruebas

`node scripts/configurar-pruebas.cjs es` (o `dz`) genera `.env.pruebas-es` o `.env.pruebas-dz` y un Firebase ficticio. No lee credenciales ni sobrescribe una configuración Firebase ajena. Compila en un checkout de pruebas separado:

```bash
ENVFILE=.env.pruebas-es ./android/gradlew --project-dir android assemblePreview
```

Android añade `.pruebas` al identificador; la variante lleva JavaScript incluido y firma local de depuración. No es una versión para las tiendas. iOS toma el identificador nacional desde el perfil; CI solo prepara simuladores sin firma.

| País | Identificador base | Esquema de retorno |
| --- | --- | --- |
| España | com.smayta.transporte | smaytatransporte |
| Argelia | com.smayta.transporte.dz | smaytatransporte-dz |

Estos perfiles usan los servidores de pruebas y dejan vacía la clave Fleetbase; mapas y Firebase son ficticios. Compilar no demuestra acceso del conductor, entregas, GPS, notificaciones ni pagos. Estas funciones necesitan su ensayo con dispositivos y una configuración de servicio aprobada. El cliente rechaza una API Smayta del otro país o un identificador incoherente.

La marca mantiene la S existente y usa `#C0571A`. Los SVG en `assets/brand` son las fuentes; `node scripts/exportar-marca.cjs` exporta los PNG de Android, iOS y las fichas. Conserva los iconos monocromos de notificación.

### Reproducir la prueba JVM de las colas

La prueba no necesita red ni Android: compila LocationRouting.kt y
LocationRoutingTest.kt con el compilador Kotlin JVM y ejecuta
io.fleetbase.navigator.location.LocationRoutingTestKt con kotlin-stdlib en
el classpath. En esta revisión se ejecutó con Kotlin 2.0.21 y JDK 21. Comprueba
migración, aislamiento ES/DZ y de conductores, captura de credenciales,
confirmación sin perder nuevas posiciones, persistencia y límite de cola.

### Idioma de las páginas web

El prefijo de ruta web es el país (es/dz), no el idioma. Las variables nacionales SMAYTA_WEB_URL_ES/EN/FR/AR permiten indicar únicamente webs de idiomas ya desplegadas en ese país. Si no existe esa composición, se abre la web nacional predeterminada y el botón indica su idioma; no se inventa una web de otro país. El despliegue de todas las composiciones sigue pendiente de su aceptación L09.


### Clave pública de Navigator

El acceso del conductor se tramita mediante teléfono y código en la API Smayta del país elegido. La app solo recibe la sesión personal de un conductor activo y vinculado; no necesita una clave de organización de Fleetbase. El SDK y los proveedores de conductor se montan después de validar esa sesión y su instalación. El alta, la cuenta, los documentos y el saldo Smayta siguen disponibles antes de entrar como conductor.

La compilación Android e iOS rechaza variables no vacías de credenciales Fleetbase y secretos de servidor. La API debe habilitar expresamente SMAYTAGO_LOGIN_APP tras validar el piloto; está apagado por defecto. Un país sin servicio muestra el acceso como indisponible y conserva la ayuda y el alta.

Comprobado en esta adaptación: 50 pruebas Jest en 16 suites; arranque sin proveedores del conductor hasta recibir sesión personal nacional, aislamiento de país, respuesta 401 tardía y guard de entorno. Android 466cc4a compilado e instalado en Samsung SM-F936B (Android 16): arranque sin error del SDK, España conservada y ayuda/alta visibles; acceso del servidor todavía deshabilitado. Sin comprobar: SMS real, sesión real de conductor, alta completa, entrega, GPS y notificaciones. iOS no se ha compilado en Windows.

Revisión coordinada: la app usa el mismo formato de sesión personal que la API nacional; se rechazan guiones y guiones bajos en la parte secreta del token antes de construir el SDK. Comprobado con una prueba de contrato y la batería completa Jest.

El alta conserva el país elegido en la app y lo muestra como dato de solo lectura. Dos pruebas de componente verifican el envío ES/DZ, el ejemplo de teléfono y la ausencia de otro selector de mercado; el país emisor del documento de identidad permanece independiente.


## Cuenta Smayta y sesión conservada (candidato L02)

La cuenta propia usa Keychain/Keystore mediante react-native-keychain. La copia anterior de su token en MMKV se migra únicamente después de guardarla en el almacén seguro. Los errores de escritura se propagan; un registro ilegible no recupera otra cuenta ni otro país. Una autenticación primaria correcta puede reemplazar su propio registro local dañado.

Cuando el servidor nacional entrega app_session_enrollment, el cliente canjea ese pase por la sesión de SmaytaGo y conserva su renovación. Guarda el nonce antes de cada POST, recupera el mismo intento tras un corte, evita respuestas atrasadas y mantiene un marcador cerrado si se sale sin red. No almacena credenciales de organización. La sesión de la cuenta Smayta es distinta del token técnico personal del conductor en Fleetbase: el puente entre ambas sigue pendiente y no se ha habilitado el acceso a viajes.

Comprobado en laboratorio: pruebas de protocolo, migración del token, cliente real de contraseña/canje social, separación nacional y pruebas/producción. Sin comprobar todavía: reapertura autenticada en un teléfono, Keychain de iPhone, huella/Face ID y SSO personal con Fleetbase. El APK a08cd28 es una evidencia anterior de apertura, no una prueba de esta ampliación. El backend sigue apagado por defecto y este candidato no publica apps en Apple/Google.

### Cierre y concurrencia de la sesión (13-12-2026)

Se normaliza el origen de API antes de guardar su ámbito nacional. Si un alta responde después de salir o falla su persistencia, se intenta revocar la credencial recibida sin enviarla a otro país. Una sesión anterior se revoca después de guardar su sustituta. El cierre se mantiene durante una escritura en vuelo. Las revocaciones pendientes se reintentan al arrancar tras elegir país, volver a primer plano y recibir una respuesta de la API nacional; no se montan proveedores del conductor para ese trabajo.

Comprobado: 89 pruebas Jest en 23 suites, incluidas las regresiones reproducidas de origen, escritura, respuesta tardía y reconexión. La prueba de entrada monta el observador con la API sustituida por un proveedor ficticio. Esto no acredita una sesión reabierta ni biometría en un teléfono; el APK 048d7eb se ha compilado, actualizado con la misma firma y abierto en el Samsung hasta Mi cuenta vacía. Esto acredita instalación y apertura; la reapertura autenticada sigue sin comprobar. El puente de conductor y el acoplamiento de su token técnico siguen pendientes; no se activa el servicio.

## Foto de la carga indicada por el cliente

En los viajes asignados, el visor consulta la foto con la cuenta Smayta del conductor y la API del país. Requiere la actualización correspondiente del servidor Smayta. Fleetbase anuncia que existe una foto, sin incluir la imagen ni un enlace público. El botón aparece solo para viajes que tengan esa marca.
