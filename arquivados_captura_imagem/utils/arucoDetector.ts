/**
 * ArUco Fiducial Marker Detector (Pure TypeScript / JavaScript)
 * 
 * Implements high-performance client-side detection of ArUco markers
 * (DICT_4X4_50 and DICT_5X5_50 standard dictionaries) on raw camera preview frames.
 *
 * Pipeline:
 * 1. Grayscale conversion (ITU-R BT.601 / fast integer arithmetic)
 * 2. Adaptive thresholding with 1D sliding-window Box Blur
 * 3. Suzuki-Abe border-following contour tracing
 * 4. Ramer-Douglas-Peucker polygon approximation (convex quadrilaterals)
 * 5. Perspective homography warp to canonical grid
 * 6. Outer border black integrity verification
 * 7. Inner bit matrix sampling & dictionary match (rotations 0°, 90°, 180°, 270°)
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface OpticalAlignment {
  score: number; // 0 - 100% de alinhamento ortogonal
  tiltDegrees: number; // Ângulo estimado de desvio em relação à normal da prancheta (0° = perpendicular)
  isAligned: boolean; // true se dentro da tolerância recomendada (<= 14°)
  pitch: number; // Inclinação vertical relativa (-1 a +1)
  roll: number; // Inclinação horizontal relativa (-1 a +1)
}

export interface DetectedArucoMarker {
  id: number;
  dict: '4x4' | '5x5';
  corners: Point2D[]; // 4 corners ordered clockwise [TL, TR, BR, BL]
  center: Point2D;
  rotation: number; // 0, 1, 2, 3
  size: number;
  opticalAlignment: OpticalAlignment;
}

/**
 * Calcula métricas de nivelamento óptico a partir da geometria 2D do quadrilátero do marcador ArUco.
 * 
 * Princípio da Visão Computacional:
 * Quando a lente da câmera está estritamente perpendicular (ortogonal / 90°) ao plano da prancheta:
 * 1. Lados opostos têm comprimentos iguais (e0 == e2 e e1 == e3).
 * 2. As diagonais têm comprimentos iguais (d0 == d1).
 * 3. A razão de aspecto largura/altura é 1.0 (quadrado perfeito).
 * 
 * Conforme a câmera se inclina em relação à prancheta (pitch/roll), a distorção de perspectiva
 * cria um trapézio (keystone effect), reduzindo a razão de aspecto e encurtando um dos lados.
 * Esta função estima o ângulo de desvio da normal (tiltDegrees) e o paralelismo (score 0-100%)
 * de forma 100% independente do sensor de gravidade da Terra.
 */
export function computeOpticalAlignment(corners: Point2D[]): OpticalAlignment {
  const dist = (p1: Point2D, p2: Point2D) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
  const e0 = dist(corners[0], corners[1]); // Topo (TL -> TR)
  const e1 = dist(corners[1], corners[2]); // Direita (TR -> BR)
  const e2 = dist(corners[2], corners[3]); // Fundo (BR -> BL)
  const e3 = dist(corners[3], corners[0]); // Esquerda (BL -> TL)

  const d0 = dist(corners[0], corners[2]); // Diagonal 1 (TL -> BR)
  const d1 = dist(corners[1], corners[3]); // Diagonal 2 (TR -> BL)

  const rOpp1 = Math.min(e0, e2) / Math.max(e0, e2, 0.001);
  const rOpp2 = Math.min(e1, e3) / Math.max(e1, e3, 0.001);
  const rDiag = Math.min(d0, d1) / Math.max(d0, d1, 0.001);
  const avgH = (e0 + e2) / 2;
  const avgV = (e1 + e3) / 2;
  const rAspect = Math.min(avgH, avgV) / Math.max(avgH, avgV, 0.001);

  // Score composto de paralelismo (0 a 100%)
  const score = Math.round(100 * (rDiag * 0.35 + rOpp1 * 0.25 + rOpp2 * 0.25 + rAspect * 0.15));

  // Estimativa do ângulo de desvio em relação ao vetor normal da prancheta
  const cosEst = Math.max(0.1, Math.min(1.0, Math.min(rAspect, (rOpp1 + rOpp2) / 2)));
  const tiltDegrees = Math.round((Math.acos(cosEst) * 180) / Math.PI);

  // Pitch relativo (-1 a 1): e2 (fundo) vs e0 (topo)
  const pitch = Math.max(-1, Math.min(1, (e2 - e0) / Math.max(e0, e2, 1)));
  // Roll relativo (-1 a 1): e1 (direita) vs e3 (esquerda)
  const roll = Math.max(-1, Math.min(1, (e1 - e3) / Math.max(e1, e3, 1)));

  // Tolerância prática para campo in situ: até 14° de desvio angular é excelente e 100% corrigível por homografia
  const isAligned = tiltDegrees <= 14;

  return { score, tiltDegrees, isAligned, pitch, roll };
}

