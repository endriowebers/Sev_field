/**
 * Motor Científico de Análise de Severidade Foliar (Pure TypeScript)
 *
 * Implementa:
 * 1. Calibração dimensional métrica (mm e cm²) a partir da geometria dos marcadores ArUco (45x45mm reais).
 * 2. Segmentação colorimétrica no espaço HSV com isolamento automático do fundo da prancheta A4.
 * 3. Partição fitopatológica em Tecido Sadio (Verde), Halo Clorótico (Amarelo) e Necrose/Pústula (Marrom/Laranja/Escuro).
 * 4. Geração de matriz de segmentação visual (máscara de falsas cores) para inspeção imediata na UI.
 * 5. Gerador de amostras sintéticas realistas em buffer RGBA (com marcadores ArUco DICT_4X4_50 reais) para testes de bancada.
 */

import { DetectedArucoMarker, detectArucoMarkers } from './arucoDetector';

export type DiseasePresetKey = 'rust' | 'target_spot' | 'cercospora' | 'powdery_mildew' | 'custom';

export interface HsvThresholds {
  presetKey: DiseasePresetKey;
  name: string;
  description: string;
  // Limiar de matiz (Hue 0-360°): abaixo de healthyHueMin (ex: 5° a 64°) é lesão/clorose; acima (64° a 168°) é folha sadia
  lesionHueMin: number;
  chlorosisHueMin: number; // Transição entre necrose/pústula marrom-avermelhada e halo clorótico amarelo
  healthyHueMin: number;   // Transição entre halo amarelo (clorose) e verde sadio
  healthyHueMax: number;   // Limite superior do verde foliar
  minLeafSaturation: number; // Saturação mínima (0-100%) para separar folha do fundo neutro (cinza/branco/grafite)
  minLeafValue: number;      // Brilho mínimo (0-100%)
  maxBackgroundValue: number; // Ignora reflexos especulares puros de fundo branco
  detectWhitePowdery?: boolean; // Especial para Oídio (micélio branco sobre o limbo)
}

export const DISEASE_PRESETS: Record<DiseasePresetKey, HsvThresholds> = {
  rust: {
    presetKey: 'rust',
    name: 'Ferrugem Asiática (Soja)',
    description: 'Pústulas urédias castanho-avermelhadas a bronzeadas com halo clorótico amarelo.',
    lesionHueMin: 4,
    chlorosisHueMin: 34,
    healthyHueMin: 64,
    healthyHueMax: 168,
    minLeafSaturation: 18,
    minLeafValue: 14,
    maxBackgroundValue: 96,
  },
  target_spot: {
    presetKey: 'target_spot',
    name: 'Mancha-Alvo (Corynespora)',
    description: 'Lesões necróticas concêntricas marrom-escuras cercadas por halo amarelo.',
    lesionHueMin: 3,
    chlorosisHueMin: 38,
    healthyHueMin: 66,
    healthyHueMax: 168,
    minLeafSaturation: 16,
    minLeafValue: 12,
    maxBackgroundValue: 96,
  },
  cercospora: {
    presetKey: 'cercospora',
    name: 'Cercosporiose / Helmintosporiose',
    description: 'Manchas necróticas pardas, palha ou retangulares em soja e milho.',
    lesionHueMin: 5,
    chlorosisHueMin: 40,
    healthyHueMin: 65,
    healthyHueMax: 168,
    minLeafSaturation: 17,
    minLeafValue: 14,
    maxBackgroundValue: 96,
  },
  powdery_mildew: {
    presetKey: 'powdery_mildew',
    name: 'Oídio (Erysiphe diffusa)',
    description: 'Crescimento micelial branco-acinzentado pulverulento sobre a superfície adaxial.',
    lesionHueMin: 4,
    chlorosisHueMin: 36,
    healthyHueMin: 64,
    healthyHueMax: 168,
    minLeafSaturation: 18,
    minLeafValue: 15,
    maxBackgroundValue: 96,
    detectWhitePowdery: true,
  },
  custom: {
    presetKey: 'custom',
    name: 'Calibração Manual HSV',
    description: 'Ajuste fino personalizado dos limiares de matiz (Hue) e saturação.',
    lesionHueMin: 4,
    chlorosisHueMin: 35,
    healthyHueMin: 64,
    healthyHueMax: 168,
    minLeafSaturation: 18,
    minLeafValue: 14,
    maxBackgroundValue: 96,
  },
};

