'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Crop,
  FileCheck2,
  ImagePlus,
  Loader2,
  RotateCw,
  ScanSearch,
  Trash2,
  X,
} from 'lucide-react';
import {
  FILTROS_ESCANEO,
  cargarImagen,
  cargarOpenCV,
  detectarHoja,
  esquinasPorDefecto,
  generarPDF,
  medirCalidad,
  procesarPagina,
  verificarConoOCR,
  type Calidad,
  type FiltroEscaneo,
  type Punto,
} from '@/lib/escaner';
import { mensajeDeError } from '@/lib/hooks';
import { claseBotonAcento, claseBotonSecundario } from '@/components/ui';

type Pagina = {
  id: string;
  fuente: HTMLCanvasElement;
  esquinas: Punto[];
  detectada: boolean;
  filtro: FiltroEscaneo;
  rotacion: number;
  resultado: HTMLCanvasElement;
  miniatura: string;
  calidad: Calidad;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

/** Editor de las 4 esquinas sobre la foto original (se arrastran con el dedo o el mouse). */
function EditorEsquinas({ pagina, alCambiar }: { pagina: Pagina; alCambiar: (esquinas: Punto[]) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [arrastrando, setArrastrando] = useState<number | null>(null);
  const { width: w, height: h } = pagina.fuente;
  // Se convierte una sola vez: rehacerlo en cada movimiento del dedo vuelve lento el arrastre.
  const imagen = useMemo(() => pagina.fuente.toDataURL('image/jpeg', 0.8), [pagina.fuente]);
  const radio = Math.max(w, h) * 0.025;

  const mover = (e: React.PointerEvent<SVGSVGElement>) => {
    if (arrastrando === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    // El SVG respeta la proporción de la foto (xMidYMid meet): se calcula la escala real.
    const escala = Math.min(rect.width / w, rect.height / h);
    const offX = (rect.width - w * escala) / 2;
    const offY = (rect.height - h * escala) / 2;
    const x = Math.min(w, Math.max(0, (e.clientX - rect.left - offX) / escala));
    const y = Math.min(h, Math.max(0, (e.clientY - rect.top - offY) / escala));
    alCambiar(pagina.esquinas.map((p, i) => (i === arrastrando ? { x, y } : p)));
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${w} ${h}`}
      className="h-full w-full touch-none select-none"
      onPointerMove={mover}
      onPointerUp={() => setArrastrando(null)}
      onPointerLeave={() => setArrastrando(null)}
    >
      <image href={imagen} width={w} height={h} />
      <polygon points={pagina.esquinas.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(245,158,11,0.15)" stroke="#f59e0b" strokeWidth={radio * 0.25} />
      {pagina.esquinas.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={radio}
          fill="#f59e0b"
          stroke="#fff"
          strokeWidth={radio * 0.25}
          className="cursor-grab"
          onPointerDown={(e) => {
            e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
            setArrastrando(i);
          }}
        />
      ))}
    </svg>
  );
}

/**
 * Escáner de documentos en el navegador: fotos → hoja detectada y enderezada →
 * filtro → aviso de calidad → varias páginas → PDF. OCR opcional del cono.
 */
export default function EscanerDocumento({
  titulo,
  nombreArchivo,
  cono,
  cerrar,
  alGuardar,
}: {
  titulo: string;
  nombreArchivo: string;
  cono: string;
  cerrar: () => void;
  alGuardar: (pdf: File, paginas: number) => Promise<void>;
}) {
  const [cv, setCv] = useState<CV | null>(null);
  const [estadoCV, setEstadoCV] = useState<'cargando' | 'listo' | 'sin-cv'>('cargando');
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocr, setOcr] = useState<{ encontrado: boolean; extracto: string } | null>(null);

  useEffect(() => {
    let vigente = true;
    cargarOpenCV()
      .then(({ cv: modulo }) => {
        if (!vigente) return;
        // Como función: React no debe tratar al módulo (que tiene `then`) como valor especial.
        setCv(() => modulo);
        setEstadoCV('listo');
      })
      .catch(() => vigente && setEstadoCV('sin-cv'));
    return () => {
      vigente = false;
    };
  }, []);

  const terminar = (p: Omit<Pagina, 'resultado' | 'miniatura'>): Pagina => {
    const resultado = procesarPagina(cv, p.fuente, p.esquinas, p.filtro, p.rotacion);
    const mini = document.createElement('canvas');
    const escala = 360 / Math.max(resultado.width, resultado.height);
    mini.width = Math.round(resultado.width * escala);
    mini.height = Math.round(resultado.height * escala);
    mini.getContext('2d')!.drawImage(resultado, 0, 0, mini.width, mini.height);
    return { ...p, resultado, miniatura: mini.toDataURL('image/jpeg', 0.7) };
  };

  const agregar = async (archivos: FileList | null) => {
    if (!archivos?.length) return;
    setOcupado('Procesando fotos…');
    setError(null);
    setOcr(null);
    try {
      const nuevas: Pagina[] = [];
      for (const archivo of Array.from(archivos)) {
        if (!archivo.type.startsWith('image/')) continue;
        const fuente = await cargarImagen(archivo);
        const detectadas = cv ? detectarHoja(cv, fuente) : null;
        nuevas.push(
          terminar({
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            fuente,
            esquinas: detectadas ?? esquinasPorDefecto(fuente.width, fuente.height),
            detectada: !!detectadas,
            filtro: 'documento',
            rotacion: 0,
            calidad: medirCalidad(cv, fuente),
          })
        );
      }
      setPaginas((p) => [...p, ...nuevas]);
      // Si no se encontró la hoja, se abre el editor para ajustar las esquinas.
      if (nuevas.length === 1 && !nuevas[0].detectada) setEditando(nuevas[0].id);
    } catch (err) {
      setError(mensajeDeError(err));
    } finally {
      setOcupado(null);
    }
  };

  const actualizar = (id: string, cambios: Partial<Pick<Pagina, 'esquinas' | 'filtro' | 'rotacion'>>, reprocesar = true) =>
    setPaginas((ps) => ps.map((p) => (p.id === id ? (reprocesar ? terminar({ ...p, ...cambios }) : { ...p, ...cambios }) : p)));

  const mover = (i: number, delta: number) =>
    setPaginas((ps) => {
      const copia = [...ps];
      const [p] = copia.splice(i, 1);
      copia.splice(i + delta, 0, p);
      return copia;
    });

  const verificar = async () => {
    if (!paginas.length) return;
    setOcupado('Leyendo el texto (OCR)… 0 %');
    try {
      setOcr(await verificarConoOCR(paginas[0].resultado, cono, (pct) => setOcupado(`Leyendo el texto (OCR)… ${pct} %`)));
    } catch (err) {
      setError(`No se pudo leer el texto: ${mensajeDeError(err)}`);
    } finally {
      setOcupado(null);
    }
  };

  const guardar = async () => {
    setOcupado('Generando PDF…');
    setError(null);
    try {
      const pdf = await generarPDF(paginas.map((p) => p.resultado), nombreArchivo);
      setOcupado(`Subiendo PDF (${Math.round(pdf.size / 1024)} KB)…`);
      await alGuardar(pdf, paginas.length);
    } catch (err) {
      setError(mensajeDeError(err));
      setOcupado(null);
    }
  };

  const enEdicion = paginas.find((p) => p.id === editando);
  const conAvisos = paginas.filter((p) => p.calidad.borrosa || p.calidad.oscura).length;

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-slate-950 text-white">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-400">Escáner</p>
          <p className="truncate font-semibold">{titulo}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-slate-400 sm:block">
            {estadoCV === 'cargando' ? 'Cargando detector de hojas…' : estadoCV === 'listo' ? 'Detección automática activa' : 'Modo básico (sin detector)'}
          </span>
          <button onClick={cerrar} disabled={!!ocupado} className="rounded-lg p-2 hover:bg-white/10" aria-label="Cerrar escáner">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {enEdicion ? (
        /* --- Ajuste de una página --- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 p-3">
            <EditorEsquinas pagina={enEdicion} alCambiar={(esquinas) => actualizar(enEdicion.id, { esquinas }, false)} />
          </div>
          <div className="space-y-3 border-t border-white/10 p-4">
            <p className="text-center text-xs text-slate-400">
              {enEdicion.detectada ? 'Hoja detectada. ' : 'No se detectó la hoja: '}arrastra los puntos naranjas a las esquinas del documento.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {FILTROS_ESCANEO.map((f) => (
                <button
                  key={f.valor}
                  title={f.ayuda}
                  onClick={() => actualizar(enEdicion.id, { filtro: f.valor }, false)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${enEdicion.filtro === f.valor ? 'bg-amber-500 text-slate-950 ring-amber-500' : 'ring-white/20 hover:bg-white/10'}`}
                >
                  {f.etiqueta}
                </button>
              ))}
              <button onClick={() => actualizar(enEdicion.id, { rotacion: enEdicion.rotacion + 90 }, false)} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-white/20 hover:bg-white/10">
                <RotateCw className="h-3.5 w-3.5" /> Girar
              </button>
            </div>
            <div className="flex justify-center gap-2">
              <button onClick={() => actualizar(enEdicion.id, { esquinas: esquinasPorDefecto(enEdicion.fuente.width, enEdicion.fuente.height) }, false)} className="rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-white/20 hover:bg-white/10">
                Restablecer
              </button>
              <button
                onClick={() => {
                  actualizar(enEdicion.id, {});
                  setEditando(null);
                }}
                className={claseBotonAcento}
              >
                <Check className="h-4 w-4" /> Aplicar
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* --- Páginas del documento --- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {paginas.length === 0 ? (
              <div className="mx-auto mt-10 max-w-md space-y-3 text-center text-sm text-slate-400">
                <ScanSearch className="mx-auto h-12 w-12 text-amber-400" />
                <p className="text-base font-semibold text-white">Toma una foto de cada hoja</p>
                <p>Coloca el documento sobre una superficie oscura y con buena luz. El escáner encuentra la hoja, la endereza y la deja en blanco y negro nítido.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {paginas.map((p, i) => (
                  <div key={p.id} className="overflow-hidden rounded-xl bg-white/5 ring-1 ring-white/10">
                    <button onClick={() => setEditando(p.id)} className="relative block w-full bg-white" title="Ajustar esquinas y filtro">
                      {/* eslint-disable-next-line @next/next/no-img-element -- miniatura local (data URL) */}
                      <img src={p.miniatura} alt={`Página ${i + 1}`} className="mx-auto max-h-48 object-contain" />
                      <span className="absolute left-1.5 top-1.5 rounded bg-slate-900/80 px-1.5 text-xs font-bold">{i + 1}</span>
                      {(p.calidad.borrosa || p.calidad.oscura) && (
                        <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-red-600 px-1.5 text-[10px] font-bold">
                          <AlertTriangle className="h-3 w-3" /> {p.calidad.borrosa ? 'Borrosa' : 'Oscura'}
                        </span>
                      )}
                    </button>
                    <div className="flex items-center justify-between px-1.5 py-1">
                      <button onClick={() => mover(i, -1)} disabled={i === 0} className="rounded p-1.5 hover:bg-white/10 disabled:opacity-30" aria-label="Mover a la izquierda"><ArrowLeft className="h-4 w-4" /></button>
                      <button onClick={() => setEditando(p.id)} className="rounded p-1.5 hover:bg-white/10" aria-label="Ajustar"><Crop className="h-4 w-4" /></button>
                      <button onClick={() => actualizar(p.id, { rotacion: p.rotacion + 90 })} className="rounded p-1.5 hover:bg-white/10" aria-label="Girar"><RotateCw className="h-4 w-4" /></button>
                      <button onClick={() => setPaginas((ps) => ps.filter((x) => x.id !== p.id))} className="rounded p-1.5 hover:bg-red-500/30" aria-label="Eliminar"><Trash2 className="h-4 w-4" /></button>
                      <button onClick={() => mover(i, 1)} disabled={i === paginas.length - 1} className="rounded p-1.5 hover:bg-white/10 disabled:opacity-30" aria-label="Mover a la derecha"><ArrowRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-white/10 p-4">
            {conAvisos > 0 && (
              <p className="flex items-center gap-2 rounded-xl bg-red-500/15 p-2.5 text-xs text-red-200">
                <AlertTriangle className="h-4 w-4 shrink-0" /> {conAvisos} página(s) salieron borrosas u oscuras: conviene repetir la foto con más luz y el celular quieto.
              </p>
            )}
            {ocr && (
              <p className={`flex items-start gap-2 rounded-xl p-2.5 text-xs ${ocr.encontrado ? 'bg-emerald-500/15 text-emerald-200' : 'bg-amber-500/15 text-amber-200'}`}>
                {ocr.encontrado ? <FileCheck2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                <span>{ocr.encontrado ? `El documento menciona el cono ${cono}.` : `No se encontró el cono ${cono} en el texto: revisa que sea la hoja de esta unidad.`}{ocr.extracto && <span className="mt-1 block opacity-70">«{ocr.extracto}…»</span>}</span>
              </p>
            )}
            {error && <p className="rounded-xl bg-red-500/15 p-2.5 text-xs text-red-200">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <label className={`${claseBotonAcento} cursor-pointer ${ocupado ? 'pointer-events-none opacity-50' : ''}`}>
                  <Camera className="h-4 w-4" /> Tomar foto
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
                </label>
                <label className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-white/20 hover:bg-white/10 ${ocupado ? 'pointer-events-none opacity-50' : ''}`}>
                  <ImagePlus className="h-4 w-4" /> Galería
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { agregar(e.target.files); e.target.value = ''; }} />
                </label>
              </div>
              <div className="flex gap-2">
                <button onClick={verificar} disabled={!paginas.length || !!ocupado} title="Lee el texto de la primera página y busca el número de cono" className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-white/20 hover:bg-white/10 disabled:opacity-40">
                  <ScanSearch className="h-4 w-4" /> Verificar cono
                </button>
                <button onClick={guardar} disabled={!paginas.length || !!ocupado} className={`${claseBotonSecundario} disabled:opacity-40`}>
                  <FileCheck2 className="h-4 w-4" /> Guardar PDF ({paginas.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {ocupado && (
        <div className="absolute inset-0 grid place-items-center bg-slate-950/70">
          <p className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm ring-1 ring-white/10">
            <Loader2 className="h-5 w-5 animate-spin text-amber-400" /> {ocupado}
          </p>
        </div>
      )}
    </div>
  );
}