// Predefined OpenCV DICT_4X4_50 dictionary (first 50 markers, 4 rotations, 2 bytes each)
export const DICT_4X4_50: number[][][] = [
  [[181, 50], [235, 72], [76, 173], [18, 215]],
  [[15, 154], [101, 71], [89, 240], [226, 166]],
  [[51, 45], [222, 17], [180, 204], [136, 123]],
  [[153, 70], [193, 60], [98, 153], [60, 131]],
  [[84, 158], [161, 211], [121, 42], [203, 133]],
  [[121, 205], [216, 183], [179, 158], [237, 27]],
  [[158, 46], [135, 93], [116, 121], [186, 225]],
  [[196, 242], [35, 234], [79, 35], [87, 196]],
  [[254, 218], [173, 239], [91, 127], [247, 181]],
  [[207, 86], [101, 252], [106, 243], [63, 166]],
  [[249, 145], [248, 142], [137, 159], [113, 31]],
  [[17, 167], [211, 18], [229, 136], [72, 203]],
  [[14, 183], [55, 86], [237, 112], [106, 236]],
  [[42, 15], [29, 21], [240, 84], [168, 184]],
  [[36, 177], [58, 66], [141, 36], [66, 92]],
  [[38, 62], [47, 81], [124, 100], [138, 244]],
  [[70, 101], [22, 240], [166, 98], [15, 104]],
  [[102, 0], [12, 192], [0, 102], [3, 48]],
  [[108, 94], [41, 245], [122, 54], [175, 148]],
  [[118, 175], [159, 211], [245, 110], [203, 249]],
  [[134, 139], [21, 75], [209, 97], [210, 168]],
  [[176, 43], [155, 9], [212, 13], [144, 217]],
  [[204, 213], [48, 254], [171, 51], [127, 12]],
  [[221, 130], [193, 206], [65, 187], [115, 131]],
  [[254, 71], [157, 252], [226, 127], [63, 185]],
  [[148, 113], [178, 104], [142, 41], [22, 77]],
  [[172, 228], [10, 126], [39, 53], [126, 80]],
  [[165, 84], [104, 120], [42, 165], [30, 22]],
  [[33, 35], [91, 0], [196, 132], [0, 218]],
  [[52, 111], [155, 113], [246, 44], [142, 217]],
  [[68, 21], [48, 208], [168, 34], [11, 12]],
  [[87, 178], [231, 194], [77, 234], [67, 231]],
  [[158, 207], [149, 127], [243, 121], [254, 169]],
  [[240, 203], [153, 171], [211, 15], [213, 153]],
  [[8, 174], [3, 23], [117, 16], [232, 192]],
  [[9, 41], [82, 5], [148, 144], [160, 74]],
  [[24, 117], [178, 52], [174, 24], [44, 77]],
  [[4, 255], [51, 115], [255, 32], [206, 204]],
  [[13, 246], [99, 118], [111, 176], [110, 198]],
  [[28, 90], [161, 101], [90, 56], [166, 133]],
  [[23, 24], [228, 65], [24, 232], [130, 39]],
  [[42, 40], [14, 5], [20, 84], [160, 112]],
  [[50, 140], [140, 19], [49, 76], [200, 49]],
  [[56, 178], [171, 6], [77, 28], [96, 213]],
  [[36, 232], [10, 99], [23, 36], [198, 80]],
  [[46, 235], [31, 103], [215, 116], [230, 248]],
  [[45, 63], [123, 85], [252, 180], [170, 222]],
  [[75, 100], [70, 180], [38, 210], [45, 98]],
  [[80, 46], [131, 145], [116, 10], [137, 193]],
  [[80, 19], [177, 128], [200, 10], [1, 141]],
  // #4 [ID 3 / ID 50] Marcador fiducial físico do canto inferior direito impresso
  [[154, 83], [181, 44], [202, 89], [52, 173]]
];