/**
 * Classificação de cada célula da grade de segmentação visual:
 * 0 = Fundo da Prancheta A4
 * 1 = Tecido Foliar Sadio (Verde)
 * 2 = Clorose / Halo Amarelo
 * 3 = Necrose / Pústula (Lesão Ativa)
 * 4 = Marcador Fiducial ArUco
 */
export type CellClass = 0 | 1 | 2 | 3 | 4;

export interface LeafSeverityResult {
  severityPct: number;        // % total da folha afetada (Necrose + Clorose)
  healthyPct: number;         // % de tecido verde sadio
  necrosisPct: number;        // % de área necrosada/pústula em relação à folha
  chlorosisPct: number;       // % de halo clorótico em relação à folha
  leafAreaMm2: number;        // Área total da folha em mm²
  leafAreaCm2: number;        // Área total da folha em cm²
  lesionAreaMm2: number;      // Área total lesionada em mm²
  lesionAreaCm2: number;      // Área total lesionada em cm²
  healthyAreaMm2: number;     // Área sadia em mm²
  healthyAreaCm2: number;     // Área sadia em cm²
  lesionCountEst: number;     // Número estimado de focos/pústulas
  scaleMmPerPixel: number;    // Fator de calibração (mm por pixel)
  calibrationSource: 'aruco_multi' | 'aruco_single' | 'default_a4';
  arucoCount: number;         // Quantidade de marcadores ArUco usados na calibração
  arucoIds: number[];         // IDs dos marcadores ArUco identificados
  processingTimeMs: number;   // Tempo de processamento do algoritmo (ms)
  totalLeafPixels: number;
  totalLesionPixels: number;
  gridCols: number;
  gridRows: number;
  segmentationGrid: CellClass[][]; // Grade para renderização da máscara de falsas cores
  originalColorGrid: string[][];   // Cores RGB originais por célula para visualização lado a lado
}

// Tamanho físico real do marcador ArUco impresso na prancheta A4 em escala 1:1 (45.0 mm)
const PHYSICAL_ARUCO_SIZE_MM = 45.0;

/**
 * Converte um pixel RGB (0-255) para HSV:
 * H: 0 a 360°
 * S: 0 a 100%
 * V: 0 a 100%
 */
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  const v = (max / 255) * 100;
  const s = max === 0 ? 0 : (d / max) * 100;

  let h = 0;
  if (d !== 0) {
    if (max === r) {
      h = ((g - b) / d) % 6;
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }

  return [h, s, v];
}

/**
 * Calcula a escala métrica real (mm/pixel) a partir dos marcadores ArUco detectados no frame.
 */
