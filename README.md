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
- Ofertas de viaje a pantalla completa con cuenta atrás, tono propio
  (`smayta_oferta.wav`) y vibración, como en las apps de reparto grandes
  (`src/components/OfferAlertHost.tsx`). La oferta en exclusiva de Smayta
  dura lo que diga el servidor (`GET /store/transporte/transportista/oferta`,
  2 minutos) y se puede rechazar para que pase enseguida al siguiente; la
  abierta a todos suena 30 segundos y luego sigue en la lista. Solo con el
  conductor conectado.

El marketplace de Smayta habla con Fleetbase solo por su API; este repositorio
no lleva código de Smayta ni Smayta lleva código de Fleetbase.

## Configuración

1. Copia `.env.example` a `.env`.
2. Verifica con el administrador de Fleetbase las credenciales y permisos
   necesarios para el alta del conductor. No incluyas una clave secreta de
   servidor en la app ni en sus artefactos. El `.env` no se sube a Git.
3. Para el mapa, `GOOGLE_MAPS_API_KEY`.

Antes de publicar, cambia `FLEETBASE_HOST` y `SOCKETCLUSTER_HOST` al servidor
definitivo. `APP_IDENTIFIER` no se puede cambiar después de publicar la app.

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

## Cobrar con SmaytaPay acercando los móviles

En la entrega de un viaje en efectivo, «Cobrar con SmaytaPay» enseña el enlace
de pago que da la API de Smayta (`/store/transporte/transportista/cobros`):

- **Android con NFC**: el móvil hace de etiqueta NFC de solo lectura (HCE, NFC
  Forum Type 4) mientras la pantalla está abierta y el enlace no ha caducado
  (`android/app/src/main/java/io/fleetbase/navigator/cobro`). No lee al otro
  móvil ni emula una tarjeta de pago.
- **iPhone, o sin NFC**: el código QR de la misma pantalla.

La lectura de la etiqueta tiene pruebas sin móvil:
`./gradlew :app:testPreviewUnitTest --tests '*cobro*'`. El NFC de verdad hay que
probarlo con dos móviles.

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