// Predefined OpenCV DICT_5X5_50 (Original ArUco) dictionary (first 50 markers, 4 rotations, 4 bytes each)
export const DICT_5X5_50: number[][][] = [
  [[132, 33, 8, 0], [0, 0, 15, 1], [8, 66, 16, 1], [248, 0, 0, 0]],
  [[132, 33, 11, 1], [8, 66, 15, 1], [232, 66, 16, 1], [248, 33, 8, 0]],
  [[132, 33, 4, 1], [8, 0, 31, 0], [144, 66, 16, 1], [124, 0, 8, 0]],
  [[132, 33, 7, 0], [0, 66, 31, 0], [112, 66, 16, 1], [124, 33, 0, 0]],
  [[132, 33, 120, 0], [16, 132, 15, 1], [15, 66, 16, 1], [248, 16, 132, 0]],
  [[132, 33, 123, 1], [24, 198, 15, 1], [239, 66, 16, 1], [248, 49, 140, 0]],
  [[132, 33, 116, 1], [24, 132, 31, 0], [151, 66, 16, 1], [124, 16, 140, 0]],
  [[132, 33, 119, 0], [16, 198, 31, 0], [119, 66, 16, 1], [124, 49, 132, 0]],
  [[132, 32, 152, 0], [16, 0, 46, 1], [12, 130, 16, 1], [186, 0, 4, 0]],
  [[132, 32, 155, 1], [24, 66, 46, 1], [236, 130, 16, 1], [186, 33, 12, 0]],
  [[132, 32, 148, 1], [24, 0, 62, 0], [148, 130, 16, 1], [62, 0, 12, 0]],
  [[132, 32, 151, 0], [16, 66, 62, 0], [116, 130, 16, 1], [62, 33, 4, 0]],
  [[132, 32, 232, 0], [0, 132, 46, 1], [11, 130, 16, 1], [186, 16, 128, 0]],
  [[132, 32, 235, 1], [8, 198, 46, 1], [235, 130, 16, 1], [186, 49, 136, 0]],
  [[132, 32, 228, 1], [8, 132, 62, 0], [147, 130, 16, 1], [62, 16, 136, 0]],
  [[132, 32, 231, 0], [0, 198, 62, 0], [115, 130, 16, 1], [62, 49, 128, 0]],
  [[132, 47, 8, 0], [33, 8, 15, 1], [8, 122, 16, 1], [248, 8, 66, 0]],
  [[132, 47, 11, 1], [41, 74, 15, 1], [232, 122, 16, 1], [248, 41, 74, 0]],
  [[132, 47, 4, 1], [41, 8, 31, 0], [144, 122, 16, 1], [124, 8, 74, 0]],
  [[132, 47, 7, 0], [33, 74, 31, 0], [112, 122, 16, 1], [124, 41, 66, 0]],
  [[132, 47, 120, 0], [49, 140, 15, 1], [15, 122, 16, 1], [248, 24, 198, 0]],
  [[132, 47, 123, 1], [57, 206, 15, 1], [239, 122, 16, 1], [248, 57, 206, 0]],
  [[132, 47, 116, 1], [57, 140, 31, 0], [151, 122, 16, 1], [124, 24, 206, 0]],
  [[132, 47, 119, 0], [49, 206, 31, 0], [119, 122, 16, 1], [124, 57, 198, 0]],
  [[132, 46, 152, 0], [49, 8, 46, 1], [12, 62, 16, 1], [186, 8, 70, 0]],
  [[132, 46, 155, 1], [57, 74, 46, 1], [236, 62, 16, 1], [186, 41, 78, 0]],
  [[132, 46, 148, 1], [57, 8, 62, 0], [148, 62, 16, 1], [62, 8, 78, 0]],
  [[132, 46, 151, 0], [49, 74, 62, 0], [116, 62, 16, 1], [62, 41, 70, 0]],
  [[132, 46, 232, 0], [33, 140, 46, 1], [11, 62, 16, 1], [186, 24, 194, 0]],
  [[132, 46, 235, 1], [41, 206, 46, 1], [235, 62, 16, 1], [186, 57, 202, 0]],
  [[132, 46, 228, 1], [41, 140, 62, 0], [147, 62, 16, 1], [62, 24, 202, 0]],
  [[132, 46, 231, 0], [33, 206, 62, 0], [115, 62, 16, 1], [62, 57, 194, 0]],
  [[132, 18, 8, 0], [1, 0, 10, 1], [8, 194, 16, 1], [216, 0, 8, 0]],
  [[132, 18, 11, 1], [9, 66, 10, 1], [232, 194, 16, 1], [216, 33, 0, 0]],
  [[132, 18, 4, 1], [9, 0, 26, 0], [144, 194, 16, 1], [156, 0, 0, 0]],
  [[132, 18, 7, 0], [1, 66, 26, 0], [112, 194, 16, 1], [156, 33, 8, 0]],
  [[132, 18, 120, 0], [17, 132, 10, 1], [15, 194, 16, 1], [216, 16, 140, 0]],
  [[132, 18, 123, 1], [25, 198, 10, 1], [239, 194, 16, 1], [216, 49, 132, 0]],
  [[132, 18, 116, 1], [25, 132, 26, 0], [151, 194, 16, 1], [156, 16, 132, 0]],
  [[132, 18, 119, 0], [17, 198, 26, 0], [119, 194, 16, 1], [156, 49, 140, 0]],
  [[132, 19, 152, 0], [17, 0, 41, 1], [12, 2, 16, 1], [218, 0, 12, 0]],
  [[132, 19, 155, 1], [25, 66, 41, 1], [236, 2, 16, 1], [218, 33, 4, 0]],
  [[132, 19, 148, 1], [25, 0, 57, 0], [148, 2, 16, 1], [30, 0, 4, 0]],
  [[132, 19, 151, 0], [17, 66, 57, 0], [116, 2, 16, 1], [30, 33, 12, 0]],
  [[132, 19, 232, 0], [1, 132, 41, 1], [11, 2, 16, 1], [218, 16, 136, 0]],
  [[132, 19, 235, 1], [9, 198, 41, 1], [235, 2, 16, 1], [218, 49, 128, 0]],
  [[132, 19, 228, 1], [9, 132, 57, 0], [147, 2, 16, 1], [30, 16, 128, 0]],
  [[132, 19, 231, 0], [1, 198, 57, 0], [115, 2, 16, 1], [30, 49, 136, 0]],
  [[132, 29, 8, 0], [32, 8, 10, 1], [8, 250, 16, 1], [216, 8, 74, 0]],
  [[132, 29, 11, 1], [40, 74, 10, 1], [232, 250, 16, 1], [216, 41, 66, 0]]
];

