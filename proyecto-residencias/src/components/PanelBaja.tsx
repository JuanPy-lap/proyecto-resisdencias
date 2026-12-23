'use client';

import { useState } from 'react';
import { Archive, Ban, History, Loader2, RotateCcw } from 'lucide-react';
import { reactivarUnidad, registrarBaja } from '@/services/api';
import { mensajeDeError } from '@/lib/hooks';
import { formatearFecha } from '@/lib/constantes';
import type { MovimientoBaja, Unidad } from '@/types/supabase';
import { claseBotonSecundario, claseInput } from '@/components/ui';

const NOMBRE_TIPO: Record<MovimientoBaja['tipo'], string> = { baja: 'Baja', pt: 'Pérdida total (PT)', reactivacion: 'Reactivación' };

/** La unidad está fuera del taller (baja o PT) y en qué términos. */
export function estadoBaja(u: Unidad) {
  if (u.baja_fecha) return { tipo: 'baja' as const, fecha: u.baja_fecha, justificacion: u.baja_justificacion, autorizo: u.baja_autorizo, por: u.baja_registrado_por };
  if (u.pt_fecha) return { tipo: 'pt' as const, fecha: u.pt_fecha, justificacion: u.pt_motivo, autorizo: u.pt_autorizo, por: u.pt_registrado_por };
  return null;
}

/**
 * Baja y PT en cualquier etapa (con justificación y supervisor que autorizó),
 * reactivación con justificación e historial. El expediente nunca se borra.
 */
