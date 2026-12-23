# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Proyecto

"NGR Taller": app web para el taller de reparación de tractocamiones RSAD (Corporativo Nugar), proyecto de residencias profesionales. Arma el expediente digital de cada unidad (identificada por su **número de cono**, columna `unidad_eco`): inventario físico, fotos por etapa (Ingreso/Proceso/Terminado), etiquetas QR por taller con fecha de retiro, y mapa del taller. La UI, los identificadores de dominio y los comentarios están en español; mantén esa convención.

Stack: Next.js 16 (App Router, Turbopack) + React 19.2 + TypeScript strict + Tailwind CSS v4 + Supabase (Postgres, Auth, Storage) vía `@supabase/ssr`. Iconos con `lucide-react`.

La raíz del repo git es `ProyectoResidencias/`; la app vive en `proyecto-residencias/`. Ejecuta todos los comandos desde aquí.

## Comandos

```bash
npm run dev        # http://localhost:3000
npm run build      # build de producción (también corre el chequeo de tipos)
npm run lint       # ESLint (next/core-web-vitals + typescript + react-hooks v7)
npx tsc --noEmit   # solo tipos
```

No hay framework de pruebas.

Configuración: copia `.env.example` a `.env.local` con `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Sin ellas la app no truena: `supabaseConfigurado` es `false`, el proxy deja pasar y cada página muestra `<AvisoConfiguracion />`. Base de datos: `supabase/schema.sql` es el esquema completo para una instalación nueva (tablas, trigger de fases, RLS, bucket). Si la BD ya tenía el esquema anterior, se corre la migración `supabase/migraciones/002_fases_qr_inventario.sql`. Ambos son idempotentes; cualquier cambio de esquema va en los dos y en `src/types/supabase.ts`.

## Arquitectura

Todas las páginas son Client Components que leen y escriben directo en Supabase con la anon key. La seguridad real son las políticas RLS (solo el rol `authenticated`).

- `src/proxy.ts`: es el "middleware" de Next 16. Refresca la sesión (cookies) con `createServerClient` y redirige a `/login?next=…` si no hay usuario. Solo `/login` es pública.
- `src/lib/supabase.ts`: cliente único `createBrowserClient<Database>` (sesión en cookies para que el proxy la vea) y `BUCKET_FOTOS`.
- `src/types/supabase.ts`: tipos escritos a mano que deben coincidir con `supabase/schema.sql`. Usa `type`, no `interface`, y declara `Relationships` por tabla; si no, supabase-js infiere `never` en insert/update. Los joins se tipan con `.overrideTypes<T[], { merge: false }>()` (`InventarioConDanos`, `EtiquetaQRConUnidad`, `FotografiaConUnidad`).
- `src/services/api.ts`: único lugar con consultas. Convención: `console.error('[funcion] …')` y lanzar `Error` con mensaje en español. Las operaciones de varios pasos hacen rollback manual (inventario→daños; Storage→fila de foto). Las fotos se comprimen en el navegador (`comprimirImagen`, import dinámico) y se guardan en `{unidad_id}/{etapa}/{timestamp}-{nombre}`.
- `src/lib/constantes.ts`: catálogos del dominio (fases, etapas de foto, vistas, talleres) con sus clases de Tailwind, helpers de fechas y `situacionRetiro()` de los QR. Las clases van como literales completos para que Tailwind las detecte.
- `src/lib/fases.ts`: tareas de cada fase (`tareasDeFase`), cuáles son obligatorias para avanzar y adónde lleva cada una. Lo usan el expediente y el dashboard («¿Qué sigue?»).
- `src/lib/hojaInventario.ts`: catálogo de la hoja física «INVENTARIO FÍSICO ESTADO UNIDAD» (Depto. Operativo RSAD) en sus 3 columnas y grupos. El formulario (`components/HojaInventario.tsx`) y el Excel (`lib/excelInventario.ts`, con exceljs) se generan desde ahí: para cambiar la hoja se edita solo ese archivo. Cada parte se guarda en `inventarios_ingreso.checklist` como `{cant, estado: B|R|M}` (o `{si}` en OTROS) y el encabezado en `datos_hoja`.
- `src/lib/hooks.ts`: `useDatos(cargador, clave?)` (carga con `{datos, setDatos, error, cargando, recargar}`; se recarga cuando cambia `clave`; usa `useEffectEvent`), `useUsuario`, `useAviso` (toasts) y `mensajeDeError`.
- `src/components/ui.tsx`: primitivas visuales compartidas (`Pagina`, `Encabezado`, `Tarjeta`, `Estadistica`, `Insignia`, `Vacio`, `Cargando`, `ErrorCarga`, `Aviso`, `Campo`, y las clases `claseInput`/`claseBoton*`). Reúsalas en lugar de repetir estilos.
- `DiagramaCamion.tsx`: las 5 vistas de la hoja (viewBox fijo 400x220, contenedor `aspect-[20/11]`); tocar pone una ✕ (golpe). Los golpes se guardan como `posicion_x/y` en % sobre ese contenedor: si cambias la proporción, los guardados se desalinean. `SvgHoja` arma la franja vistas + medidores LH/RH que se incrusta como PNG en el Excel.

Reglas de negocio:
- Fases: Ingreso → Espera de Liberación → Proceso → Control de Calidad → Entrega. Solo se avanza de una en una y nunca se regresa; lo impide el trigger `validar_fase_unidad` (que además llena `historial_estados` con fecha y correo del usuario), no solo la UI. Se avanza con `avanzarFase()` desde el expediente, cuando las tareas obligatorias de la fase están completas.
- QR: un mismo cono puede tener varios QR (uno por taller); el índice único parcial solo impide repetir cono + taller mientras el QR siga sin retirar. Cada QR guarda `fecha_colocacion` y `fecha_retiro_programada` (por defecto, la fecha compromiso de la unidad). Para pasar a Entrega hay que retirar todos.
- Fotos: las de Ingreso solo para unidades en Ingreso; Proceso para Proceso; Terminado para Proceso o Control de Calidad (`ETAPAS_FOTO[].fases`).
- Mapa (`/mapa-taller`): plano real del patio en `src/lib/plano.ts` (`AREAS_PLANO`, coordenadas en un lienzo 1000x660 que dibuja `components/PlanoTaller.tsx`). En los QR, `taller` es la especialidad (Mecánica, Laminado…) y `ubicacion_rack` es el taller físico del plano; `areaDeUbicacion()` lo reconoce aunque esté escrito distinto (alias, sin acentos ni "TALLER"). El formulario de QR guarda `nombre.toUpperCase()` del área. Semáforo con `nivelAlerta()`. Para reacomodar o agregar talleres se edita solo `AREAS_PLANO`.
- VIN: `src/lib/vin.ts` valida 17 caracteres sin I/O/Q y saca el año modelo del carácter 10 con la tabla de la empresa (2010-2039). Si el carácter no está en la tabla o no coincide con `anio_modelo`, solo avisa: nunca inventa ni corrige datos ya capturados (un VIN inválido heredado no impide guardar otros cambios).
- Checklist documental (migración 005, `src/lib/documentos.ts`, `components/ChecklistDocumental.tsx`): inventario operativo, costo-beneficio y listado de refacciones; cada uno con firmado / escaneado / cargado al sistema / cargado a Z (`<paso>_at`, `<paso>_por`) y archivos en el bucket PRIVADO `documentos-unidad` (se abren con `createSignedUrl`). Triggers: no se marca escaneado sin archivo ni cargado sin firma y archivo; el costo-beneficio solo queda firmado con las 7 áreas de `areas_costo_beneficio()` (mismas que `AREAS_COSTO_BENEFICIO`). `validar_fase_unidad` impide pasar a Proceso (liberar) sin el costo-beneficio firmado. Adjuntar un archivo marca escaneado. La lista de unidades muestra avance y filtro "con faltantes" (`avanceDocumental`).
- Escáner (`src/lib/escaner.ts`, `components/EscanerDocumento.tsx`): OpenCV.js desde jsDelivr (versión fija) para detectar la hoja, enderezar perspectiva y filtrar; aviso de borrosa/oscura; PDF con jsPDF; OCR opcional con tesseract.js para verificar el cono. `cargarOpenCV()` devuelve `{ cv }` envuelto: el módulo tiene un `then` que se resuelve a sí mismo y resolverlo directo congela la página. Sin OpenCV funciona en modo básico.
- Fichas de reparación (`/unidades/[id]/ficha`, `components/FichaReparacion.tsx`): formato RSAD, una por taller (laminado y mecánico), solo con la unidad liberada; se imprime con `window.print()` (reglas `@media print` en globals.css).
- Baja y PT (migración 006, `components/PanelBaja.tsx`): en cualquier etapa, con justificación y supervisor que autorizó, vía las funciones `registrar_baja` / `reactivar_unidad` (rpc), que también llenan `movimientos_baja`. `getUnidades()` excluye `pt_fecha` y `baja_fecha`; se ven en `/unidades?vista=pt`. Una unidad de baja/PT no cambia de fase. Las PT anteriores a la 006 no se tocaron: se muestran en el historial desde `pt_*`.

Los datos de la unidad se editan después del alta con `FormularioUnidad` en modo edición (prop `unidad`). Desde el expediente, Inventario abre `/unidades/[id]/inventario` (la hoja guardada en solo lectura: `HojaInventario` con prop `guardado`) y Fotos abre `/unidades/[id]/fotos` (todas por etapa + ZIP).

El flujo es guiado: el expediente (`/unidades/[id]`) enlaza a cada tarea con `?unidad=<id>` (`/inventario`, `/fotos?etapa=…`, `/qr-supervision`) y esas páginas regresan a `/unidades/[id]?hecho=…`. El inventario no está en el menú. `/camara` redirige a `/fotos` (next.config.ts). Las páginas que usan `useSearchParams` se envuelven en `<Suspense>` (el build lo exige).

`Navbar` es un export **default** (importarlo con llaves ya causó una pantalla en blanco). Se oculta en `/login` y en celular se vuelve una barra inferior. Para fotos remotas usa `next/image`: el host `*.supabase.co` ya está permitido en `next.config.ts`. Alias de import: `@/*` → `src/*`.