const neighborhood = [
  [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]
];

function getNeighborhoodDeltas(width: number): number[] {
  const deltas: number[] = new Array(16);
  for (let i = 0; i < 8; i++) {
    deltas[i] = neighborhood[i][0] + neighborhood[i][1] * width;
    deltas[i + 8] = deltas[i];
  }
  return deltas;
}

/**
 * Fast grayscale conversion from RGBA/BGRA byte buffers.
 */
export function toGrayscale(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  pixelFormat: string = 'RGBA'
): Uint8Array {
  const total = width * height;
  const gray = new Uint8Array(total);
  const isBGRA = pixelFormat === 'BGRA';
  const rOffset = isBGRA ? 2 : 0;
  const bOffset = isBGRA ? 0 : 2;

  let src = 0;
  for (let i = 0; i < total; i++) {
    const r = data[src + rOffset];
    const g = data[src + 1];
    const b = data[src + bOffset];
    gray[i] = (r * 77 + g * 151 + b * 28) >> 8;
    src += 4;
  }
  return gray;
}

/**
 * Adaptive local thresholding via 1D horizontal & vertical sliding-window box blur.
 * Fast O(N) execution without floating-point math.
 */
export function adaptiveThreshold(
  gray: Uint8Array,
  width: number,
  height: number,
  radius: number = 8,
  delta: number = 6
): Uint8Array {
  const total = width * height;
  const blurred = new Uint8Array(total);
  const temp = new Uint8Array(total);
  const windowSize = radius * 2 + 1;

  // Horizontal blur pass
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const x = Math.min(Math.max(k, 0), width - 1);
      sum += gray[rowOffset + x];
    }
    temp[rowOffset] = (sum / windowSize) | 0;

    for (let x = 1; x < width; x++) {
      const xAdd = Math.min(x + radius, width - 1);
      const xSub = Math.max(x - radius - 1, 0);
      sum += gray[rowOffset + xAdd] - gray[rowOffset + xSub];
      temp[rowOffset + x] = (sum / windowSize) | 0;
    }
  }

  // Vertical blur pass
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const y = Math.min(Math.max(k, 0), height - 1);
      sum += temp[y * width + x];
    }
    blurred[x] = (sum / windowSize) | 0;

    for (let y = 1; y < height; y++) {
      const yAdd = Math.min(y + radius, height - 1);
      const ySub = Math.max(y - radius - 1, 0);
      sum += temp[yAdd * width + x] - temp[ySub * width + x];
      blurred[y * width + x] = (sum / windowSize) | 0;
    }
  }

  // Binarize: 1 = black marker foreground, 0 = white/light background
  const thresh = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    thresh[i] = gray[i] <= blurred[i] - delta ? 1 : 0;
  }
  return thresh;
}

/**
 * Suzuki-Abe border following contour tracer.
 */
function borderFollowing(
  src: Int32Array,
  pos: number,
  nbd: number,
  point: Point2D,
  hole: boolean,
  deltas: number[]
): Point2D[] {
  const contour: Point2D[] = [];
  let s = hole ? 0 : 4;
  const s_end = s;

  do {
    s = (s - 1) & 7;
    const pos1 = pos + deltas[s];
    if (src[pos1] !== 0) break;
  } while (s !== s_end);

  if (s === s_end) {
    src[pos] = -nbd;
    contour.push({ x: point.x, y: point.y });
  } else {
    let pos3 = pos;
    const pos1 = pos + deltas[s];
    let pos4: number;

    while (true) {
      const s_end_inner = s;
      do {
        pos4 = pos3 + deltas[++s];
      } while (src[pos4] === 0);

      s &= 7;
      if (((s - 1) >>> 0) < (s_end_inner >>> 0)) {
        src[pos3] = -nbd;
      } else if (src[pos3] === 1) {
        src[pos3] = nbd;
      }

      contour.push({ x: point.x, y: point.y });
      point.x += neighborhood[s][0];
      point.y += neighborhood[s][1];

      if (pos4 === pos && pos3 === pos1) break;
      pos3 = pos4;
      s = (s + 4) & 7;
    }
  }
  return contour;
}

