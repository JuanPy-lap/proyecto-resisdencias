// Motor del escáner de documentos (todo en el navegador, sin apps extra):
//  1. Detecta los bordes de la hoja en la foto (OpenCV).
//  2. Endereza la perspectiva para que quede como escaneada.
//  3. Aplica filtros (documento B/N, grises, color mejorado).
//  4. Avisa si la foto salió borrosa u oscura.
//  5. Junta las páginas en un PDF comprimido (jsPDF).
//  6. OCR opcional para comprobar que el documento menciona el cono (Tesseract).
// OpenCV (~10 MB) se carga solo al abrir el escáner. Si no carga (sin internet),
// el escáner sigue funcionando con recorte y filtros básicos.

export type Punto = { x: number; y: number };
export type FiltroEscaneo = 'documento' | 'gris' | 'color' | 'original';

export const FILTROS_ESCANEO: { valor: FiltroEscaneo; etiqueta: string; ayuda: string }[] = [
  { valor: 'documento', etiqueta: 'Documento', ayuda: 'Blanco y negro nítido: ideal para firmas y texto' },
  { valor: 'gris', etiqueta: 'Grises', ayuda: 'Escala de grises con más contraste' },
  { valor: 'color', etiqueta: 'Color', ayuda: 'Color con brillo y contraste mejorados (sellos, tinta azul)' },
  { valor: 'original', etiqueta: 'Original', ayuda: 'Sin filtro' },
];

const URL_OPENCV = 'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js';
/** Lado mayor con el que se trabaja cada foto (suficiente para leer y liviano). */
const LADO_MAXIMO = 2000;

// OpenCV.js no trae tipos de TypeScript.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CV = any;

let promesaCV: Promise<{ cv: CV }> | null = null;

/**
 * Carga OpenCV una sola vez. Se espera a que `cv.Mat` exista (el módulo tarda en inicializar).
 * Se entrega envuelto en `{ cv }`: el módulo de OpenCV tiene un método `then` que
 * se resuelve a sí mismo, y devolverlo directo desde una promesa la deja en un
 * ciclo infinito que congela la página.
 */
export function cargarOpenCV(): Promise<{ cv: CV }> {
  if (promesaCV) return promesaCV;
  promesaCV = new Promise<{ cv: CV }>((resolve, reject) => {
    const w = window as unknown as { cv?: CV };
    const inicio = Date.now();
    const esperar = () => {
      if (w.cv?.Mat) return resolve({ cv: w.cv });
      if (Date.now() - inicio > 60_000) return reject(new Error('OpenCV tardó demasiado en cargar.'));
      setTimeout(esperar, 100);
    };
    if (w.cv) return esperar();
    const script = document.createElement('script');
    script.src = URL_OPENCV;
    script.async = true;
    script.onload = esperar;
    script.onerror = () => reject(new Error('No se pudo descargar OpenCV.'));
    document.head.appendChild(script);
  }).catch((err) => {
    promesaCV = null; // permite reintentar más tarde
    throw err;
  });
  return promesaCV;
}