export function computeMetricScale(
  markers: DetectedArucoMarker[],
  frameWidth: number,
  frameHeight: number
): { mmPerPixel: number; source: 'aruco_multi' | 'aruco_single' | 'default_a4' } {
  if (markers.length >= 2) {
    // Média do perímetro de todos os marcadores detectados para máxima estabilidade sub-pixel
    let sumSidePx = 0;
    let countEdges = 0;
    for (const m of markers) {
      const c = m.corners;
      for (let i = 0; i < 4; i++) {
        const p1 = c[i];
        const p2 = c[(i + 1) % 4];
        sumSidePx += Math.hypot(p2.x - p1.x, p2.y - p1.y);
        countEdges++;
      }
    }
    const avgSidePx = sumSidePx / Math.max(1, countEdges);
    if (avgSidePx > 8) {
      return {
        mmPerPixel: PHYSICAL_ARUCO_SIZE_MM / avgSidePx,
        source: 'aruco_multi',
      };
    }
  } else if (markers.length === 1) {
    const c = markers[0].corners;
    const e0 = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y);
    const e1 = Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y);
    const e2 = Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
    const e3 = Math.hypot(c[0].x - c[3].x, c[0].y - c[3].y);
    const avgSidePx = (e0 + e1 + e2 + e3) / 4;
    if (avgSidePx > 8) {
      return {
        mmPerPixel: PHYSICAL_ARUCO_SIZE_MM / avgSidePx,
        source: 'aruco_single',
      };
    }
  }

  // Fallback caso em modo livre sem ArUco: assume que a largura menor do frame corresponde aos 210mm da folha A4 com margem
  const minDim = Math.min(frameWidth, frameHeight);
  return {
    mmPerPixel: 220.0 / Math.max(100, minDim),
    source: 'default_a4',
  };
}

/**
 * Verifica se um ponto (x, y) cai dentro da caixa de um marcador ArUco (com margem da quiet zone)
 */
function isInsideAnyAruco(x: number, y: number, markers: DetectedArucoMarker[]): boolean {
  for (const m of markers) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of m.corners) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const pad = Math.max(6, (maxX - minX) * 0.22);
    if (x >= minX - pad && x <= maxX + pad && y >= minY - pad && y <= maxY + pad) {
      return true;
    }
  }
  return false;
}

/**
 * Executa a análise completa de severidade foliar em um buffer de imagem RGBA/BGRA.
 */