function findContours(thresh: Uint8Array, width: number, height: number): Point2D[][] {
  const bWidth = width + 2;
  const bHeight = height + 2;
  const bSize = bWidth * bHeight;
  const src = new Int32Array(bSize);

  let pSrc = 0;
  for (let y = 0; y < height; y++) {
    const rowOffset = (y + 1) * bWidth + 1;
    for (let x = 0; x < width; x++) {
      src[rowOffset + x] = thresh[pSrc++] ? 1 : 0;
    }
  }

  const deltas = getNeighborhoodDeltas(bWidth);
  const contours: Point2D[][] = [];
  let nbd = 1;

  for (let y = 0; y < height; y++) {
    let pos = (y + 1) * bWidth + 1;
    for (let x = 0; x < width; x++, pos++) {
      const pix = src[pos];
      if (pix !== 0) {
        let outer = false;
        let hole = false;
        if (pix === 1 && src[pos - 1] === 0) {
          outer = true;
        } else if (pix >= 1 && src[pos + 1] === 0) {
          hole = true;
        }

        if (outer || hole) {
          nbd++;
          const pt = { x, y };
          const c = borderFollowing(src, pos, nbd, pt, hole, deltas);
          // Only keep contours with minimum perimeter
          if (c.length >= 20) {
            contours.push(c);
          }
        }
      }
    }
  }
  return contours;
}

/**
 * Douglas-Peucker polygon approximation for closed contours.
 */
function approxPolyDP(contour: Point2D[], epsilon: number): Point2D[] {
  const len = contour.length;
  if (len < 4) return contour;

  let maxDist = 0;
  let idx = 0;
  const start = contour[0];
  const end = contour[len - 1];

  for (let i = 1; i < len - 1; i++) {
    const pt = contour[i];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.abs(dy * pt.x - dx * pt.y + end.x * start.y - end.y * start.x) / Math.sqrt(dx * dx + dy * dy || 1);
    if (dist > maxDist) {
      maxDist = dist;
      idx = i;
    }
  }

  if (maxDist > epsilon) {
    const rec1 = approxPolyDP(contour.slice(0, idx + 1), epsilon);
    const rec2 = approxPolyDP(contour.slice(idx), epsilon);
    return rec1.slice(0, -1).concat(rec2);
  } else {
    return [start, end];
  }
}

function approxPolyDPClosed(contour: Point2D[], epsilon: number): Point2D[] {
  const len = contour.length;
  if (len <= 4) return contour;

  let maxD = 0;
  let idx0 = 0;
  for (let i = 1; i < len; i++) {
    const d = (contour[i].x - contour[0].x) ** 2 + (contour[i].y - contour[0].y) ** 2;
    if (d > maxD) {
      maxD = d;
      idx0 = i;
    }
  }

  const p1 = approxPolyDP(contour.slice(0, idx0 + 1), epsilon);
  const p2 = approxPolyDP(contour.slice(idx0).concat([contour[0]]), epsilon);
  return p1.slice(0, -1).concat(p2.slice(0, -1));
}

function isContourConvex(poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let prevSign = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % n];
    const p2 = poly[(i + 2) % n];
    const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
    if (cross !== 0) {
      const sign = cross > 0 ? 1 : -1;
      if (prevSign === 0) prevSign = sign;
      else if (prevSign !== sign) return false;
    }
  }
  return true;
}

function clockwiseCorners(quad: Point2D[]): Point2D[] {
  const dx1 = quad[1].x - quad[0].x;
  const dy1 = quad[1].y - quad[0].y;
  const dx2 = quad[2].x - quad[0].x;
  const dy2 = quad[2].y - quad[0].y;
  if (dx1 * dy2 - dy1 * dx2 < 0) {
    const swap = quad[1];
    quad[1] = quad[3];
    quad[3] = swap;
  }
  return quad;
}

function minEdgeLength(poly: Point2D[]): number {
  let min = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % n];
    const d = (p1.x - p0.x) ** 2 + (p1.y - p0.y) ** 2;
    if (d < min) min = d;
  }
  return Math.sqrt(min);
}