/** Lee una foto y la deja en un canvas de máximo LADO_MAXIMO px. */
export async function cargarImagen(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** Esquinas por defecto: un margen del 4 % (cuando no se detecta la hoja). */
export function esquinasPorDefecto(ancho: number, alto: number): Punto[] {
  const mx = ancho * 0.04;
  const my = alto * 0.04;
  return [
    { x: mx, y: my },
    { x: ancho - mx, y: my },
    { x: ancho - mx, y: alto - my },
    { x: mx, y: alto - my },
  ];
}

/** Ordena 4 puntos como: arriba-izq, arriba-der, abajo-der, abajo-izq. */
function ordenar(puntos: Punto[]): Punto[] {
  const porSuma = [...puntos].sort((a, b) => a.x + a.y - (b.x + b.y));
  const porResta = [...puntos].sort((a, b) => a.y - a.x - (b.y - b.x));
  return [porSuma[0], porResta[0], porSuma[3], porResta[3]];
}

/**
 * Busca el contorno de 4 lados más grande (la hoja). Devuelve null si no hay
 * uno que ocupe al menos el 15 % de la foto.
 */
export function detectarHoja(cv: CV, fuente: HTMLCanvasElement): Punto[] | null {
  // Se analiza una copia pequeña: es más rápido y menos sensible al ruido.
  const escala = Math.min(1, 800 / Math.max(fuente.width, fuente.height));
  const chico = document.createElement('canvas');
  chico.width = Math.round(fuente.width * escala);
  chico.height = Math.round(fuente.height * escala);
  chico.getContext('2d')!.drawImage(fuente, 0, 0, chico.width, chico.height);

  const src = cv.imread(chico);
  const gris = new cv.Mat();
  const bordes = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  const contornos = new cv.MatVector();
  const jerarquia = new cv.Mat();
  let mejor: Punto[] | null = null;
  try {
    cv.cvtColor(src, gris, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gris, gris, new cv.Size(5, 5), 0);
    cv.Canny(gris, bordes, 50, 150);
    cv.dilate(bordes, bordes, kernel);
    cv.findContours(bordes, contornos, jerarquia, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const areaMinima = chico.width * chico.height * 0.15;
    let mejorArea = 0;
    for (let i = 0; i < contornos.size(); i++) {
      const c = contornos.get(i);
      const area = cv.contourArea(c);
      if (area > areaMinima && area > mejorArea) {
        const aprox = new cv.Mat();
        cv.approxPolyDP(c, aprox, 0.02 * cv.arcLength(c, true), true);
        if (aprox.rows === 4 && cv.isContourConvex(aprox)) {
          mejorArea = area;
          const d = aprox.data32S;
          mejor = [0, 1, 2, 3].map((k) => ({ x: d[k * 2] / escala, y: d[k * 2 + 1] / escala }));
        }
        aprox.delete();
      }
      c.delete();
    }
  } finally {
    [src, gris, bordes, kernel, contornos, jerarquia].forEach((m) => m.delete());
  }
  return mejor ? ordenar(mejor) : null;
}

const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);

/** Endereza la hoja, aplica el filtro y la rotación. Devuelve un canvas nuevo. */
export function procesarPagina(cv: CV | null, fuente: HTMLCanvasElement, esquinas: Punto[], filtro: FiltroEscaneo, rotacion: number): HTMLCanvasElement {
  const [tl, tr, br, bl] = esquinas;
  const ancho = Math.max(10, Math.round(Math.max(distancia(tl, tr), distancia(bl, br))));
  const alto = Math.max(10, Math.round(Math.max(distancia(tl, bl), distancia(tr, br))));
  const salida = document.createElement('canvas');

  if (!cv) return procesarSinOpenCV(fuente, esquinas, filtro, rotacion);

  const src = cv.imread(fuente);
  const dst = new cv.Mat();
  const origen = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
  const destino = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, ancho, 0, ancho, alto, 0, alto]);
  const m = cv.getPerspectiveTransform(origen, destino);
  try {
    cv.warpPerspective(src, dst, m, new cv.Size(ancho, alto), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    if (filtro === 'documento') {
      cv.cvtColor(dst, dst, cv.COLOR_RGBA2GRAY);
      // Umbral adaptativo: fondo blanco parejo aunque la foto tenga sombras.
      cv.adaptiveThreshold(dst, dst, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 25, 12);
    } else if (filtro === 'gris') {
      cv.cvtColor(dst, dst, cv.COLOR_RGBA2GRAY);
      dst.convertTo(dst, -1, 1.2, 10);
    } else if (filtro === 'color') {
      dst.convertTo(dst, -1, 1.25, 12);
    }
    const giro = { 90: cv.ROTATE_90_CLOCKWISE, 180: cv.ROTATE_180, 270: cv.ROTATE_90_COUNTERCLOCKWISE }[rotacion % 360];
    if (giro !== undefined) cv.rotate(dst, dst, giro);
    cv.imshow(salida, dst);
  } finally {
    [src, dst, origen, destino, m].forEach((x) => x.delete());
  }
  return salida;
}

/** Plan B sin OpenCV: recorta el rectángulo que encierra las esquinas y filtra pixel por pixel. */
function procesarSinOpenCV(fuente: HTMLCanvasElement, esquinas: Punto[], filtro: FiltroEscaneo, rotacion: number) {
  const xs = esquinas.map((p) => p.x);
  const ys = esquinas.map((p) => p.y);
  const x0 = Math.max(0, Math.min(...xs));
  const y0 = Math.max(0, Math.min(...ys));
  const w = Math.min(fuente.width, Math.max(...xs)) - x0;
  const h = Math.min(fuente.height, Math.max(...ys)) - y0;
  const recorte = document.createElement('canvas');
  recorte.width = Math.round(w);
  recorte.height = Math.round(h);
  const ctx = recorte.getContext('2d')!;
  ctx.drawImage(fuente, x0, y0, w, h, 0, 0, recorte.width, recorte.height);
  if (filtro !== 'original') {
    const img = ctx.getImageData(0, 0, recorte.width, recorte.height);
    const p = img.data;
    let suma = 0;
    for (let i = 0; i < p.length; i += 4) suma += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    const media = suma / (p.length / 4);
    for (let i = 0; i < p.length; i += 4) {
      const g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      if (filtro === 'documento') p[i] = p[i + 1] = p[i + 2] = g > media * 0.85 ? 255 : 0;
      else if (filtro === 'gris') p[i] = p[i + 1] = p[i + 2] = Math.min(255, g * 1.2 + 10);
      else for (let k = 0; k < 3; k++) p[i + k] = Math.min(255, p[i + k] * 1.25 + 12);
    }
    ctx.putImageData(img, 0, 0);
  }
  return rotar(recorte, rotacion);
}