export default function PanelBaja({
  unidad,
  movimientos,
  qrColocados,
  alCambiar,
  avisar,
}: {
  unidad: Unidad;
  movimientos: MovimientoBaja[];
  qrColocados: number;
  alCambiar: (u: Unidad) => Promise<void>;
  avisar: { exito: (t: string) => void; error: (t: string) => void };
}) {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<'baja' | 'pt'>('baja');
  const [justificacion, setJustificacion] = useState('');
  const [autorizo, setAutorizo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const fuera = estadoBaja(unidad);

  // PT registrada antes del historial (migración 006): se muestra tal como quedó guardada.
  const historial: (Pick<MovimientoBaja, 'tipo' | 'justificacion' | 'autorizo' | 'registrado_por' | 'created_at'> & { previo?: boolean })[] = [
    ...(unidad.pt_fecha && !movimientos.some((m) => m.tipo === 'pt')
      ? [{ tipo: 'pt' as const, justificacion: unidad.pt_motivo ?? '(sin motivo registrado)', autorizo: unidad.pt_autorizo, registrado_por: unidad.pt_registrado_por ?? '—', created_at: unidad.pt_fecha, previo: true }]
      : []),
    ...movimientos,
  ].sort((a, b) => a.created_at.localeCompare(b.created_at));

  const guardar = async () => {
    if (!justificacion.trim()) return avisar.error('Escribe la justificación.');
    if (!fuera && !autorizo.trim()) return avisar.error('Indica el supervisor que autorizó.');
    setGuardando(true);
    try {
      const actualizada = fuera
        ? await reactivarUnidad(unidad.id, justificacion.trim())
        : await registrarBaja(unidad.id, tipo, justificacion.trim(), autorizo.trim());
      await alCambiar(actualizada);
      setAbierto(false);
      setJustificacion('');
      setAutorizo('');
      avisar.exito(fuera ? `${unidad.unidad_eco} regresó al taller.` : `${unidad.unidad_eco}: ${NOMBRE_TIPO[tipo].toLowerCase()} registrada.`);
    } catch (err) {
      avisar.error(mensajeDeError(err));
    } finally {
      setGuardando(false);
    }
  };

  const listaHistorial = historial.length > 0 && (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
        <History className="h-3.5 w-3.5" /> Historial de bajas
      </p>
      <ol className="space-y-1.5">
        {historial.map((m, i) => (
          <li key={i} className="rounded-lg bg-white/70 px-3 py-2 text-xs ring-1 ring-slate-200">
            <p className="font-semibold text-slate-800">
              {NOMBRE_TIPO[m.tipo]} · {formatearFecha(m.created_at, true)}
              {m.previo && <span className="font-normal text-slate-400"> (registrada antes del historial)</span>}
            </p>
            <p className="text-slate-600">«{m.justificacion}»</p>
            <p className="text-slate-400">
              {m.autorizo ? `Autorizó: ${m.autorizo} · ` : ''}Registró: {m.registrado_por}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );

  if (fuera) {
    return (
      <div className="space-y-4 rounded-2xl bg-red-50 p-5 ring-1 ring-red-200">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {fuera.tipo === 'pt' ? <Archive className="h-8 w-8 shrink-0 text-red-600" /> : <Ban className="h-8 w-8 shrink-0 text-red-600" />}
          <div className="flex-1 text-sm text-red-900">
            <p className="font-bold">
              {NOMBRE_TIPO[fuera.tipo]} desde el {formatearFecha(fuera.fecha, true)}
            </p>
            {fuera.justificacion && <p className="mt-1">«{fuera.justificacion}»</p>}
            <p className="mt-1 text-xs text-red-700">
              {fuera.autorizo ? `Autorizó: ${fuera.autorizo} · ` : ''}
              {fuera.por ? `Registró: ${fuera.por} · ` : ''}No aparece en Unidades; su expediente, documentos y fotos se conservan.
            </p>
          </div>
          {!abierto && (
            <button onClick={() => setAbierto(true)} className={claseBotonSecundario}>
              <RotateCcw className="h-4 w-4" /> Reactivar
            </button>
          )}
        </div>
        {abierto && (
          <div className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-red-200">
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Justificación para reactivar *</span>
              <textarea rows={2} value={justificacion} onChange={(e) => setJustificacion(e.target.value)} placeholder="p. ej. la aseguradora autorizó la reparación" className={claseInput} />
            </label>
            <div className="flex gap-2">
              <button onClick={() => setAbierto(false)} className={claseBotonSecundario}>Cancelar</button>
              <button onClick={guardar} disabled={guardando} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
                {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Regresar al taller
              </button>
            </div>
          </div>
        )}
        {listaHistorial}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {abierto ? (
        <div className="space-y-3 rounded-xl bg-red-50 p-4 ring-1 ring-red-200">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 ring-1 ring-red-200">
            {(['baja', 'pt'] as const).map((t) => (
              <button key={t} onClick={() => setTipo(t)} className={`rounded-lg py-2 text-sm font-bold transition ${tipo === t ? 'bg-red-600 text-white' : 'text-red-700 hover:bg-red-50'}`}>
                {t === 'baja' ? 'Dar de baja' : 'Pérdida total (PT)'}
              </button>
            ))}
          </div>
          <p className="text-sm text-red-900">
            <strong>{unidad.unidad_eco}</strong> saldrá de Unidades. Su expediente, documentos y fotos se conservan y se puede reactivar.
            {qrColocados > 0 && ` Ojo: tiene ${qrColocados} QR colocado(s) que se deben retirar.`}
          </p>
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Justificación *</span>
            <textarea rows={2} value={justificacion} onChange={(e) => setJustificacion(e.target.value)} placeholder={tipo === 'pt' ? 'p. ej. la aseguradora la declaró pérdida total' : 'p. ej. el cliente retiró la unidad'} className={claseInput} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Supervisor que autorizó *</span>
            <input value={autorizo} onChange={(e) => setAutorizo(e.target.value)} placeholder="Nombre del supervisor" className={claseInput} />
          </label>
          <div className="flex gap-2">
            <button onClick={() => setAbierto(false)} className={claseBotonSecundario}>Cancelar</button>
            <button onClick={guardar} disabled={guardando} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">
              {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : tipo === 'pt' ? <Archive className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
              {tipo === 'pt' ? 'Mandar a PT' : 'Dar de baja'}
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAbierto(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-600 hover:text-red-700 hover:underline">
          <Ban className="h-4 w-4" /> Dar de baja o mandar a pérdida total (PT)
        </button>
      )}
      {listaHistorial}
    </div>
  );
}