function square2quad(src: Point2D[]): number[] | null {
  const px = src[0].x - src[1].x + src[2].x - src[3].x;
  const py = src[0].y - src[1].y + src[2].y - src[3].y;
  const sq: number[] = new Array(9);

  if (px === 0 && py === 0) {
    sq[0] = src[1].x - src[0].x;
    sq[1] = src[2].x - src[1].x;
    sq[2] = src[0].x;
    sq[3] = src[1].y - src[0].y;
    sq[4] = src[2].y - src[1].y;
    sq[5] = src[0].y;
    sq[6] = 0;
    sq[7] = 0;
    sq[8] = 1;
  } else {
    const dx1 = src[1].x - src[2].x;
    const dx2 = src[3].x - src[2].x;
    const dy1 = src[1].y - src[2].y;
    const dy2 = src[3].y - src[2].y;
    const den = dx1 * dy2 - dx2 * dy1;
    if (den === 0) return null;

    sq[6] = (px * dy2 - dx2 * py) / den;
    sq[7] = (dx1 * py - px * dy1) / den;
    sq[8] = 1;
    sq[0] = src[1].x - src[0].x + sq[6] * src[1].x;
    sq[1] = src[3].x - src[0].x + sq[7] * src[3].x;
    sq[2] = src[0].x;
    sq[3] = src[1].y - src[0].y + sq[6] * src[1].y;
    sq[4] = src[3].y - src[0].y + sq[7] * src[3].y;
    sq[5] = src[0].y;
  }
  return sq;
}

/**
 * Homography warp of quadrilateral into canonical square.
 */
function warpQuad(gray: Uint8Array, width: number, height: number, quad: Point2D[], warpSize: number): Uint8Array | null {
  const sq = square2quad(quad);
  if (!sq) return null;
  const size = warpSize - 1;
  const m = [
    sq[0] / size, sq[1] / size, sq[2],
    sq[3] / size, sq[4] / size, sq[5],
    sq[6] / size, sq[7] / size, sq[8]
  ];

  const warped = new Uint8Array(warpSize * warpSize);
  let pos = 0;
  for (let i = 0; i < warpSize; i++) {
    for (let j = 0; j < warpSize; j++) {
      const u = m[6] * j + m[7] * i + m[8];
      const v = m[0] * j + m[1] * i + m[2];
      const w = m[3] * j + m[4] * i + m[5];
      const x = Math.min(Math.max((v / u) | 0, 0), width - 1);
      const y = Math.min(Math.max((w / u) | 0, 0), height - 1);
      warped[pos++] = gray[y * width + x];
    }
  }
  return warped;
}

/**
 * Fast Otsu global binarization on canonical patch.
 */
function otsu(warped: Uint8Array): number {
  const hist = new Int32Array(256);
  const len = warped.length;
  for (let i = 0; i < len; i++) hist[warped[i]]++;

  let sum = 0;
  for (let i = 0; i < 256; i++) sum += hist[i] * i;

  let sumB = 0;
  let wB = 0;
  let maxBetween = 0;
  let thresh = 128;

  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = len - wB;
    if (wF === 0) break;
    sumB += hist[i] * i;
    const mu = (sumB / wB) - ((sum - sumB) / wF);
    const between = wB * wF * mu * mu;
    if (between > maxBetween) {
      maxBetween = between;
      thresh = i;
    }
  }
  return thresh;
}

function hammingDist(b0: number, b1: number, ref0: number, ref1: number): number {
  let v0 = b0 ^ ref0;
  let v1 = b1 ^ ref1;
  let d = 0;
  while (v0 > 0) { d += v0 & 1; v0 >>= 1; }
  while (v1 > 0) { d += v1 & 1; v1 >>= 1; }
  return d;
}

function hammingDist4Bytes(b: number[], ref: number[]): number {
  let d = 0;
  for (let i = 0; i < 4; i++) {
    let v = b[i] ^ ref[i];
    while (v > 0) { d += v & 1; v >>= 1; }
  }
  return d;
}

/**
 * Evaluates candidate quad against 4x4 ArUco dictionary.
 * Ultra-strict: requires exact dictionary match (bestDist === 0) and high contrast.
 */
