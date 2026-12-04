<p align="center">
  <img src="public/icons/icon.svg" alt="Icono de VisualCalc" width="112" height="112" />
</p>

<h1 align="center">VisualCalc</h1>

<p align="center">
  <strong>Calculadora visual en forma de grafo dirigido acíclico (DAG)</strong><br />
  Entradas independientes, nodos con varias fuentes y referencias entre resultados, todo recalculado al instante.
</p>

<p align="center">
  <img alt="Versión v0.5-beta" src="https://img.shields.io/badge/versi%C3%B3n-v0.5--beta-2563EB?style=for-the-badge" />
  <img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-0F172A?style=for-the-badge" />
  <img alt="PWA instalable" src="https://img.shields.io/badge/PWA-instalable-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white" />
</p>

<p align="center">
  <img alt="Angular 22" src="https://img.shields.io/badge/Angular%2022-DD0031?style=for-the-badge&logo=angular&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind%20CSS%204-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Dexie e IndexedDB" src="https://img.shields.io/badge/Dexie-IndexedDB-7C3AED?style=for-the-badge" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" />
  <img alt="PHP" src="https://img.shields.io/badge/PHP-777BB4?style=for-the-badge&logo=php&logoColor=white" />
</p>

VisualCalc es una calculadora visual con forma de grafo dirigido acíclico (DAG). Varias entradas independientes alimentan nodos de cálculo que pueden combinar varias fuentes y referenciar el resultado de cualquier nodo anterior. Todo se recalcula automáticamente al editar cualquier punto intermedio.

<p align="center">
  <a href="https://appvisualcalc.ideasypruebas2.es/">
    <img alt="Abrir VisualCalc" src="https://img.shields.io/badge/Ver%20la%20app%20en%20vivo-appvisualcalc.ideasypruebas2.es-2563EB?style=for-the-badge" />
  </a>
</p>

<p align="center">
  Puedes probar la aplicación en funcionamiento en
  <a href="https://appvisualcalc.ideasypruebas2.es/">https://appvisualcalc.ideasypruebas2.es/</a>.
</p>

## Capturas de pantalla

