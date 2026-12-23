'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Truck, X } from 'lucide-react';
import { actualizarUnidad, createUnidad } from '@/services/api';
import { mensajeDeError } from '@/lib/hooks';
import { hoyISO } from '@/lib/constantes';
import { LONGITUD_VIN, POSICION_ANIO, avisoAnioNoCoincide, normalizarVIN, revisarVIN } from '@/lib/vin';
import type { Unidad, UnidadInsert } from '@/types/supabase';
import { Campo, claseBotonAcento, claseBotonSecundario, claseInput } from '@/components/ui';

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 text-xs font-black uppercase tracking-[0.2em] text-amber-600">{titulo}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/**
 * Ventana modal para dar de alta una unidad en recepción o, con `unidad`,
 * editar sus datos después (VIN, cliente, compromiso… que a veces llegan tarde).
 */
export default function FormularioUnidad({ unidad, cerrar, alGuardar }: { unidad?: Unidad; cerrar: () => void; alGuardar: (u: Unidad) => void }) {
  const [form, setForm] = useState<UnidadInsert>(
    unidad
      ? {
          unidad_eco: unidad.unidad_eco,
          vin: unidad.vin,
          anio_modelo: unidad.anio_modelo,
          modelo: unidad.modelo,
          color: unidad.color,
          placa: unidad.placa,
          cliente_aseguradora: unidad.cliente_aseguradora,
          aseguradora: unidad.aseguradora,
          siniestro: unidad.siniestro,
          tipo_golpe: unidad.tipo_golpe,
          responsable_asignado: unidad.responsable_asignado,
          fecha_ingreso: unidad.fecha_ingreso,
          fecha_compromiso: unidad.fecha_compromiso,
        }
      : { unidad_eco: '', fecha_ingreso: hoyISO() }
  );
  // true cuando el año lo puso el VIN: si el VIN cambia, el año se recalcula;
  // si el usuario escribe el año a mano, ya no se toca.
  const [anioDelVIN, setAnioDelVIN] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cambiar = (campo: keyof UnidadInsert) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [campo]: e.target.value || null }));

  const vin = form.vin ?? '';
  const revision = vin ? revisarVIN(vin) : null;
  const vinOriginal = unidad?.vin ?? '';
  // Un VIN mal capturado que ya existía no impide guardar otros cambios (no se modifica sin avisar).
  const vinHeredado = !!unidad && vin === vinOriginal && !!vin;
  const avisoNoCoincide = avisoAnioNoCoincide(vin, form.anio_modelo);

  const cambiarVIN = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nuevo = normalizarVIN(e.target.value);
    const r = revisarVIN(nuevo);
    const llenar = r.valido && r.anio !== null && (form.anio_modelo == null || anioDelVIN);
    // Si el año venía del VIN y el VIN ya no lo indica, se limpia en lugar de dejar un año inventado.
    const limpiar = anioDelVIN && !llenar;
    setForm((f) => ({ ...f, vin: nuevo || null, ...(llenar ? { anio_modelo: r.anio } : limpiar ? { anio_modelo: null } : {}) }));
    setAnioDelVIN(llenar);
  };

  const cambiarAnio = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAnioDelVIN(false);
    const valor = e.target.value.replace(/\D/g, '').slice(0, 4);
    setForm((f) => ({ ...f, anio_modelo: valor ? Number(valor) : null }));
  };

  const guardar = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!form.unidad_eco?.trim()) return setError('El número de cono es obligatorio.');
    if (revision && !revision.valido && !vinHeredado) return setError(`El VIN no es válido: ${revision.errores.join(' ')} Corrígelo o déjalo vacío.`);
    if (form.anio_modelo != null && (form.anio_modelo < 1980 || form.anio_modelo > 2100)) return setError('El año modelo debe estar entre 1980 y 2100.');
    setGuardando(true);
    setError(null);
    try {
      const datos: UnidadInsert = {
        ...form,
        unidad_eco: form.unidad_eco.trim().toUpperCase(),
        vin: vin || null,
        placa: form.placa?.trim().toUpperCase() || null,
      };
      alGuardar(unidad ? await actualizarUnidad(unidad.id, datos) : await createUnidad(datos));
    } catch (err) {
      setError(mensajeDeError(err));
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={cerrar}>
      <form
        onSubmit={guardar}
        onClick={(e) => e.stopPropagation()}
        className="animate-entrada max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <h2 className="flex items-center gap-2 text-lg font-black text-slate-900">
            <span className="rounded-lg bg-amber-100 p-1.5 text-amber-700">
              <Truck className="h-5 w-5" />
            </span>
            {unidad ? `Editar ${unidad.unidad_eco}` : 'Registrar unidad'}
          </h2>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <Bloque titulo="Unidad">
            <Campo etiqueta="No. de cono *">
              <input autoFocus={!unidad} required value={form.unidad_eco} onChange={(e) => setForm((f) => ({ ...f, unidad_eco: e.target.value }))} placeholder="C-2499" className={`${claseInput} font-mono uppercase`} />
            </Campo>
            <div className="sm:col-span-2">
              <Campo etiqueta="Número de serie (VIN)">
                <div className="relative">
                  <input
                    value={vin}
                    onChange={cambiarVIN}
                    maxLength={24}
                    placeholder="17 caracteres, sin I, O ni Q"
                    spellCheck={false}
                    className={`${claseInput} pr-16 font-mono tracking-wider ${revision && !revision.valido && !vinHeredado ? 'ring-red-400! focus:ring-red-500!' : ''}`}
                  />
                  <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold tabular-nums ${vin.length === LONGITUD_VIN ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {vin.length}/{LONGITUD_VIN}
                  </span>
                </div>
              </Campo>
              {/* El carácter 10 resaltado: es el que indica el año. */}
              {vin.length >= POSICION_ANIO && (
                <p className="mt-1 font-mono text-xs tracking-wider text-slate-400">
                  {vin.slice(0, POSICION_ANIO - 1)}
                  <span className="rounded bg-amber-200 px-0.5 font-bold text-slate-900">{vin[POSICION_ANIO - 1]}</span>
                  {vin.slice(POSICION_ANIO)}
                  <span className="ml-2 font-sans tracking-normal">← carácter {POSICION_ANIO}: año modelo</span>
                </p>
              )}
              {revision && !revision.valido && (
                <p className={`mt-1.5 flex gap-1.5 text-xs ${vinHeredado ? 'text-amber-700' : 'text-red-600'}`}>
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {revision.errores.join(' ')}
                    {vinHeredado && ' Es el VIN que ya estaba capturado: puedes guardar otros cambios, pero conviene corregirlo.'}
                  </span>
                </p>
              )}
              {revision?.valido && revision.anio !== null && !avisoNoCoincide && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" /> VIN válido · el carácter «{revision.caracterAnio}» indica año {revision.anio}
                </p>
              )}
              {revision?.valido && revision.avisoAnio && (
                <p className="mt-1.5 flex gap-1.5 text-xs text-amber-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {revision.avisoAnio}
                </p>
              )}
            </div>
            <Campo etiqueta="Año modelo" ayuda={anioDelVIN ? 'Llenado con el VIN' : undefined}>
              <input inputMode="numeric" value={form.anio_modelo ?? ''} onChange={cambiarAnio} placeholder="2025" className={`${claseInput} font-mono ${avisoNoCoincide ? 'ring-amber-400!' : ''}`} />
            </Campo>
            <Campo etiqueta="Marca / tipo de unidad">
              <input value={form.modelo ?? ''} onChange={cambiar('modelo')} placeholder="International LT" className={claseInput} />
            </Campo>
            {avisoNoCoincide && (
              <p className="flex gap-1.5 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200 sm:col-span-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {avisoNoCoincide}
              </p>
            )}
            <Campo etiqueta="Color">
              <input value={form.color ?? ''} onChange={cambiar('color')} placeholder="Blanco" className={claseInput} />
            </Campo>
            <Campo etiqueta="Placa">
              <input value={form.placa ?? ''} onChange={cambiar('placa')} placeholder="76BD6X" className={`${claseInput} font-mono uppercase`} />
            </Campo>
          </Bloque>

          <Bloque titulo="Siniestro">
            <Campo etiqueta="Nombre del cliente">
              <input value={form.cliente_aseguradora ?? ''} onChange={cambiar('cliente_aseguradora')} placeholder="Carga en Movimiento Collete" className={claseInput} />
            </Campo>
            <Campo etiqueta="Aseguradora">
              <input value={form.aseguradora ?? ''} onChange={cambiar('aseguradora')} placeholder="Qualitas" className={claseInput} />
            </Campo>
            <Campo etiqueta="No. de siniestro">
              <input value={form.siniestro ?? ''} onChange={cambiar('siniestro')} placeholder="04261368480" className={`${claseInput} font-mono`} />
            </Campo>
            <Campo etiqueta="Tipo de golpe / servicio">
              <input value={form.tipo_golpe ?? ''} onChange={cambiar('tipo_golpe')} placeholder="Grande · reparación de cabina" className={claseInput} />
            </Campo>
          </Bloque>

          <Bloque titulo="Taller">
            <Campo etiqueta="Responsable asignado">
              <input value={form.responsable_asignado ?? ''} onChange={cambiar('responsable_asignado')} placeholder="Nombre del técnico" className={claseInput} />
            </Campo>
            <div className="hidden sm:block" />
            <Campo etiqueta="Fecha de ingreso">
              <input type="date" value={form.fecha_ingreso ?? ''} onChange={cambiar('fecha_ingreso')} className={claseInput} />
            </Campo>
            <Campo etiqueta="Fecha compromiso">
              <input type="date" min={form.fecha_ingreso ?? undefined} value={form.fecha_compromiso ?? ''} onChange={cambiar('fecha_compromiso')} className={claseInput} />
            </Campo>
          </Bloque>
        </div>

        <div className="sticky bottom-0 border-t border-slate-100 bg-slate-50 px-6 py-4">
          {/* En la barra fija para que el error se vea sin tener que desplazarse. */}
          {error && <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{error}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={cerrar} className={claseBotonSecundario}>
              Cancelar
            </button>
            <button type="submit" disabled={guardando} className={claseBotonAcento}>
              {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
              {unidad ? 'Guardar cambios' : 'Guardar unidad'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