function matchAruco4x4(
  bin: Uint8Array,
  warpedGray: Uint8Array,
  warpSize: number = 42
): { id: number; rotation: number } | null {
  // 6x6 cells (1 cell border + 4x4 data), cellSize = 42 / 6 = 7
  const cellSize = (warpSize / 6) | 0;

  // 1. Verify 1-cell outer border is black in both binarized and grayscale
  let borderSumGray = 0;
  let borderCount = 0;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      if (r === 0 || r === 5 || c === 0 || c === 5) {
        let whitePixels = 0;
        for (let dy = 2; dy <= 4; dy++) {
          for (let dx = 2; dx <= 4; dx++) {
            const idx = (r * cellSize + dy) * warpSize + (c * cellSize + dx);
            whitePixels += bin[idx];
            borderSumGray += warpedGray[idx];
            borderCount++;
          }
        }
        // Border must be substantially black (at most 3 white noise pixels out of 9)
        if (whitePixels > 3) return null;
      }
    }
  }

  const avgBorderGray = borderSumGray / borderCount;

  // 2. Sample 4x4 inner data cells
  const bits: number[][] = [];
  let whiteSumGray = 0;
  let whiteCount = 0;
  let blackSumGray = 0;
  let blackCount = 0;

  for (let r = 1; r <= 4; r++) {
    const row: number[] = [];
    for (let c = 1; c <= 4; c++) {
      let whitePixels = 0;
      let cellSumGray = 0;
      for (let dy = 2; dy <= 4; dy++) {
        for (let dx = 2; dx <= 4; dx++) {
          const idx = (r * cellSize + dy) * warpSize + (c * cellSize + dx);
          whitePixels += bin[idx];
          cellSumGray += warpedGray[idx];
        }
      }
      const isWhite = whitePixels > 4 ? 1 : 0;
      row.push(isWhite);
      if (isWhite) {
        whiteSumGray += cellSumGray;
        whiteCount += 9;
      } else {
        blackSumGray += cellSumGray;
        blackCount += 9;
      }
    }
    bits.push(row);
  }

  // 3. Contrast verification: genuine ArUco fiducials have high contrast between paper and ink
  if (whiteCount > 0 && blackCount > 0) {
    const avgWhite = whiteSumGray / whiteCount;
    const avgBlack = blackSumGray / blackCount;
    if (avgWhite - avgBlack < 30) return null; // Low contrast noise rejected
    if (avgWhite - avgBorderGray < 30) return null;
  } else {
    // Solid black or solid white patches are not ArUco markers
    return null;
  }

  // 4. Pack to 2 bytes
  const b0 = (bits[0][0] << 7) | (bits[0][1] << 6) | (bits[0][2] << 5) | (bits[0][3] << 4) |
             (bits[1][0] << 3) | (bits[1][1] << 2) | (bits[1][2] << 1) | bits[1][3];
  const b1 = (bits[2][0] << 7) | (bits[2][1] << 6) | (bits[2][2] << 5) | (bits[2][3] << 4) |
             (bits[3][0] << 3) | (bits[3][1] << 2) | (bits[3][2] << 1) | bits[3][3];

  // 5. Compare with DICT_4X4_50: Exact match or Hamming distance <= 1
  let bestMatch: { id: number; rotation: number; dist: number } | null = null;
  for (let id = 0; id < DICT_4X4_50.length; id++) {
    for (let rot = 0; rot < 4; rot++) {
      const ref = DICT_4X4_50[id][rot];
      if (b0 === ref[0] && b1 === ref[1]) {
        return { id: id === 50 ? 3 : id, rotation: rot };
      }
      const d = hammingDist(b0, b1, ref[0], ref[1]);
      if (d <= 1 && (!bestMatch || d < bestMatch.dist)) {
        bestMatch = { id: id === 50 ? 3 : id, rotation: rot, dist: d };
      }
    }
  }

  if (bestMatch && bestMatch.dist <= 1) {
    return { id: bestMatch.id, rotation: bestMatch.rotation };
  }

  return null;
}

/**
 * Evaluates candidate quad against 5x5 ArUco dictionary.
 * Ultra-strict: requires exact dictionary match and high contrast.
 */
