'use client';

import { useState } from 'react';
import { Check, CheckCheck, ExternalLink, FileArchive, FileText, FileUp, Loader2, Lock, ScanLine, Trash2, Users } from 'lucide-react';
import {
  eliminarArchivoDocumento,
  firmarAreasCostoBeneficio,
  marcarPasoDocumento,
  subirArchivoDocumento,
  urlArchivoDocumento,
} from '@/services/api';
import { mensajeDeError, nombreUsuario, useUsuario } from '@/lib/hooks';
import { formatearFecha, hoyISO, indiceEstado } from '@/lib/constantes';
import {
  AREAS_COSTO_BENEFICIO,
  PASOS_DOCUMENTO,
  TIPOS_DOCUMENTO,
  bloqueoDesmarcar,
  bloqueoPaso,
  documentoCompleto,
  pasoHecho,
  pasosHechos,
} from '@/lib/documentos';
import { descargarPaqueteZ } from '@/lib/descargas';
import type { ArchivoDocumento, DocumentoConArchivos, PasoDocumento, TipoDocumento, Unidad } from '@/types/supabase';
import EscanerDocumento from '@/components/EscanerDocumento';
import { Insignia, Tarjeta } from '@/components/ui';

/**
 * Checklist documental obligatorio de la unidad: inventario operativo,
 * costo-beneficio y listado de refacciones, cada uno con firmado / escaneado /
 * cargado al sistema / cargado a Z (fecha y usuario) y sus archivos.
 */