export function analyzeLeafSeverity(
  rawBuffer: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  pixelFormat: string = 'RGBA',
  thresholds: HsvThresholds = DISEASE_PRESETS.rust,
  preDetectedMarkers?: DetectedArucoMarker[]
): LeafSeverityResult {
  const startTime = Date.now();

  // 1. Detecta marcadores ArUco caso ainda não tenham sido passados
  const markers =
    preDetectedMarkers !== undefined
      ? preDetectedMarkers
      : detectArucoMarkers(rawBuffer, width, height, pixelFormat);

  // 2. Calcula calibração métrica (mm/pixel e mm²/pixel)
  const { mmPerPixel, source } = computeMetricScale(markers, width, height);
  const mm2PerPixel = mmPerPixel * mmPerPixel;

  const isBGRA = pixelFormat === 'BGRA';
  const rOffset = isBGRA ? 2 : 0;
  const bOffset = isBGRA ? 0 : 2;

  // Grade visual compacta (36 colunas x 48 linhas) para renderização rápida na tela
  const gridCols = 36;
  const gridRows = 48;
  const segmentationGrid: CellClass[][] = Array.from({ length: gridRows }, () =>
    new Array<CellClass>(gridCols).fill(0)
  );
  const originalColorGrid: string[][] = Array.from({ length: gridRows }, () =>
    new Array<string>(gridCols).fill('#6B7280')
  );

  // Acumuladores por célula da grade para voto majoritário
  const cellHealthyVotes = new Int32Array(gridRows * gridCols);
  const cellChlorosisVotes = new Int32Array(gridRows * gridCols);
  const cellNecrosisVotes = new Int32Array(gridRows * gridCols);
  const cellArucoVotes = new Int32Array(gridRows * gridCols);
  const cellTotalVotes = new Int32Array(gridRows * gridCols);

  let healthyPixels = 0;
  let chlorosisPixels = 0;
  let necrosisPixels = 0;

  // Margem perimetral de 6% para ignorar bordas externas fora da prancheta
  const minX = Math.floor(width * 0.06);
  const maxX = Math.floor(width * 0.94);
  const minY = Math.floor(height * 0.06);
  const maxY = Math.floor(height * 0.94);

  // Centróide estimado da folha (centro da prancheta) para ajudar a filtrar Oídio ou necrose interna
  const centerX = width * 0.5;
  const centerY = height * 0.5;
  const maxLeafRadiusX = width * 0.36;
  const maxLeafRadiusY = height * 0.38;

  for (let y = minY; y < maxY; y++) {
    const gRow = Math.min(gridRows - 1, Math.floor(((y - minY) / (maxY - minY)) * gridRows));

    for (let x = minX; x < maxX; x++) {
      const idx = (y * width + x) * 4;
      const r = rawBuffer[idx + rOffset];
      const g = rawBuffer[idx + 1];
      const b = rawBuffer[idx + bOffset];

      const gCol = Math.min(gridCols - 1, Math.floor(((x - minX) / (maxX - minX)) * gridCols));
      const cellIdx = gRow * gridCols + gCol;
      cellTotalVotes[cellIdx]++;

      // Amostra a cor central de cada célula para o preview original
      if (cellTotalVotes[cellIdx] === 1) {
        originalColorGrid[gRow][gCol] = `rgb(${r},${g},${b})`;
      }

      // 1. Exclui região dos marcadores ArUco
      if (isInsideAnyAruco(x, y, markers)) {
        cellArucoVotes[cellIdx]++;
        continue;
      }

      const [h, s, v] = rgbToHsv(r, g, b);

      // 2. Descarta fundo Azul Cromático da prancheta (H entre 185° e 265°)
      if (h >= 185 && h <= 265 && s > 20) {
        continue;
      }

      // 3. Caso especial Oídio: micélio branco-acinzentado na região central da folha
      const normDist =
        Math.pow((x - centerX) / maxLeafRadiusX, 2) +
        Math.pow((y - centerY) / maxLeafRadiusY, 2);

      if (
        thresholds.detectWhitePowdery &&
        normDist < 0.75 &&
        s >= 6 &&
        s < thresholds.minLeafSaturation &&
        v >= 68 &&
        v <= 94 &&
        g >= r * 0.92
      ) {
        necrosisPixels++;
        cellNecrosisVotes[cellIdx]++;
        continue;
      }

      // 4. Descarta fundo neutro da prancheta (Cinza 18%, Grafite Escuro ou Branco Técnico)
      if (s < thresholds.minLeafSaturation || v < thresholds.minLeafValue || v > thresholds.maxBackgroundValue) {
        // Exceção: centro de lesão necrótica muito escura (marrom-café/preta) cercada por folha
        if (normDist < 0.65 && v >= 8 && v < 28 && s >= 12 && h >= 5 && h <= 55) {
          necrosisPixels++;
          cellNecrosisVotes[cellIdx]++;
        }
        continue;
      }

      // 5. Classificação Fitopatológica por Matiz (Hue)
      if (h >= thresholds.healthyHueMin && h <= thresholds.healthyHueMax) {
        // Tecido Foliar Verde Sadio
        healthyPixels++;
        cellHealthyPixelsVote(cellHealthyVotes, cellIdx);
      } else if (h >= thresholds.chlorosisHueMin && h < thresholds.healthyHueMin) {
        // Halo Clorótico Amarelo / Amarelo-Esverdeado
        chlorosisPixels++;
        cellChlorosisVotes[cellIdx]++;
      } else if (
        (h >= thresholds.lesionHueMin && h < thresholds.chlorosisHueMin) ||
        (h >= 340 && h <= 360) ||
        (h >= 0 && h < thresholds.lesionHueMin && s > 28)
      ) {
        // Lesão Necrótica / Pústula Castanho-Avermelhada / Marrom
        necrosisPixels++;
        cellNecrosisVotes[cellIdx]++;
      }
    }
  }

  // Consolida a grade de segmentação por voto e conta focos infecciosos
  let lesionClusters = 0;
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const cellIdx = r * gridCols + c;
      const total = Math.max(1, cellTotalVotes[cellIdx]);
      const arucoV = cellArucoVotes[cellIdx];
      const healthyV = cellHealthyVotes[cellIdx];
      const chlorV = cellChlorosisVotes[cellIdx];
      const necrV = cellNecrosisVotes[cellIdx];
      const leafV = healthyV + chlorV + necrV;

      if (arucoV > total * 0.35) {
        segmentationGrid[r][c] = 4;
      } else if (leafV < total * 0.2) {
        segmentationGrid[r][c] = 0;
      } else if (necrV > 0 && necrV >= chlorV && necrV >= healthyV * 0.28) {
        segmentationGrid[r][c] = 3;
      } else if (chlorV > 0 && chlorV >= healthyV * 0.32) {
        segmentationGrid[r][c] = 2;
      } else {
        segmentationGrid[r][c] = 1;
      }
    }
  }

  // Estimativa de número de lesões/focos na grade
  const visited = new Uint8Array(gridRows * gridCols);
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r * gridCols + c;
      if (!visited[idx] && (segmentationGrid[r][c] === 2 || segmentationGrid[r][c] === 3)) {
        lesionClusters++;
        // Flood-fill 8-conectado simples na grade
        const queue = [[r, c]];
        visited[idx] = 1;
        while (queue.length > 0) {
          const [cr, cc] = queue.pop()!;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = cr + dr;
              const nc = cc + dc;
              if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols) {
                const nIdx = nr * gridCols + nc;
                if (
                  !visited[nIdx] &&
                  (segmentationGrid[nr][nc] === 2 || segmentationGrid[nr][nc] === 3)
                ) {
                  visited[nIdx] = 1;
                  queue.push([nr, nc]);
                }
              }
            }
          }
        }
      }
    }
  }

  const totalLesionPixels = necrosisPixels + chlorosisPixels;
  const totalLeafPixels = healthyPixels + totalLesionPixels;

  const severityPct =
    totalLeafPixels > 0 ? Number(((totalLesionPixels / totalLeafPixels) * 100).toFixed(2)) : 0;
  const healthyPct =
    totalLeafPixels > 0 ? Number((100 - severityPct).toFixed(2)) : 0;
  const necrosisPct =
    totalLeafPixels > 0 ? Number(((necrosisPixels / totalLeafPixels) * 100).toFixed(2)) : 0;
  const chlorosisPct =
    totalLeafPixels > 0 ? Number(((chlorosisPixels / totalLeafPixels) * 100).toFixed(2)) : 0;

  const leafAreaMm2 = Math.round(totalLeafPixels * mm2PerPixel);
  const lesionAreaMm2 = Math.round(totalLesionPixels * mm2PerPixel);
  const healthyAreaMm2 = Math.max(0, leafAreaMm2 - lesionAreaMm2);

  const leafAreaCm2 = Number((leafAreaMm2 / 100).toFixed(2));
  const lesionAreaCm2 = Number((lesionAreaMm2 / 100).toFixed(2));
  const healthyAreaCm2 = Number((healthyAreaMm2 / 100).toFixed(2));

  const processingTimeMs = Math.max(1, Date.now() - startTime);

  return {
    severityPct,
    healthyPct,
    necrosisPct,
    chlorosisPct,
    leafAreaMm2,
    leafAreaCm2,
    lesionAreaMm2,
    lesionAreaCm2,
    healthyAreaMm2,
    healthyAreaCm2,
    lesionCountEst: lesionClusters,
    scaleMmPerPixel: Number(mmPerPixel.toFixed(4)),
    calibrationSource: source,
    arucoCount: markers.length,
    arucoIds: markers.map((m) => m.id),
    processingTimeMs,
    totalLeafPixels,
    totalLesionPixels,
    gridCols,
    gridRows,
    segmentationGrid,
    originalColorGrid,
  };
}