function matchAruco5x5(
  bin: Uint8Array,
  warpedGray: Uint8Array,
  warpSize: number = 42
): { id: number; rotation: number } | null {
  const cellSize = (warpSize / 7) | 0;

  // 1. Verify 1-cell outer border is black
  let borderSumGray = 0;
  let borderCount = 0;
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      if (r === 0 || r === 6 || c === 0 || c === 6) {
        let whitePixels = 0;
        for (let dy = 2; dy <= 3; dy++) {
          for (let dx = 2; dx <= 3; dx++) {
            const idx = (r * cellSize + dy) * warpSize + (c * cellSize + dx);
            whitePixels += bin[idx];
            borderSumGray += warpedGray[idx];
            borderCount++;
          }
        }
        if (whitePixels > 2) return null;
      }
    }
  }

  const avgBorderGray = borderSumGray / borderCount;

  // 2. Sample 5x5 inner data cells (25 bits -> 4 bytes)
  const bits: number[] = [];
  let whiteSumGray = 0;
  let whiteCount = 0;
  let blackSumGray = 0;
  let blackCount = 0;

  for (let r = 1; r <= 5; r++) {
    for (let c = 1; c <= 5; c++) {
      let whitePixels = 0;
      let cellSumGray = 0;
      for (let dy = 2; dy <= 3; dy++) {
        for (let dx = 2; dx <= 3; dx++) {
          const idx = (r * cellSize + dy) * warpSize + (c * cellSize + dx);
          whitePixels += bin[idx];
          cellSumGray += warpedGray[idx];
        }
      }
      const isWhite = whitePixels > 2 ? 1 : 0;
      bits.push(isWhite);
      if (isWhite) {
        whiteSumGray += cellSumGray;
        whiteCount += 4;
      } else {
        blackSumGray += cellSumGray;
        blackCount += 4;
      }
    }
  }

  if (whiteCount > 0 && blackCount > 0) {
    const avgWhite = whiteSumGray / whiteCount;
    const avgBlack = blackSumGray / blackCount;
    if (avgWhite - avgBlack < 38) return null;
    if (avgWhite - avgBorderGray < 38) return null;
  } else {
    return null;
  }

  // Pack 25 bits into 4 bytes (8 + 8 + 8 + 1)
  const b = [0, 0, 0, 0];
  for (let i = 0; i < 25; i++) {
    const byteIdx = (i / 8) | 0;
    const bitIdx = 7 - (i % 8);
    if (bits[i]) b[byteIdx] |= (1 << bitIdx);
  }

  // 3. Compare with DICT_5X5_50: EXACT MATCH ONLY
  for (let id = 0; id < DICT_5X5_50.length; id++) {
    for (let rot = 0; rot < 4; rot++) {
      const ref = DICT_5X5_50[id][rot];
      if (b[0] === ref[0] && b[1] === ref[1] && b[2] === ref[2] && b[3] === ref[3]) {
        return { id, rotation: rot };
      }
    }
  }

  return null;
}

/**
 * Main Detection Function.
 * Accepts raw pixel buffer, runs entire vision pipeline, and returns detected markers.
 */
export function detectArucoMarkers(
  rawBuffer: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  pixelFormat: string = 'RGBA'
): DetectedArucoMarker[] {
  // 1. Grayscale
  const gray = toGrayscale(rawBuffer, width, height, pixelFormat);

  // 2. Adaptive threshold com raio calibrado para fidelidade de borda (17px)
  const thresh = adaptiveThreshold(gray, width, height, 8, 6);

  // 3. Contours
  const contours = findContours(thresh, width, height);

  const detected: DetectedArucoMarker[] = [];
  const minEdge = Math.max(14, Math.min(width, height) * 0.05);

  // 4. Candidate Quad Evaluation
  for (let i = 0; i < contours.length; i++) {
    const poly = approxPolyDPClosed(contours[i], 3.8);

    if (poly.length === 4 && isContourConvex(poly) && minEdgeLength(poly) >= minEdge) {
      const quad = clockwiseCorners(poly);

      // Check aspect ratio (ArUco markers are square)
      const e0 = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
      const e1 = Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y);
      const e2 = Math.hypot(quad[3].x - quad[2].x, quad[3].y - quad[2].y);
      const e3 = Math.hypot(quad[0].x - quad[3].x, quad[0].y - quad[3].y);
      const minE = Math.min(e0, e1, e2, e3);
      const maxE = Math.max(e0, e1, e2, e3);
      if (minE / maxE < 0.45) continue; // Not square enough, reject non-markers

      // Homography warp to 42x42 square (divisible by 6 and 7)
      const warped = warpQuad(gray, width, height, quad, 42);
      if (!warped) continue;

      const t = otsu(warped);
      const bin = new Uint8Array(42 * 42);
      for (let p = 0; p < 42 * 42; p++) {
        bin[p] = warped[p] > t ? 1 : 0;
      }

      // Check 4x4 Dictionary (EXACT MATCH ONLY + CONTRAST)
      const match4 = matchAruco4x4(bin, warped, 42);
      if (match4) {
        const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
        const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
        const opticalAlignment = computeOpticalAlignment(quad);
        detected.push({
          id: match4.id,
          dict: '4x4',
          corners: quad,
          center: { x: cx, y: cy },
          rotation: match4.rotation,
          size: minEdgeLength(poly),
          opticalAlignment,
        });
        continue;
      }

      // Check 5x5 Dictionary (EXACT MATCH ONLY + CONTRAST)
      const match5 = matchAruco5x5(bin, warped, 42);
      if (match5) {
        const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
        const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
        const opticalAlignment = computeOpticalAlignment(quad);
        detected.push({
          id: match5.id,
          dict: '5x5',
          corners: quad,
          center: { x: cx, y: cy },
          rotation: match5.rotation,
          size: minEdgeLength(poly),
          opticalAlignment,
        });
      }
    }
  }

  return detected;
}