export default function ChecklistDocumental({
  unidad,
  documentos,
  alCambiar,
  avisar,
}: {
  unidad: Unidad;
  documentos: DocumentoConArchivos[];
  /** Se llama después de cada cambio para recargar los documentos. */
  alCambiar: () => Promise<void>;
  avisar: { exito: (t: string) => void; error: (t: string) => void };
}) {
  const usuario = useUsuario();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [escaneando, setEscaneando] = useState<TipoDocumento | null>(null);
  const [zip, setZip] = useState<string | null>(null);

  const porTipo = new Map(documentos.map((d) => [d.tipo, d]));
  const quien = nombreUsuario(usuario);
  const totalArchivos = documentos.reduce((n, d) => n + d.archivos_documento.length, 0);

  const ejecutar = async (clave: string, accion: () => Promise<unknown>, exito?: string) => {
    setOcupado(clave);
    setConfirmar(null);
    try {
      await accion();
      await alCambiar();
      if (exito) avisar.exito(exito);
    } catch (err) {
      avisar.error(mensajeDeError(err));
    } finally {
      setOcupado(null);
    }
  };

  const cambiarArea = (doc: DocumentoConArchivos | undefined, area: string) => {
    const actuales = doc?.areas_firmadas ?? [];
    const nuevas = actuales.includes(area) ? actuales.filter((a) => a !== area) : [...actuales, area];
    const ordenadas = AREAS_COSTO_BENEFICIO.filter((a) => nuevas.includes(a));
    ejecutar(`area-${area}`, () => firmarAreasCostoBeneficio(unidad.id, ordenadas, ordenadas.length === AREAS_COSTO_BENEFICIO.length, quien));
  };

  const abrir = async (archivo: ArchivoDocumento) => {
    // Se abre la pestaña antes de pedir el enlace para que el navegador no la bloquee.
    const ventana = window.open('', '_blank');
    try {
      const url = await urlArchivoDocumento(archivo.ruta_storage);
      if (ventana) ventana.location.href = url;
      else window.location.assign(url);
    } catch (err) {
      ventana?.close();
      avisar.error(mensajeDeError(err));
    }
  };

  const paquete = async () => {
    setZip('…');
    try {
      await descargarPaqueteZ(unidad.unidad_eco, documentos, (h, t) => setZip(`${h}/${t}`));
    } catch (err) {
      avisar.error(mensajeDeError(err));
    } finally {
      setZip(null);
    }
  };

  const documentoEscaneando = TIPOS_DOCUMENTO.find((t) => t.valor === escaneando);

  return (
    <Tarjeta
      titulo="Checklist documental"
      icono={FileText}
      acciones={
        totalArchivos > 0 && (
          <button onClick={paquete} disabled={!!zip} title="Archivos con nombre estándar, listos para arrastrar a la carpeta Z" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900">
            {zip ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />}
            {zip ? `Paquete ${zip}` : 'Paquete para carpeta Z'}
          </button>
        )
      }
    >
      <div id="documentos" className="scroll-mt-24 space-y-4">
        {TIPOS_DOCUMENTO.map((info, n) => {
          const doc = porTipo.get(info.valor);
          const corresponde = indiceEstado(unidad.estado_unidad) >= indiceEstado(info.desde);
          const completo = documentoCompleto(doc);
          return (
            <div key={info.valor} className={`rounded-2xl p-4 ring-1 ${completo ? 'bg-emerald-50/50 ring-emerald-200' : corresponde ? 'bg-white ring-slate-200' : 'bg-slate-50 ring-slate-200/70'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900">
                    <span className="mr-1.5 text-amber-600">{String.fromCharCode(97 + n)})</span>
                    {info.nombre}
                  </p>
                  <p className="text-xs text-slate-500">{info.descripcion}</p>
                </div>
                {completo ? (
                  <Insignia clase="bg-emerald-100 text-emerald-800 ring-emerald-200"><CheckCheck className="h-3.5 w-3.5" /> Completo</Insignia>
                ) : corresponde ? (
                  <Insignia clase="bg-amber-50 text-amber-800 ring-amber-200">{pasosHechos(doc)} de {PASOS_DOCUMENTO.length} · faltante</Insignia>
                ) : (
                  <Insignia clase="bg-slate-100 text-slate-500 ring-slate-200">Desde «{info.desde}»</Insignia>
                )}
              </div>

              {/* Firmas de la junta (solo costo-beneficio) */}
              {info.valor === 'costo_beneficio' && (
                <div className="mt-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                      <Users className="h-4 w-4" /> Firmas ({doc?.areas_firmadas.length ?? 0}/{AREAS_COSTO_BENEFICIO.length})
                    </p>
                    {!pasoHecho(doc, 'firmado') && (
                      <button
                        onClick={() => ejecutar('junta', () => firmarAreasCostoBeneficio(unidad.id, AREAS_COSTO_BENEFICIO, true, quien), 'Costo-beneficio firmado en junta: la unidad ya se puede liberar.')}
                        disabled={!!ocupado}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {ocupado === 'junta' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />} Firmado en junta (las 7)
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {AREAS_COSTO_BENEFICIO.map((area) => {
                      const firmo = doc?.areas_firmadas.includes(area);
                      const bloqueada = firmo && (pasoHecho(doc, 'cargado_sistema') || pasoHecho(doc, 'cargado_z'));
                      return (
                        <button
                          key={area}
                          onClick={() => cambiarArea(doc, area)}
                          disabled={!!ocupado || bloqueada}
                          title={bloqueada ? 'Primero desmarca "cargado"' : firmo ? 'Quitar firma' : 'Marcar firma'}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition disabled:cursor-not-allowed ${firmo ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-100'}`}
                        >
                          {ocupado === `area-${area}` ? <Loader2 className="h-3 w-3 animate-spin" /> : firmo && <Check className="h-3 w-3" />} {area}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Pasos */}
              <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
                {PASOS_DOCUMENTO.map((paso) => {
                  const hecho = pasoHecho(doc, paso.valor);
                  const clave = `${info.valor}-${paso.valor}`;
                  // La firma del costo-beneficio se da con las 7 áreas, no con este botón.
                  const soloLectura = info.valor === 'costo_beneficio' && paso.valor === 'firmado';
                  const bloqueo = hecho ? bloqueoDesmarcar(doc, paso.valor) : bloqueoPaso(doc, paso.valor, info.valor);
                  const enConfirmacion = confirmar === clave;
                  const marcar = () =>
                    ejecutar(clave, () => marcarPasoDocumento(unidad.id, info.valor, paso.valor as PasoDocumento, !hecho, quien), hecho ? undefined : `${info.nombre}: ${paso.etiqueta.toLowerCase()}.`);
                  return (
                    <div key={paso.valor}>
                      {enConfirmacion ? (
                        <div className="flex h-full flex-col justify-center gap-1 rounded-xl bg-amber-50 p-2 text-center text-[11px] ring-1 ring-amber-200">
                          <span className="font-semibold text-amber-900">¿Desmarcar «{paso.corto}»?</span>
                          <div className="flex justify-center gap-1">
                            <button onClick={marcar} className="rounded bg-slate-900 px-2 py-0.5 font-bold text-white">Sí</button>
                            <button onClick={() => setConfirmar(null)} className="rounded px-2 py-0.5 font-semibold text-slate-600 hover:bg-white">No</button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => (hecho ? setConfirmar(clave) : marcar())}
                          disabled={!!ocupado || soloLectura || !!bloqueo}
                          className={`flex h-full w-full flex-col items-start rounded-xl p-2.5 text-left ring-1 transition disabled:cursor-not-allowed ${hecho ? 'bg-emerald-600 text-white ring-emerald-600 hover:bg-emerald-700 disabled:hover:bg-emerald-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50 disabled:bg-slate-50 disabled:text-slate-400'}`}
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold">
                            {ocupado === clave ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : hecho ? <Check className="h-3.5 w-3.5" /> : bloqueo ? <Lock className="h-3.5 w-3.5" /> : <span className="h-3.5 w-3.5 rounded-full ring-2 ring-slate-300" />}
                            {paso.etiqueta}
                          </span>
                          <span className={`mt-0.5 text-[10px] leading-tight ${hecho ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {hecho
                              ? `${formatearFecha(doc?.[`${paso.valor}_at`], true)} · ${doc?.[`${paso.valor}_por`] ?? ''}`
                              : soloLectura
                                ? 'Se marca con las 7 firmas'
                                : (bloqueo ?? 'Pendiente')}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Archivos */}
              <div className="mt-3 space-y-1.5">
                {doc?.archivos_documento.map((a) => (
                  <div key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs ring-1 ring-slate-200/70">
                    {a.origen === 'escaner' ? <ScanLine className="h-4 w-4 shrink-0 text-amber-600" /> : <FileUp className="h-4 w-4 shrink-0 text-slate-400" />}
                    <button onClick={() => abrir(a)} className="min-w-0 flex-1 truncate text-left font-semibold text-slate-700 hover:underline" title="Abrir">
                      {a.nombre}
                    </button>
                    <span className="hidden shrink-0 text-slate-400 sm:inline">
                      {a.paginas ? `${a.paginas} pág · ` : ''}{a.peso_kb} KB · {formatearFecha(a.created_at, true)} · {a.subido_por}
                    </span>
                    <button onClick={() => abrir(a)} className="rounded p-1 text-slate-400 hover:text-slate-700" aria-label="Abrir archivo"><ExternalLink className="h-3.5 w-3.5" /></button>
                    {confirmar === `borrar-${a.id}` ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <button onClick={() => ejecutar(`borrar-${a.id}`, () => eliminarArchivoDocumento(a), 'Archivo eliminado.')} className="rounded bg-red-600 px-2 py-0.5 font-bold text-white">Borrar</button>
                        <button onClick={() => setConfirmar(null)} className="rounded px-1.5 py-0.5 text-slate-500">No</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirmar(`borrar-${a.id}`)} disabled={!!ocupado} className="rounded p-1 text-slate-400 hover:text-red-600" aria-label="Eliminar archivo">
                        {ocupado === `borrar-${a.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button onClick={() => setEscaneando(info.valor)} disabled={!!ocupado} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50">
                    <ScanLine className="h-4 w-4" /> Escanear
                  </button>
                  <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 ${ocupado ? 'pointer-events-none opacity-50' : ''}`}>
                    {ocupado === `subir-${info.valor}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Subir PDF o foto
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) ejecutar(`subir-${info.valor}`, () => subirArchivoDocumento({ unidadId: unidad.id, tipo: info.valor, file, origen: 'archivo', usuario: quien }), 'Archivo adjuntado.');
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {documentoEscaneando && (
        <EscanerDocumento
          titulo={`${documentoEscaneando.nombre} · ${unidad.unidad_eco}`}
          nombreArchivo={`${unidad.unidad_eco}_${documentoEscaneando.archivo}_${hoyISO()}`}
          cono={unidad.unidad_eco}
          cerrar={() => setEscaneando(null)}
          alGuardar={async (pdf, paginas) => {
            await subirArchivoDocumento({ unidadId: unidad.id, tipo: documentoEscaneando.valor, file: pdf, origen: 'escaner', paginas, usuario: quien });
            await alCambiar();
            setEscaneando(null);
            avisar.exito(`${documentoEscaneando.nombre} escaneado (${paginas} página(s)).`);
          }}
        />
      )}
    </Tarjeta>
  );
}
