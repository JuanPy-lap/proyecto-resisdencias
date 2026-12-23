// Validación del número de serie (VIN) y año modelo.
// Reglas del taller:
//  - 17 caracteres, solo letras y números, sin I, O ni Q (se confunden con 1 y 0).
//  - El carácter 10 (el 8.º contando de derecha a izquierda) indica el año
//    modelo según la tabla de la empresa (2010-2039).
//  - Si el carácter no está en la tabla o no coincide con el año capturado, se
//    avisa y no se inventa nada.

/** Tabla de la empresa: código del carácter 10 → año modelo. */
export const TABLA_ANIO_VIN: Record<string, number> = {
  A: 2010, B: 2011, C: 2012, D: 2013, E: 2014, F: 2015, G: 2016, H: 2017, J: 2018, K: 2019,
  L: 2020, M: 2021, N: 2022, P: 2023, R: 2024, S: 2025, T: 2026, V: 2027, W: 2028, X: 2029,
  Y: 2030, '1': 2031, '2': 2032, '3': 2033, '4': 2034, '5': 2035, '6': 2036, '7': 2037, '8': 2038, '9': 2039,
};

export const LONGITUD_VIN = 17;
export const POSICION_ANIO = 10; // 1-based

/** Quita espacios y guiones y pasa a mayúsculas (como se suele dictar o copiar). */
export function normalizarVIN(vin: string) {
  return vin.toUpperCase().replace(/[\s-]+/g, '');
}

export type RevisionVIN = {
  /** VIN normalizado. */
  vin: string;
  valido: boolean;
  errores: string[];
  /** Carácter de la posición 10 (si el VIN llega hasta ahí). */
  caracterAnio: string | null;
  /** Año según la tabla, o null si el carácter no está en ella. */
  anio: number | null;
  /** Aviso cuando el carácter 10 no está en la tabla. */
  avisoAnio: string | null;
};

export function revisarVIN(entrada: string): RevisionVIN {
  const vin = normalizarVIN(entrada);
  const errores: string[] = [];

  const prohibidas = [...vin].map((c, i) => ({ c, pos: i + 1 })).filter(({ c }) => c === 'I' || c === 'O' || c === 'Q');
  if (prohibidas.length) {
    errores.push(`No se permiten I, O ni Q: ${prohibidas.map((p) => `«${p.c}» en la posición ${p.pos}`).join(', ')}.`);
  }
  const raros = [...vin].map((c, i) => ({ c, pos: i + 1 })).filter(({ c }) => !/[A-Z0-9]/.test(c));
  if (raros.length) {
    errores.push(`Solo se permiten letras y números: ${raros.map((p) => `«${p.c}» en la posición ${p.pos}`).join(', ')}.`);
  }
  if (vin.length !== LONGITUD_VIN) {
    errores.push(`Debe tener ${LONGITUD_VIN} caracteres (tiene ${vin.length}).`);
  }

  const caracterAnio = vin.length >= POSICION_ANIO ? vin[POSICION_ANIO - 1] : null;
  const anio = caracterAnio ? (TABLA_ANIO_VIN[caracterAnio] ?? null) : null;
  const avisoAnio =
    caracterAnio && anio === null
      ? `El carácter «${caracterAnio}» de la posición ${POSICION_ANIO} no está en la tabla de años: captura el año a mano.`
      : null;

  return { vin, valido: errores.length === 0, errores, caracterAnio, anio, avisoAnio };
}

/** Aviso si el año capturado no coincide con el que indica el VIN (null si todo bien o no se puede comparar). */
export function avisoAnioNoCoincide(vin: string | null | undefined, anioCapturado: number | null | undefined) {
  if (!vin || !anioCapturado) return null;
  const { valido, anio } = revisarVIN(vin);
  if (!valido || anio === null || anio === anioCapturado) return null;
  return `El VIN indica año ${anio}, pero el año capturado es ${anioCapturado}. Revisa cuál es el correcto.`;
}
