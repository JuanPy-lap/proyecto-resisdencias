'use client';

import { formatearFecha } from '@/lib/constantes';
import type { FotografiaUnidad, InventarioConDanos, Unidad } from '@/types/supabase';

// Formato "FICHA DE REPARACIÓN" de RSAD (una por taller: laminado y mecánico).

export type Taller = 'laminado' | 'mecanico';
export const TALLERES_FICHA: { valor: Taller; nombre: string }[] = [
  { valor: 'laminado', nombre: 'Taller laminado' },
  { valor: 'mecanico', nombre: 'Taller mecánico' },
];

// Colores del formato "FICHA DE REPARACIÓN" de RSAD.
const GRIS_OSCURO = '#595959';
const GRIS = '#7f7f7f';
const AMARILLO = '#ffc000';
const borde = '1.5px solid #000';

/**
 * Datos de la ficha. Primero los de la unidad; si faltan, los del inventario
 * físico (encabezado de la hoja). Solo se leen: no se modifica nada.
 */
function datosFicha(u: Unidad, inv: InventarioConDanos | undefined) {
  const h = inv?.datos_hoja ?? {};
  return {
    siniestro: u.siniestro ?? '',
    cliente: u.cliente_aseguradora ?? h.cliente ?? '',
    tipo: u.modelo ?? [h.marca, h.tipo].filter(Boolean).join(' '),
    color: u.color ?? h.color ?? '',
    modelo: u.anio_modelo?.toString() ?? h.modelo ?? '',
    placa: u.placa ?? h.placas ?? '',
    aseguradora: u.aseguradora ?? h.cia ?? '',
    ingreso: formatearFecha(u.fecha_ingreso),
  };
}

/** Una ficha con el formato exacto de la hoja, prellenada; lo que llena el taller queda en blanco. */
export default function FichaReparacion({ unidad, inventario, foto, taller }: { unidad: Unidad; inventario: InventarioConDanos | undefined; foto: FotografiaUnidad | undefined; taller: Taller }) {
  const d = datosFicha(unidad, inventario);
  const filas: [string, string][] = [
    ['SINIESTRO:', d.siniestro],
    ['NOMBRE DEL CLIENTE:', d.cliente],
    ['TIPO DE UNIDAD:', d.tipo],
    ['COLOR:', d.color],
    ['MODELO:', d.modelo],
    ['PLACA:', d.placa],
    ['ASEGURADORA:', d.aseguradora],
    ['FECHA DE INGRESO:', d.ingreso],
  ];
  const celda = { border: borde, padding: '3px 5px', verticalAlign: 'top' as const };
  const etiqueta = { ...celda, fontWeight: 700, fontSize: 12 };

  return (
    <div className="hoja-impresion mx-auto w-full max-w-[8in] bg-white p-3 text-black shadow-sm ring-1 ring-slate-200 print:max-w-none print:p-0 print:shadow-none print:ring-0" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
      <table className="w-full border-collapse" style={{ tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: '27%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '25%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td rowSpan={2} style={{ ...celda, textAlign: 'center', verticalAlign: 'middle', height: 110 }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- se imprime tal cual */}
              <img src="/rsad-logo.jpeg" alt="RSAD" style={{ maxHeight: 95, margin: '0 auto' }} />
            </td>
            <td style={{ ...celda, background: GRIS_OSCURO, color: '#fff', fontWeight: 700, fontSize: 15, textAlign: 'center', verticalAlign: 'middle' }}>
              CONO: {unidad.unidad_eco}
            </td>
            <td rowSpan={2} style={{ ...etiqueta, fontSize: 11, textAlign: 'center' }}>
              FIRMA TALLER:
              <div style={{ marginTop: 4, fontSize: 10, fontWeight: 700 }}>({taller === 'laminado' ? 'LAMINADO' : 'MECÁNICO'})</div>
            </td>
            <td rowSpan={2} style={{ ...etiqueta, fontSize: 11 }}>FECHA LISTADO:</td>
            <td rowSpan={2} style={{ ...etiqueta, fontSize: 11, textAlign: 'center' }}>FIRMA DE REGISTRO</td>
          </tr>
          <tr>
            <td style={{ ...celda, background: AMARILLO, fontWeight: 700, fontSize: 12, verticalAlign: 'bottom' }}>
              FICHA DE REPARACION
              <div style={{ fontSize: 10 }}>{taller === 'laminado' ? 'TALLER LAMINADO' : 'TALLER MECÁNICO'}</div>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse" style={{ tableLayout: 'fixed', marginTop: -1.5 }}>
        <colgroup>
          <col style={{ width: '27%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '51%' }} />
        </colgroup>
        <tbody>
          {filas.map(([e, v], i) => (
            <tr key={e}>
              <td style={{ ...etiqueta, height: 32 }}>{e}</td>
              <td style={{ ...celda, fontSize: 12 }}>{v}</td>
              {i === 0 && (
                <td rowSpan={filas.length} style={{ ...celda, padding: 4, textAlign: 'center', verticalAlign: 'middle' }}>
                  {foto ? (
                    // eslint-disable-next-line @next/next/no-img-element -- foto pública de Storage, se imprime tal cual
                    <img src={foto.url_publica} alt="Foto de ingreso" style={{ maxHeight: 250, maxWidth: '100%', margin: '0 auto', objectFit: 'contain' }} />
                  ) : (
                    <span style={{ textDecoration: 'underline', fontSize: 12 }}>(FOTO)</span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <table className="w-full border-collapse" style={{ tableLayout: 'fixed', marginTop: -1.5 }}>
        <colgroup>
          <col style={{ width: '64%' }} />
          <col style={{ width: '36%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td style={{ ...celda, background: GRIS, color: '#fff', fontWeight: 700, fontSize: 12, textAlign: 'center', textDecoration: 'underline', height: 44 }}>
              DESCRIPCION O TIPO DE REPARACION
            </td>
            <td style={{ ...celda, background: GRIS, color: '#fff', fontWeight: 700, fontSize: 12 }}>
              TIPO DE GOLPE: <span style={{ fontWeight: 400 }}>{unidad.tipo_golpe ?? ''}</span>
            </td>
          </tr>
          <tr>
            {/* Espacio que llena el taller */}
            <td colSpan={2} style={{ ...celda, height: 360, position: 'relative' }}>
              <div style={{ position: 'absolute', right: -1.5, bottom: 26, width: '20%', height: 42, border: borde, padding: '6px 8px', fontSize: 15 }}>$</div>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse" style={{ tableLayout: 'fixed', marginTop: -1.5 }}>
        <colgroup>
          <col style={{ width: '14%' }} />
          <col style={{ width: '66%' }} />
          <col style={{ width: '20%' }} />
        </colgroup>
        <tbody>
          <tr>
            <td style={{ ...etiqueta, height: 50 }}>FECHA</td>
            <td style={{ ...etiqueta, position: 'relative' }}>
              IMPORTE NUMERO Y LETRA
              <span style={{ position: 'absolute', right: 8, bottom: 6 }}>TOTAL</span>
            </td>
            <td style={{ ...celda, borderLeft: '4px double #000', fontSize: 15, verticalAlign: 'middle' }}>$</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
