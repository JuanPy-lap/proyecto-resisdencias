import type { DocumentoConArchivos, DocumentoUnidad, EstadoUnidad, PasoDocumento, TipoDocumento } from '@/types/supabase';
import { indiceEstado } from '@/lib/constantes';

// Checklist documental obligatorio por unidad (en este orden). Las mismas
// reglas viven en la BD (supabase/migraciones/005_checklist_documental.sql).

export const TIPOS_DOCUMENTO: {
  valor: TipoDocumento;
  nombre: string;
  /** Nombre corto para archivos (C-2499_CostoBeneficio_2026-12-22.pdf). */
  archivo: string;
  descripcion: string;
  /** Fase a partir de la cual el documento ya debe existir. */
  desde: EstadoUnidad;
}[] = [
  { valor: 'inventario', nombre: 'Inventario operativo', archivo: 'InventarioOperativo', descripcion: 'Al llegar la unidad. Lo firma el supervisor.', desde: 'Ingreso' },
  { valor: 'costo_beneficio', nombre: 'Costo-beneficio', archivo: 'CostoBeneficio', descripcion: 'Lo firman las 7 áreas en junta; con todas las firmas la unidad queda liberada.', desde: 'Espera de Liberación' },
  { valor: 'refacciones', nombre: 'Listado de refacciones', archivo: 'ListadoRefacciones', descripcion: 'Lo hacen los supervisores; se escanea cuando está capturado completo.', desde: 'Proceso' },
];

/** Deben coincidir con public.areas_costo_beneficio() en la BD. */
export const AREAS_COSTO_BENEFICIO = [
  'Coordinador de atención a cliente',
  'Coordinador operativo',
  'Valuador',
  'Jefe de compras',
  'Gerente administrativo',
  'Gerente operativo',
  'Coordinador de valuaciones',
];

export const PASOS_DOCUMENTO: { valor: PasoDocumento; etiqueta: string; corto: string }[] = [
  { valor: 'firmado', etiqueta: 'Firmado', corto: 'Firma' },
  { valor: 'escaneado', etiqueta: 'Escaneado', corto: 'Escaneo' },
  { valor: 'cargado_sistema', etiqueta: 'Cargado al sistema de la empresa', corto: 'Sistema' },
  { valor: 'cargado_z', etiqueta: 'Cargado a carpeta Z', corto: 'Carpeta Z' },
];

export function infoDocumento(tipo: TipoDocumento) {
  return TIPOS_DOCUMENTO.find((t) => t.valor === tipo)!;
}

export function pasoHecho(doc: Pick<DocumentoUnidad, `${PasoDocumento}_at`> | undefined, paso: PasoDocumento) {
  return !!doc?.[`${paso}_at`];
}

export function pasosHechos(doc: Pick<DocumentoUnidad, `${PasoDocumento}_at`> | undefined) {
  return PASOS_DOCUMENTO.filter((p) => pasoHecho(doc, p.valor)).length;
}

export function documentoCompleto(doc: Pick<DocumentoUnidad, `${PasoDocumento}_at`> | undefined) {
  return pasosHechos(doc) === PASOS_DOCUMENTO.length;
}

/**
 * Por qué no se puede marcar un paso (null si sí se puede). Refleja las reglas
 * de la BD para avisar antes de intentarlo.
 */
export function bloqueoPaso(doc: DocumentoConArchivos | undefined, paso: PasoDocumento, tipo: TipoDocumento): string | null {
  const tieneArchivo = (doc?.archivos_documento.length ?? 0) > 0;
  if (paso === 'firmado' && tipo === 'costo_beneficio') {
    const faltan = AREAS_COSTO_BENEFICIO.filter((a) => !doc?.areas_firmadas.includes(a));
    return faltan.length ? `Faltan firmas: ${faltan.join(', ')}` : null;
  }
  if (paso === 'escaneado' && !tieneArchivo) return 'Primero escanea o adjunta el archivo';
  if (paso === 'cargado_sistema' || paso === 'cargado_z') {
    if (!pasoHecho(doc, 'firmado')) return 'Necesita estar firmado';
    if (!tieneArchivo) return 'Necesita el archivo adjunto';
  }
  return null;
}

/** Por qué no se puede desmarcar un paso (null si sí se puede). */
export function bloqueoDesmarcar(doc: DocumentoUnidad | undefined, paso: PasoDocumento): string | null {
  if (paso === 'firmado' && (pasoHecho(doc, 'cargado_sistema') || pasoHecho(doc, 'cargado_z'))) {
    return 'Primero desmarca "cargado"';
  }
  return null;
}

/** Documentos que la unidad ya debería tener según su fase. */
export function documentosEsperados(estado: EstadoUnidad) {
  return TIPOS_DOCUMENTO.filter((t) => indiceEstado(estado) >= indiceEstado(t.desde));
}

/** Avance del checklist: pasos hechos de los documentos esperados y cuáles faltan. */
export function avanceDocumental(estado: EstadoUnidad, docs: Pick<DocumentoUnidad, 'tipo' | `${PasoDocumento}_at`>[]) {
  const esperados = documentosEsperados(estado);
  const porTipo = new Map(docs.map((d) => [d.tipo, d]));
  const incompletos = esperados.filter((t) => !documentoCompleto(porTipo.get(t.valor)));
  const hechos = esperados.reduce((n, t) => n + pasosHechos(porTipo.get(t.valor)), 0);
  return {
    esperados: esperados.length,
    completos: esperados.length - incompletos.length,
    pasosHechos: hechos,
    pasosTotales: esperados.length * PASOS_DOCUMENTO.length,
    incompletos,
    conFaltantes: incompletos.length > 0,
  };
}