function cellHealthyPixelsVote(arr: Int32Array, idx: number) {
  arr[idx]++;
}

// ============================================================================
// GERADOR DE AMOSTRAS SINTÉTICAS REALISTAS (COM PRANCHETA A4 + ARUCO REAIS)
// ============================================================================

export interface SyntheticScenario {
  id: string;
  title: string;
  subtitle: string;
  preset: DiseasePresetKey;
  expectedRange: string;
  lesionSpots: Array<{
    relX: number; // -0.7 a +0.7 relativo ao raio da folha
    relY: number; // -0.75 a +0.75 relativo ao raio da folha
    radius: number; // 0.03 a 0.22 relativo ao raio da folha
    chlorosisHaloFactor: number; // 1.3 a 2.1
  }>;
}

export const SYNTHETIC_TEST_SCENARIOS: SyntheticScenario[] = [
  {
    id: 'healthy_control',
    title: '1. Folha Sadia (Fungicida Padrão)',
    subtitle: 'Folíolo de soja vigoroso sem pústulas visíveis (< 1% severidade)',
    preset: 'rust',
    expectedRange: '0% – 1%',
    lesionSpots: [
      { relX: 0.25, relY: -0.15, radius: 0.035, chlorosisHaloFactor: 1.4 },
    ],
  },
  {
    id: 'rust_low',
    title: '2. Ferrugem Asiática — Inicial',
    subtitle: 'Primeiras pústulas no terço baixeiro com pequenos halos cloróticos (~6%)',
    preset: 'rust',
    expectedRange: '4% – 8%',
    lesionSpots: [
      { relX: -0.28, relY: -0.32, radius: 0.08, chlorosisHaloFactor: 1.6 },
      { relX: 0.22, relY: -0.18, radius: 0.075, chlorosisHaloFactor: 1.55 },
      { relX: -0.12, relY: 0.15, radius: 0.085, chlorosisHaloFactor: 1.65 },
      { relX: 0.31, relY: 0.28, radius: 0.07, chlorosisHaloFactor: 1.5 },
      { relX: 0.02, relY: 0.48, radius: 0.065, chlorosisHaloFactor: 1.5 },
    ],
  },
  {
    id: 'rust_moderate',
    title: '3. Ferrugem Asiática — Moderada',
    subtitle: 'Múltiplas urédias coalescentes e clorose acentuada no terço médio (~19%)',
    preset: 'rust',
    expectedRange: '15% – 24%',
    lesionSpots: [
      { relX: -0.32, relY: -0.42, radius: 0.12, chlorosisHaloFactor: 1.75 },
      { relX: 0.26, relY: -0.35, radius: 0.115, chlorosisHaloFactor: 1.7 },
      { relX: -0.05, relY: -0.12, radius: 0.13, chlorosisHaloFactor: 1.8 },
      { relX: -0.38, relY: 0.14, radius: 0.11, chlorosisHaloFactor: 1.7 },
      { relX: 0.34, relY: 0.12, radius: 0.125, chlorosisHaloFactor: 1.75 },
      { relX: -0.14, relY: 0.38, radius: 0.12, chlorosisHaloFactor: 1.75 },
      { relX: 0.22, relY: 0.46, radius: 0.105, chlorosisHaloFactor: 1.65 },
    ],
  },
  {
    id: 'target_spot_high',
    title: '4. Mancha-Alvo — Alta Pressão',
    subtitle: 'Lesões necróticas zonadas extensas com halo amarelo largo (~38%)',
    preset: 'target_spot',
    expectedRange: '32% – 44%',
    lesionSpots: [
      { relX: -0.3, relY: -0.4, radius: 0.17, chlorosisHaloFactor: 1.85 },
      { relX: 0.28, relY: -0.32, radius: 0.165, chlorosisHaloFactor: 1.85 },
      { relX: 0.0, relY: 0.0, radius: 0.19, chlorosisHaloFactor: 1.9 },
      { relX: -0.34, relY: 0.22, radius: 0.16, chlorosisHaloFactor: 1.8 },
      { relX: 0.32, relY: 0.26, radius: 0.17, chlorosisHaloFactor: 1.85 },
      { relX: 0.02, relY: 0.48, radius: 0.155, chlorosisHaloFactor: 1.8 },
    ],
  },
  {
    id: 'severe_witness',
    title: '5. Testemunha Sem Controle (Severa)',
    subtitle: 'Coalescência generalizada de necrose e clorose pré-desfolha (> 58%)',
    preset: 'rust',
    expectedRange: '55% – 72%',
    lesionSpots: [
      { relX: -0.32, relY: -0.45, radius: 0.22, chlorosisHaloFactor: 1.95 },
      { relX: 0.28, relY: -0.42, radius: 0.21, chlorosisHaloFactor: 1.95 },
      { relX: -0.36, relY: -0.05, radius: 0.23, chlorosisHaloFactor: 1.95 },
      { relX: 0.04, relY: -0.08, radius: 0.24, chlorosisHaloFactor: 2.0 },
      { relX: 0.36, relY: 0.02, radius: 0.22, chlorosisHaloFactor: 1.95 },
      { relX: -0.28, relY: 0.36, radius: 0.22, chlorosisHaloFactor: 1.95 },
      { relX: 0.24, relY: 0.4, radius: 0.22, chlorosisHaloFactor: 1.95 },
    ],
  },
];

