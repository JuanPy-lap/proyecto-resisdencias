'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Archive, Ban, CalendarClock, ChevronRight, FileWarning, Plus, Search, Truck } from 'lucide-react';
import { getResumenDocumentos, getUnidades, getUnidadesDeBaja } from '@/services/api';
import { useDatos } from '@/lib/hooks';
import { ESTADOS_UNIDAD, claseEstadoUnidad, diasDesde, formatearFecha } from '@/lib/constantes';
import { avanceDocumental } from '@/lib/documentos';
import type { EstadoUnidad, Unidad } from '@/types/supabase';
import FormularioUnidad from '@/components/FormularioUnidad';
import { estadoBaja } from '@/components/PanelBaja';
import { AvisoConfiguracion, Cargando, Encabezado, ErrorCarga, Insignia, Pagina, Tarjeta, Vacio, claseBotonAcento, claseInput } from '@/components/ui';

type Avance = ReturnType<typeof avanceDocumental>;

/** Barra de avance del checklist documental (pasos hechos de los documentos que ya tocan). */
function AvanceDocumentos({ avance }: { avance: Avance }) {
  if (!avance.esperados) return <span className="text-xs text-slate-300">—</span>;
  const pct = Math.round((avance.pasosHechos / avance.pasosTotales) * 100);
  return (
    <div className="min-w-28" title={avance.conFaltantes ? `Faltan: ${avance.incompletos.map((d) => d.nombre).join(', ')}` : 'Checklist completo'}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={`font-semibold ${avance.conFaltantes ? 'text-amber-700' : 'text-emerald-700'}`}>
          {avance.completos}/{avance.esperados} docs
        </span>
        <span className="tabular-nums text-slate-400">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${avance.conFaltantes ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Apartado de unidades dadas de baja o en pérdida total (PT). */
function ApartadoBajas({ unidades }: { unidades: Unidad[] }) {
  if (unidades.length === 0) {
    return (
      <Tarjeta>
        <Vacio icono={Archive} titulo="No hay unidades dadas de baja ni en PT" texto="Desde el expediente de una unidad puedes darla de baja o mandarla a PT, en cualquier etapa." />
      </Tarjeta>
    );
  }
  return (
    <Tarjeta sinPadding>
      <ul className="divide-y divide-slate-100">
        {unidades.map((u) => {
          const b = estadoBaja(u)!;
          return (
            <li key={u.id}>
              <Link href={`/unidades/${u.id}`} className="flex flex-col gap-3 px-5 py-4 transition hover:bg-slate-50 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{u.unidad_eco}</span>
                    <Insignia clase="bg-red-50 text-red-700 ring-red-200">
                      {b.tipo === 'pt' ? <Archive className="h-3 w-3" /> : <Ban className="h-3 w-3" />} {b.tipo === 'pt' ? 'PT' : 'Baja'}
                    </Insignia>
                    <span className="text-xs text-slate-400">llegó hasta «{u.estado_unidad}»</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {[u.modelo, u.cliente_aseguradora].filter(Boolean).join(' · ') || 'Sin datos'} · {formatearFecha(b.fecha, true)}
                    {b.autorizo ? ` · autorizó ${b.autorizo}` : ''}
                  </p>
                  {b.justificacion && <p className="mt-1 text-xs italic text-slate-600">«{b.justificacion}»</p>}
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-500">
                  Ver expediente o reactivar <ChevronRight className="h-4 w-4" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
}

function ListaUnidades() {
  const router = useRouter();
  const params = useSearchParams();
  const [busqueda, setBusqueda] = useState('');
  const [mostrarForm, setMostrarForm] = useState(params.get('nueva') === '1');
  const filtroEstado = (params.get('estado') as EstadoUnidad | null) ?? null;
  const soloFaltantes = params.get('faltantes') === '1';
  const vistaBajas = params.get('vista') === 'pt';

  const { datos: unidades, error, cargando, recargar } = useDatos(getUnidades);
  const bajas = useDatos(getUnidadesDeBaja);
  const documentos = useDatos(getResumenDocumentos);

  const avances = new Map((unidades ?? []).map((u) => [u.id, avanceDocumental(u.estado_unidad, (documentos.datos ?? []).filter((d) => d.unidad_id === u.id))]));
  const conFaltantes = (unidades ?? []).filter((u) => avances.get(u.id)?.conFaltantes).length;

  const irA = (cambios: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    Object.entries(cambios).forEach(([k, v]) => (v ? q.set(k, v) : q.delete(k)));
    q.delete('nueva');
    router.replace(`/unidades${q.size ? `?${q}` : ''}`, { scroll: false });
  };

  const texto = busqueda.trim().toLowerCase();
  const visibles = (unidades ?? []).filter(
    (u) =>
      (!filtroEstado || u.estado_unidad === filtroEstado) &&
      (!soloFaltantes || avances.get(u.id)?.conFaltantes) &&
      (!texto ||
        [u.unidad_eco, u.vin, u.modelo, u.cliente_aseguradora, u.aseguradora, u.siniestro, u.placa, u.responsable_asignado].some((v) => v?.toLowerCase().includes(texto)))
  );

  const chip = (activo: boolean) =>
    `flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 transition ${activo ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'}`;

  return (
    <Pagina>
      <Encabezado
        icono={Truck}
        seccion="Recepción"
        titulo="Unidades"
        descripcion="Alta de tractocamiones, etapa de cada uno y avance de su checklist documental."
        acciones={
          <button onClick={() => setMostrarForm(true)} className={claseBotonAcento}>
            <Plus className="h-4 w-4" /> Registrar unidad
          </button>
        }
      />

      <AvisoConfiguracion />
      {error && <ErrorCarga mensaje={error} reintentar={recargar} />}

      {/* En taller | Bajas y PT */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-slate-200 sm:w-fit">
        {[
          { bajas: false, texto: 'En taller', n: unidades?.length ?? 0, icono: Truck },
          { bajas: true, texto: 'Bajas y PT', n: bajas.datos?.length ?? 0, icono: Archive },
        ].map((t) => (
          <button
            key={t.texto}
            onClick={() => router.replace(t.bajas ? '/unidades?vista=pt' : '/unidades', { scroll: false })}
            className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${vistaBajas === t.bajas ? (t.bajas ? 'bg-red-600 text-white' : 'bg-slate-900 text-white') : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <t.icono className="h-4 w-4" /> {t.texto} <span className="opacity-70">({t.n})</span>
          </button>
        ))}
      </div>

      {vistaBajas ? (
        bajas.cargando ? <Cargando /> : bajas.error ? <ErrorCarga mensaje={bajas.error} reintentar={bajas.recargar} /> : <ApartadoBajas unidades={bajas.datos ?? []} />
      ) : (
        <>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative lg:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar cono, VIN, placa, siniestro…" className={`${claseInput} pl-10`} />
            </div>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
              <button
                onClick={() => irA({ faltantes: soloFaltantes ? null : '1' })}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1 transition ${soloFaltantes ? 'bg-amber-500 text-slate-950 ring-amber-500' : 'bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100'}`}
              >
                <FileWarning className="h-3.5 w-3.5" /> Con faltantes ({conFaltantes})
              </button>
              <button onClick={() => irA({ estado: null })} className={chip(!filtroEstado)}>
                Todas ({unidades?.length ?? 0})
              </button>
              {ESTADOS_UNIDAD.map((e) => (
                <button key={e.valor} onClick={() => irA({ estado: e.valor })} className={chip(filtroEstado === e.valor)}>
                  <span className={`h-1.5 w-1.5 rounded-full ${e.punto}`} />
                  {e.valor} ({unidades?.filter((u) => u.estado_unidad === e.valor).length ?? 0})
                </button>
              ))}
            </div>
          </div>

          <Tarjeta sinPadding>
            {cargando ? (
              <Cargando />
            ) : visibles.length === 0 ? (
              <div className="p-5">
                <Vacio
                  icono={Truck}
                  titulo={unidades?.length ? 'Ninguna unidad coincide' : 'Aún no hay unidades'}
                  texto={unidades?.length ? 'Prueba con otro filtro o búsqueda.' : 'Registra la primera unidad que llega al taller.'}
                />
              </div>
            ) : (
              <>
                {/* Tabla en escritorio */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-100 text-xs uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Unidad</th>
                        <th className="px-5 py-3 font-semibold">Cliente</th>
                        <th className="px-5 py-3 font-semibold">Etapa</th>
                        <th className="px-5 py-3 font-semibold">Documentos</th>
                        <th className="px-5 py-3 font-semibold">Ingreso</th>
                        <th className="px-5 py-3 font-semibold">Compromiso</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibles.map((u) => {
                        const vencida = u.fecha_compromiso && u.estado_unidad !== 'Entrega' && diasDesde(u.fecha_compromiso) > 0;
                        return (
                          <tr key={u.id} onClick={() => router.push(`/unidades/${u.id}`)} className="cursor-pointer transition hover:bg-slate-50">
                            <td className="px-5 py-3.5">
                              <p className="font-mono font-bold text-slate-900">{u.unidad_eco}</p>
                              <p className="text-xs text-slate-500">{u.modelo ?? '—'}</p>
                            </td>
                            <td className="px-5 py-3.5 text-slate-600">{u.cliente_aseguradora ?? '—'}</td>
                            <td className="px-5 py-3.5">
                              <Insignia clase={claseEstadoUnidad(u.estado_unidad)}>{u.estado_unidad}</Insignia>
                            </td>
                            <td className="px-5 py-3.5">{documentos.datos ? <AvanceDocumentos avance={avances.get(u.id)!} /> : <span className="text-xs text-slate-300">…</span>}</td>
                            <td className="px-5 py-3.5 text-slate-600">{formatearFecha(u.fecha_ingreso)}</td>
                            <td className={`px-5 py-3.5 ${vencida ? 'font-semibold text-red-600' : 'text-slate-600'}`}>
                              <span className="inline-flex items-center gap-1">
                                {vencida && <CalendarClock className="h-4 w-4" />}
                                {formatearFecha(u.fecha_compromiso)}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <ChevronRight className="inline h-4 w-4 text-slate-300" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas en celular */}
                <ul className="divide-y divide-slate-100 md:hidden">
                  {visibles.map((u) => (
                    <li key={u.id}>
                      <Link href={`/unidades/${u.id}`} className="flex items-center gap-3 px-4 py-3.5">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">{u.unidad_eco}</span>
                            <Insignia clase={claseEstadoUnidad(u.estado_unidad)}>{u.estado_unidad}</Insignia>
                          </div>
                          <p className="truncate text-xs text-slate-500">
                            {[u.modelo, u.cliente_aseguradora].filter(Boolean).join(' · ') || 'Sin datos'} · Compromiso {formatearFecha(u.fecha_compromiso)}
                          </p>
                          {documentos.datos && <AvanceDocumentos avance={avances.get(u.id)!} />}
                        </div>
                        <ChevronRight className="h-4 w-4 text-slate-300" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Tarjeta>
        </>
      )}

      {mostrarForm && <FormularioUnidad cerrar={() => setMostrarForm(false)} alGuardar={(u) => router.push(`/unidades/${u.id}`)} />}
    </Pagina>
  );
}

export default function UnidadesPage() {
  return (
    <Suspense>
      <ListaUnidades />
    </Suspense>
  );
}