function rotar(canvas: HTMLCanvasElement, grados: number) {
  const g = ((grados % 360) + 360) % 360;
  if (!g) return canvas;
  const out = document.createElement('canvas');
  out.width = g === 180 ? canvas.width : canvas.height;
  out.height = g === 180 ? canvas.height : canvas.width;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((g * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

export type Calidad = { nitidez: number | null; brillo: number; borrosa: boolean; oscura: boolean };

/**
 * Nitidez (varianza del Laplaciano: valores bajos = borrosa) y brillo medio de
 * la foto original, para avisar antes de guardar un escaneo ilegible.
 */
export function medirCalidad(cv: CV | null, fuente: HTMLCanvasElement): Calidad {
  const escala = Math.min(1, 1000 / Math.max(fuente.width, fuente.height));
  const c = document.createElement('canvas');
  c.width = Math.round(fuente.width * escala);
  c.height = Math.round(fuente.height * escala);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(fuente, 0, 0, c.width, c.height);

  if (!cv) {
    const p = ctx.getImageData(0, 0, c.width, c.height).data;
    let suma = 0;
    for (let i = 0; i < p.length; i += 4) suma += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    const brillo = suma / (p.length / 4);
    return { nitidez: null, brillo, borrosa: false, oscura: brillo < 70 };
  }

  const src = cv.imread(c);
  const gris = new cv.Mat();
  const lap = new cv.Mat();
  const media = new cv.Mat();
  const desv = new cv.Mat();
  try {
    cv.cvtColor(src, gris, cv.COLOR_RGBA2GRAY);
    const brillo = cv.mean(gris)[0];
    cv.Laplacian(gris, lap, cv.CV_64F);
    cv.meanStdDev(lap, media, desv);
    const nitidez = desv.doubleAt(0, 0) ** 2;
    return { nitidez, brillo, borrosa: nitidez < 60, oscura: brillo < 70 };
  } finally {
    [src, gris, lap, media, desv].forEach((m) => m.delete());
  }
}

/** Junta las páginas en un PDF tamaño carta (JPEG comprimido). */
export async function generarPDF(paginas: HTMLCanvasElement[], nombre: string): Promise<File> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const [anchoHoja, altoHoja] = [pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight()];
  const margen = 18;
  paginas.forEach((canvas, i) => {
    if (i > 0) pdf.addPage('letter');
    const escala = Math.min((anchoHoja - margen * 2) / canvas.width, (altoHoja - margen * 2) / canvas.height);
    const w = canvas.width * escala;
    const h = canvas.height * escala;
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.72), 'JPEG', (anchoHoja - w) / 2, (altoHoja - h) / 2, w, h, undefined, 'FAST');
  });
  const blob = pdf.output('blob');
  return new File([blob], `${nombre}.pdf`, { type: 'application/pdf' });
}

/** Quita todo lo que no sea letra o número: "C-2499" → "C2499". */
const compactar = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * OCR (en español) de una página para comprobar que menciona el número de cono.
 * La primera vez descarga el modelo de idioma (~10 MB).
 */
export async function verificarConoOCR(pagina: HTMLCanvasElement, cono: string, alProgresar?: (pct: number) => void) {
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker('spa', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') alProgresar?.(Math.round(m.progress * 100));
    },
  });
  try {
    const { data } = await worker.recognize(pagina);
    const texto = compactar(data.text);
    const buscado = compactar(cono);
    const soloNumero = buscado.replace(/^[A-Z]+/, '');
    // Se acepta el cono completo o su número (los OCR a veces no leen bien el prefijo).
    const encontrado = texto.includes(buscado) || (soloNumero.length >= 3 && texto.includes(soloNumero));
    return { encontrado, extracto: data.text.replace(/\s+/g, ' ').trim().slice(0, 160) };
  } finally {
    await worker.terminate();
  }
}
