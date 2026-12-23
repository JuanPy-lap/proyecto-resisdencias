'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, FileSignature, ImageIcon, Lock, Printer } from 'lucide-react';
import { getFotografiasPorUnidad, getInventarios, getUnidad } from '@/services/api';
import { useDatos } from '@/lib/hooks';
import { indiceEstado } from '@/lib/constantes';
import FichaReparacion, { TALLERES_FICHA, type Taller } from '@/components/FichaReparacion';
import { AvisoConfiguracion, Cargando, ErrorCarga, Pagina, Vacio, claseBotonAcento, claseBotonSecundario } from '@/components/ui';

/** Fichas de reparación (una por taller), listas para imprimir o guardar en PDF. */
export default function FichaReparacionPage() {
  const { id } = useParams<{ id: string }>();
  const [taller, setTaller] = useState<Taller | 'ambas'>('ambas');
  const [fotoId, setFotoId] = useState<string | null>(null);
  const { datos, error, cargando, recargar } = useDatos(
    () => Promise.all([getUnidad(id), getFotografiasPorUnidad(id, 'Ingreso'), getInventarios(id)]),
    id
  );

  if (cargando) return <Pagina><Cargando texto="Preparando fichas…" /></Pagina>;
  const [unidad, fotosIngreso, inventarios] = datos ?? [null, [], []];
  if (error || !unidad) {
    return (
      <Pagina>
        <AvisoConfiguracion />
        {error ? <ErrorCarga mensaje={error} reintentar={recargar} /> : <Vacio icono={FileSignature} titulo="Unidad no encontrada" />}
      </Pagina>
    );
  }

  const liberada = !unidad.pt_fecha && !unidad.baja_fecha && indiceEstado(unidad.estado_unidad) >= indiceEstado('Proceso');
  // La foto de cómo ingresó: por defecto la primera que se tomó.
  const porAntiguedad = [...fotosIngreso].reverse();
  const foto = porAntiguedad.find((f) => f.id === fotoId) ?? porAntiguedad[0];
  const fichas = taller === 'ambas' ? TALLERES_FICHA.map((t) => t.valor) : [taller];

  return (
    <Pagina>
      <div className="no-imprimir space-y-4">
        <Link href={`/unidades/${unidad.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> {unidad.unidad_eco}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-600">Cono {unidad.unidad_eco}</p>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">Fichas de reparación</h1>
            <p className="text-sm text-slate-500">Prellenadas con los datos de la unidad. Lo que llenan los talleres queda en blanco.</p>
          </div>
          {liberada && (
            <button onClick={() => window.print()} className={claseBotonAcento}>
              <Printer className="h-4 w-4" /> Imprimir o guardar PDF
            </button>
          )}
        </div>

        {!liberada ? (
          <Vacio
            icono={Lock}
            titulo="La ficha de reparación se habilita cuando la unidad está liberada"
            texto="Primero registra el costo-beneficio firmado por las 7 áreas e inicia el proceso."
            accion={<Link href={`/unidades/${unidad.id}#documentos`} className={claseBotonSecundario}>Ir al checklist documental</Link>}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
              {[{ valor: 'ambas' as const, nombre: 'Ambas' }, ...TALLERES_FICHA].map((t) => (
                <button key={t.valor} onClick={() => setTaller(t.valor)} className={`rounded-lg px-3 py-1.5 transition ${taller === t.valor ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                  {t.nombre}
                </button>
              ))}
            </div>
            {porAntiguedad.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto">
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-500"><ImageIcon className="h-4 w-4" /> Foto:</span>
                {porAntiguedad.map((f) => (
                  <button key={f.id} onClick={() => setFotoId(f.id)} className={`h-12 w-16 shrink-0 overflow-hidden rounded-lg ring-2 ${f.id === foto?.id ? 'ring-amber-500' : 'ring-transparent opacity-60 hover:opacity-100'}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- miniatura para elegir */}
                    <img src={f.url_publica} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
            {!porAntiguedad.length && <span className="text-xs text-amber-700">Sin fotos de ingreso: la ficha saldrá con el recuadro (FOTO) vacío.</span>}
          </div>
        )}
      </div>

      {liberada && (
        <div className="mt-4 space-y-6 print:mt-0 print:space-y-0">
          {fichas.map((t) => (
            <FichaReparacion key={t} unidad={unidad} inventario={inventarios[0]} foto={foto} taller={t} />
          ))}
        </div>
      )}
    </Pagina>
  );
}