// Matrizes 6x6 exatas dos 4 marcadores ArUco DICT_4X4_50 (IDs 0, 1, 2, 3)
const ARUCO_GRIDS_6X6: number[][][] = [
  // ID 0 (TL)
  [
    [0, 0, 0, 0, 0, 0],
    [0, 1, 0, 1, 1, 0],
    [0, 0, 1, 0, 1, 0],
    [0, 0, 0, 1, 1, 0],
    [0, 0, 0, 1, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ],
  // ID 1 (TR)
  [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
    [0, 1, 1, 1, 1, 0],
    [0, 1, 0, 0, 1, 0],
    [0, 1, 0, 1, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ],
  // ID 2 (BL)
  [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 1, 1, 0],
    [0, 0, 0, 1, 1, 0],
    [0, 0, 0, 1, 0, 0],
    [0, 1, 1, 0, 1, 0],
    [0, 0, 0, 0, 0, 0],
  ],
  // ID 3 (BR)
  [
    [0, 0, 0, 0, 0, 0],
    [0, 1, 0, 0, 1, 0],
    [0, 1, 0, 0, 1, 0],
    [0, 0, 1, 0, 0, 0],
    [0, 0, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ],
];

/**
 * Gera um buffer RGBA (270 x 360) contendo:
 * - Fundo da Prancheta A4 (Cinza 18% Neutro #6B7280)
 * - 4 Marcadores ArUco DICT_4X4_50 com zona de silêncio branca nos 4 cantos
 * - Folíolo de soja realista no centro com nervuras, halo clorótico e pústulas necróticas
 */
export function generateSyntheticLeafBuffer(
  scenario: SyntheticScenario,
  boardTheme: 'gray' | 'dark' | 'white' = 'gray',
  width: number = 270,
  height: number = 360
): { buffer: Uint8Array; width: number; height: number } {
  const buffer = new Uint8Array(width * height * 4);

  // 1. Preenche fundo da prancheta
  const bgRgb =
    boardTheme === 'dark'
      ? [30, 41, 59]
      : boardTheme === 'white'
      ? [248, 250, 252]
      : [107, 114, 128]; // Cinza 18%

  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    buffer[idx] = bgRgb[0];
    buffer[idx + 1] = bgRgb[1];
    buffer[idx + 2] = bgRgb[2];
    buffer[idx + 3] = 255;
  }

  // 2. Desenha os 4 marcadores ArUco nos cantos (42x42 px + 6px de quiet zone branca = 54x54 px)
  const markerPx = 42;
  const quietPx = 6;
  const boxPx = markerPx + quietPx * 2;
  const cellPx = markerPx / 6; // 7 px exatos por célula

  const cornersPos = [
    { x: 18, y: 18, grid: ARUCO_GRIDS_6X6[0] }, // TL: ID 0
    { x: width - 18 - boxPx, y: 18, grid: ARUCO_GRIDS_6X6[1] }, // TR: ID 1
    { x: 18, y: height - 18 - boxPx, grid: ARUCO_GRIDS_6X6[2] }, // BL: ID 2
    { x: width - 18 - boxPx, y: height - 18 - boxPx, grid: ARUCO_GRIDS_6X6[3] }, // BR: ID 3
  ];

  for (const pos of cornersPos) {
    // Zona de silêncio branca
    for (let dy = 0; dy < boxPx; dy++) {
      for (let dx = 0; dx < boxPx; dx++) {
        const px = pos.x + dx;
        const py = pos.y + dy;
        if (px >= 0 && px < width && py >= 0 && py < height) {
          const idx = (py * width + px) * 4;
          buffer[idx] = 255;
          buffer[idx + 1] = 255;
          buffer[idx + 2] = 255;
        }
      }
    }

    // Células 6x6 do marcador ArUco
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const val = pos.grid[r][c] === 1 ? 255 : 0;
        const startX = pos.x + quietPx + c * cellPx;
        const startY = pos.y + quietPx + r * cellPx;
        for (let dy = 0; dy < cellPx; dy++) {
          for (let dx = 0; dx < cellPx; dx++) {
            const px = startX + dx;
            const py = startY + dy;
            const idx = (py * width + px) * 4;
            buffer[idx] = val;
            buffer[idx + 1] = val;
            buffer[idx + 2] = val;
          }
        }
      }
    }
  }

  // 3. Desenha o Limbo Foliar Ovado-Lanceolado no centro da prancheta
  const cx = width * 0.5;
  const cy = height * 0.5;
  const leafRx = width * 0.27;  // ~73 px de semieixo horizontal
  const leafRy = height * 0.30; // ~108 px de semieixo vertical

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ny = (y - cy) / leafRy;
      if (ny < -1.0 || ny > 1.0) continue;

      // Equação anatômica de folíolo de soja (mais largo no terço médio-basal e afilado no ápice)
      const widthProfile = Math.sqrt(Math.max(0, 1 - ny * ny)) * (1 - 0.18 * ny);
      const nx = (x - cx) / leafRx;

      if (Math.abs(nx) <= widthProfile) {
        const idx = (y * width + x) * 4;

        // Verde clorofila base com leve gradiente natural do centro para a borda e nervuras
        const veinDist = Math.abs(nx) - Math.abs(Math.sin(ny * 12) * 0.04);
        const isMainVein = Math.abs(nx) < 0.025 && ny > -0.85;
        let r = isMainVein ? 74 : 42;
        let g = isMainVein ? 168 : 138 - Math.round(Math.abs(nx) * 22);
        let b = isMainVein ? 58 : 44;

        // Verifica proximidade a cada foco de lesão do cenário
        let inNecrosis = false;
        let inChlorosis = false;

        for (const spot of scenario.lesionSpots) {
          const dist = Math.hypot(nx - spot.relX, ny - spot.relY);
          if (dist <= spot.radius) {
            inNecrosis = true;
            break;
          } else if (dist <= spot.radius * spot.chlorosisHaloFactor) {
            inChlorosis = true;
          }
        }

        if (inNecrosis) {
          // Pústula / Lesão Necrótica Castanho-Avermelhada (Hue ~ 18°-26°, alta saturação)
          r = 148;
          g = 72;
          b = 24;
        } else if (inChlorosis) {
          // Halo Clorótico Amarelo-Ouro (Hue ~ 48°-54°)
          r = 218;
          g = 188;
          b = 34;
        } else if (veinDist < 0.01) {
          r = 56;
          g = 150;
          b = 48;
        }

        buffer[idx] = r;
        buffer[idx + 1] = g;
        buffer[idx + 2] = b;
        buffer[idx + 3] = 255;
      }
    }
  }

  return { buffer, width, height };
}

