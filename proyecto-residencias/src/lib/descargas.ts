import type { DocumentoConArchivos, FotografiaUnidad } from '@/types/supabase';
import { descargarArchivoDocumento } from '@/services/api';
import { infoDocumento } from '@/lib/documentos';

/**
 * Descarga todas las fotos de una unidad en un ZIP organizado por etapa:
 *   C-2499_expediente.zip / Ingreso / Frontal_01.jpg ...
 * jszip y file-saver se importan dinámicamente para no cargarlos en cada página.
 */
export async function descargarExpedienteZip(
  unidadEco: string,
  fotos: FotografiaUnidad[],
  alProgresar?: (hechas: number, total: number) => void
) {
  const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
  const zip = new JSZip();
  const contadores = new Map<string, number>();

  let hechas = 0;
  for (const foto of fotos) {
    const respuesta = await fetch(foto.url_publica);
    if (!respuesta.ok) throw new Error(`No se pudo descargar ${foto.ruta_storage}`);
    const blob = await respuesta.blob();

    const seccion = (foto.seccion || 'General').replace(/[^\wáéíóúñÁÉÍÓÚÑ -]+/g, '');
    const clave = `${foto.etapa}/${seccion}`;
    const n = (contadores.get(clave) ?? 0) + 1;
    contadores.set(clave, n);
    const extension = foto.ruta_storage.split('.').pop() || 'jpg';

    zip.folder(foto.etapa)!.file(`${seccion}_${String(n).padStart(2, '0')}.${extension}`, blob);
    alProgresar?.(++hechas, fotos.length);
  }

  const contenido = await zip.generateAsync({ type: 'blob' });
  saveAs(contenido, `${unidadEco}_expediente.zip`);
}

/**
 * Paquete para la carpeta Z: todos los archivos del checklist documental con
 * nombre estándar (C-2499_CostoBeneficio_2026-12-22.pdf), listos para arrastrar.
 * El navegador no puede escribir en una carpeta de red, por eso se descarga.
 */
export async function descargarPaqueteZ(
  cono: string,
  documentos: DocumentoConArchivos[],
  alProgresar?: (hechas: number, total: number) => void
) {
  const [{ default: JSZip }, { saveAs }] = await Promise.all([import('jszip'), import('file-saver')]);
  const zip = new JSZip();
  const archivos = documentos.flatMap((d) =>
    [...d.archivos_documento]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((a, i, todos) => ({ a, tipo: d.tipo, sufijo: todos.length > 1 ? `_${i + 1}` : '' }))
  );
  let hechas = 0;
  for (const { a, tipo, sufijo } of archivos) {
    const extension = a.nombre.includes('.') ? a.nombre.split('.').pop() : a.mime.split('/').pop();
    zip.file(`${cono}_${infoDocumento(tipo).archivo}_${a.created_at.slice(0, 10)}${sufijo}.${extension}`, await descargarArchivoDocumento(a.ruta_storage));
    alProgresar?.(++hechas, archivos.length);
  }
  saveAs(await zip.generateAsync({ type: 'blob' }), `${cono}_documentos_carpeta_Z.zip`);
}