| Dashboard de operaciones | Mapa DAG del workspace |
| :---: | :---: |
| [![Dashboard de VisualCalc con la operación demo](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png) | [![Mapa DAG con entradas, nodos y referencias](docs/screenshots/workspace-map.png)](docs/screenshots/workspace-map.png) |
| Operaciones guardadas, búsqueda, formatos y copia de seguridad. | Entradas `x`/`y`, cálculo por capas y referencias discontinuas. |

<p align="center">
  <a href="docs/screenshots/node-editor.png">
    <img src="docs/screenshots/node-editor.png" alt="Editor de nodo con entradas, referencias, expresión y variable de salida" width="720" />
  </a>
</p>

<p align="center">
  <em>Editor de nodo: entradas directas con alias, referencias a variables de otros nodos, expresión y vista previa del resultado.</em>
</p>

## Funcionalidad

- **Entradas independientes** (`x`, `y`, `z`…) con su propio valor base.
- **Nodos con varias entradas directas**: cada fuente recibe un alias editable que se usa en la expresión.
- **Referencias entre nodos** mediante variables de salida únicas (`n1`, `n2`…): escribe la variable en una expresión y se dibuja una arista discontinua.
- **Propagación reactiva** mediante Angular Signals: cualquier cambio recalcula el grafo al instante.
- **Detección de ciclos** y bloqueo de borrado cuando el nodo es entrada o referencia de otro.
- **Dos vistas**: mapa DAG por capas con aristas SVG (pan/zoom, nodos colapsables) y lista plegable optimizada para móvil.
- **Edición de nodos** con operaciones simples (`+ − × ÷ ^ %`) o expresiones avanzadas; los nodos con varias entradas o referencias usan siempre expresión. Inserción de funciones y variables con un clic. Doble clic sobre una tarjeta o fila abre el editor.
- **Cuentas y sincronización multi-dispositivo** contra `appbackend.ideasypruebas2.es`: alta/login, sync automático, tombstones y resolución LWW.
- **Undo/redo** por operación.
- **Operaciones en IndexedDB** con autoguardado, duplicado, renombrado, exportación/importación JSON, copia de seguridad y Web Share.
- **Formatos por operación**: número, moneda (EUR, USD, GBP, MXN, COP, ARS) y porcentaje, con decimales configurables.
- **PWA instalable** con service worker **network-only**: no cachea nada, siempre sirve la última versión del servidor. Incluye guía de instalación iOS. El modo offline no está disponible por decisión de producto.
- **Dashboard de operaciones** como pantalla de inicio, con grid/lista, búsqueda y drawer de cambio rápido en el workspace.
- **Onboarding** de 5 pasos y operación demo sembrada una sola vez.
- Diseño responsive basado en la estética de FlipBlue (azul `#2563EB`, tarjetas blancas, Tailwind CSS 4).

## Stack

- Angular 22 standalone, zoneless y Signals.
- Tailwind CSS 4.
- Dexie (IndexedDB).
- `expr-eval` para expresiones avanzadas.
- `provideHttpClient` + backend PHP de sincronización (`appId: visualcalc`).
- Vitest para tests de dominio.
- Service worker propio network-only para la PWA (sin caché).

## Desarrollo

```bash
npm install
npm start          # http://localhost:4200
npm run build      # dist/visualcalc/browser
npm run test:ci
```

> En Windows, si el navegador externo no alcanza `localhost`, sirve con `npm start -- --host 0.0.0.0` y usa la IP de la máquina.

### Backend y proxy

- En desarrollo `environment.apiBaseUrl` es `/api` y `proxy.conf.json` lo redirige a `https://appbackend.ideasypruebas2.es`.
- En producción se usa directamente `https://appbackend.ideasypruebas2.es` mediante `fileReplacements`.
- El backend ya tiene `visualcalc` en `apps` y los orígenes CORS necesarios. No requiere cambios.

### PWA sin caché

`public/ngsw-worker.js` es un service worker propio que:

- Hace `fetch(..., { cache: 'no-store' })` en todas las peticiones GET: la app siempre usa la red.
- Borra en `activate` cualquier caché antigua y toma el control inmediatamente.
- No precachea ni cachea el app shell: **no hay modo offline**, pero un cambio desplegado se ve en la siguiente carga.
- Conserva el nombre `ngsw-worker.js` para que las instalaciones antiguas de Angular se actualicen solas al nuevo worker.
- Avisa con un toast accionable cuando se detecta una nueva versión del worker; la recarga es manual para no interrumpir una edición.

Funciona igual en `ng serve` y en producción. La instalación PWA requiere contexto seguro: `localhost` o HTTPS.

## Arquitectura

```
src/app/
  core/
    models/       Modelo de operación, nodos y resultados
    math/         Motor DAG, formato, catálogo de funciones y layout por capas
    services/     CalcStore, repositorio Dexie, PWA, toasts, confirmaciones, preferencias, SyncCoordinator
    sync/         Cliente de sincronización: modelos, proveedor HTTP, outbox, sesión y SyncService
    utils/        Descarga y compartición de JSON
  features/
    account/      Alta/login, estado de sincronización y gestión de cuenta
    dashboard/    Listado de operaciones, tarjetas y empty state
    workspace/    Cabecera, mapa SVG, lista móvil, tarjetas y editor de nodos
  shared/         Navbar, drawer de operaciones, toasts, diálogos, onboarding
```

### Modelo de datos

Cada operación es un documento con un mapa plano de nodos (`Record<string, CalcNode>`) y una lista de entradas raíz (`rootIds`), lo que permite guardados atómicos y exportación trivial. El grafo se resuelve en orden topológico dentro de un `computed`, por lo que la propagación es automática y determinista. Las dependencias se derivan de las entradas directas (`inputs`) y de los identificadores de la expresión que coinciden con variables de salida de otros nodos; no se persiste una lista de referencias separada.

Las operaciones antiguas (schema 1, basadas en un único padre) se migran al cargar al schema 2: la raíz pasa a ser una entrada y cada hijo conserva a su padre como entrada `x`, generando variables `n1`, `n2`… cuando faltan. El payload de sincronización viaja con `schemaVersion: 2`.

### Arranque

- `/` muestra siempre el dashboard de operaciones.
- `/account` gestiona la cuenta y la sincronización.
- `/calc/:id` abre una operación concreta y admite enlaces directos.
- Al volver de una operación se fuerza el guardado pendiente antes de navegar.
- Si la base está vacía en el primer arranque, se siembra una operación demo y se muestra como una tarjeta; nunca se abre automáticamente.
- La última operación abierta se marca con el badge “Última”.

### Cuentas y sincronización

- Cada usuario se registra contra `https://appbackend.ideasypruebas2.es` con `appId: visualcalc`.
- Cada operación se sincroniza como un documento independiente en la colección `operations`.
- La demo se marca como `sample` y nunca se sube a la nube.
- Las operaciones locales se vinculan automáticamente a la primera cuenta que se inicia en el dispositivo. Si el dispositivo ya se usó con otra cuenta, se pide confirmación antes de subir datos.
- Los borrados se guardan como tombstones para que no reaparezcan en otros dispositivos.
- La resolución de conflictos es Last-Write-Wins por operación.
- La sync se dispara al iniciar sesión, tras cambios locales (debounce), al recuperar foco/visibilidad, cada 5 minutos y manualmente desde `/account`.
- Si el servidor resuelve un documento como conflicto LWW, la versión local se descarta del outbox y se aplica la del servidor. No se reintenta indefinidamente.
- Si la cola queda atascada por cualquier otro motivo, `/account` ofrece **Descartar cambios pendientes** con confirmación.
- El outbox y la sesión se guardan en `localStorage`; las operaciones siguen en Dexie.

### Funciones de las expresiones

La ayuda integrada del editor (**Expresión → Funciones y ayuda**) documenta la firma, descripción y ejemplo de cada función. El catálogo `core/math/function-catalog.ts` es la fuente de verdad para la UI y el motor, y cada fila inserta su plantilla en la posición del cursor.

- Redondeo: `round`, `roundTo`, `ceil`, `floor`, `trunc`.
- Básicas: `abs`, `sign`, `sqrt`, `pow`.
- Comparación: `min`, `max`.
- Logaritmos y exponenciales: `exp`, `ln`, `log`, `log10`.
- Constantes: `x` (entrada), `PI`, `E`.

### Persistencia

- Dexie, base `VisualCalcDB`, tabla `sessions`.
- Autoguardado con debounce de 450 ms.
- Fallback en memoria si IndexedDB no está disponible, con aviso al usuario.
- Última operación recordada en `localStorage` para el badge del dashboard.

## Tests

Cubren el motor matemático (operaciones, expresiones, referencias, ciclos, errores propagados, precisión), la migración de sesiones, las dependencias y el layout DAG (capas, colapso, aristas de referencia), el catálogo completo de funciones, el formato de números y el outbox de sincronización.

## Créditos

Proyecto creado por [Manuel Cárdenas Thorlund](https://nuevasideas.es). Licencia MIT.
