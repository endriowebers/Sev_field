import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';
import { db } from '../database';

export interface PackagePaths {
  packageDir: string;
  csvPath: string;
  jsonPath: string;
  readmePath: string;
  cleanExpName: string;
}

/**
 * Sanitiza texto para uso seguro em nomes de diretórios e arquivos em qualquer SO
 */
export function sanitizeName(name: string | null | undefined, fallback: string = 'Item'): string {
  if (!name || !name.trim()) return fallback;
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_');
}

/**
 * Limpa e interpreta um texto JSON do SevField com tolerância a BOM,
 * aspas tipográficas do WhatsApp/iOS, blocos markdown e texto extra ao redor.
 */
export function parseSevFieldJson(rawText: string): any {
  if (!rawText || !rawText.trim()) {
    throw new Error('Conteúdo vazio. Selecione um arquivo .json/.zip ou cole o código JSON completo.');
  }

  let cleaned = rawText
    .replace(/^\uFEFF/, '') // remove UTF-8 BOM
    .replace(/[\u201C\u201D]/g, '"') // aspas duplas curvas -> retas
    .replace(/[\u2018\u2019]/g, "'") // aspas simples curvas -> retas
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Tenta parse direto primeiro
  try {
    return JSON.parse(cleaned);
  } catch {
    // Se houver texto extra antes/depois (ex.: encaminhamento de mensagem), extrai o objeto JSON externo
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(candidate);
      } catch {
        // Continua para mensagem de erro clara abaixo
      }
    }

    if (firstBrace !== -1 && (lastBrace === -1 || lastBrace <= firstBrace || !cleaned.trim().endsWith('}'))) {
      throw new Error(
        'O texto JSON parece cortado ou incompleto (comum ao copiar textos longos no WhatsApp). Compartilhe e importe o arquivo .json ou .zip diretamente.'
      );
    }

    throw new Error(
      'Formato JSON inválido. Verifique se o arquivo é um croqui (.json), sincronização da equipe (.json) ou pacote (.zip) exportado pelo SevField.'
    );
  }
}

/**
 * Retorna os caminhos canônicos estruturados do pacote de dados do ensaio no dispositivo
 */
export function getExperimentPackagePaths(experimentId: number, experimentName?: string): PackagePaths {
  let expName = experimentName;
  if (!expName) {
    try {
      const exp = db.getFirstSync<{ name: string }>('SELECT name FROM experiments WHERE id = ?', experimentId);
      expName = exp?.name || 'Ensaio';
    } catch {
      expName = 'Ensaio';
    }
  }

  const cleanExpName = sanitizeName(expName, 'Ensaio');
  const packageDir = `${FileSystem.documentDirectory}packages/${cleanExpName}_ID${experimentId}/`;
  const csvPath = `${packageDir}metadata.csv`;
  const jsonPath = `${packageDir}croqui_ensaio.json`;
  const readmePath = `${packageDir}LEIA_ME_SINCRONIZACAO_DRIVE.txt`;

  return {
    packageDir,
    csvPath,
    jsonPath,
    readmePath,
    cleanExpName,
  };
}

/**
 * Garante que o diretório físico do pacote do ensaio exista no armazenamento do dispositivo
 */
export async function ensurePackageDirectories(experimentId: number, experimentName?: string): Promise<PackagePaths> {
  const paths = getExperimentPackagePaths(experimentId, experimentName);

  const pkgInfo = await FileSystem.getInfoAsync(paths.packageDir);
  if (!pkgInfo.exists) {
    await FileSystem.makeDirectoryAsync(paths.packageDir, { intermediates: true });
  }

  return paths;
}

/**
 * Monta o objeto JSON canônico de configuração/croqui do ensaio (100% compatível com Android e PWA iOS)
 */
export function buildCroquiBundle(experimentId: number) {
  const exp = db.getFirstSync<any>('SELECT * FROM experiments WHERE id = ?', experimentId);
  const treats = db.getAllSync<any>(
    'SELECT * FROM treatments WHERE experiment_id = ? ORDER BY treatment_number ASC',
    experimentId
  );
  const strat = db.getFirstSync<any>('SELECT * FROM stratifications WHERE experiment_id = ?', experimentId);
  const plots = db.getAllSync<any>(
    'SELECT * FROM plots WHERE experiment_id = ? ORDER BY position ASC',
    experimentId
  );

  return {
    app: 'SevField',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    experiment: exp,
    treatments: treats,
    stratification: strat,
    plots: plots.map((p) => ({
      block: p.block_number,
      treatment: p.treatment_number,
      treatmentName: p.treatment_name,
      row: p.grid_row,
      col: p.grid_col,
      pos: p.position,
    })),
  };
}

/**
 * Monta o objeto JSON canônico de sincronização de avaliações da equipe (EVALUATIONS_SYNC)
 */
export function buildTeamSyncBundle(experimentId: number) {
  const exp = db.getFirstSync<any>('SELECT name, evaluator FROM experiments WHERE id = ?', experimentId);
  const rows = fetchStructuredCaptures(experimentId);

  return {
    app: 'SevField',
    version: '1.0',
    type: 'EVALUATIONS_SYNC',
    exportedAt: new Date().toISOString(),
    experimentName: exp?.name,
    evaluator: exp?.evaluator,
    totalCaptures: rows.length,
    captures: rows.map((r) => ({
      bloco: r.bloco,
      tratamento_num: r.tratamento_num,
      parcela: r.parcela,
      linha_croqui: r.linha_croqui,
      coluna_croqui: r.coluna_croqui,
      timestamp: r.timestamp,
      avaliador: r.avaliador,
      estrato: r.estrato,
      subamostra: r.subamostra,
      face_folha: r.face_folha,
      caminho_hierarquico: r.caminho_hierarquico,
      severidade_pct: r.severidade_pct,
      tipo_avaliacao: r.tipo_avaliacao || 'visual',
      desfolha: r.desfolha,
      metadata: r.metadata,
    })),
  };
}

/**
 * Salva um objeto JSON dentro de um arquivo .zip ultraleve (~2 KB) e compartilha via Share Sheet.
 * O formato .zip é 100% aceito para download e envio pelo WhatsApp no Android e no iOS
 * (evitando bloqueios de arquivos .json no WhatsApp Android).
 */
export async function shareJsonAsZipFile(
  zipFileName: string,
  innerJsonName: string,
  payload: object,
  dialogTitle: string
): Promise<string> {
  const safeZip = zipFileName.endsWith('.zip') ? zipFileName : `${zipFileName}.zip`;
  const zip = new JSZip();
  zip.file(innerJsonName, JSON.stringify(payload, null, 2));

  const zipBase64 = await zip.generateAsync({
    type: 'base64',
    compression: 'DEFLATE',
  });

  const zipPath = `${FileSystem.cacheDirectory}${safeZip}`;
  await FileSystem.writeAsStringAsync(zipPath, zipBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(zipPath, {
      mimeType: 'application/zip',
      dialogTitle,
      UTI: 'public.zip-archive',
    });
  }

  return zipPath;
}

/**
 * Salva um objeto JSON como arquivo físico .json no cache e compartilha via Share Sheet nativo
 * (evita truncamento de texto longo no WhatsApp/Telegram e permite importação direta como arquivo)
 */
export async function shareJsonFile(
  fileName: string,
  payload: object,
  dialogTitle: string
): Promise<string> {
  const safeName = fileName.endsWith('.json') ? fileName : `${fileName}.json`;
  const filePath = `${FileSystem.cacheDirectory}${safeName}`;
  const jsonStr = JSON.stringify(payload, null, 2);

  await FileSystem.writeAsStringAsync(filePath, jsonStr, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(filePath, {
      mimeType: 'application/json',
      dialogTitle,
      UTI: 'public.json',
    });
  }

  return filePath;
}

/**
 * Compartilha o arquivo metadata.csv oficial (33 colunas) como anexo .csv real
 */
export async function shareCsvFile(experimentId: number): Promise<string> {
  const paths = await syncExperimentPackageFiles(experimentId);
  const csvContent = await FileSystem.readAsStringAsync(paths.csvPath, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const exportFileName = `metadata_${paths.cleanExpName}.csv`;
  const exportPath = `${FileSystem.cacheDirectory}${exportFileName}`;
  await FileSystem.writeAsStringAsync(exportPath, csvContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(exportPath, {
      mimeType: 'text/csv',
      dialogTitle: `Exportar Tabela CSV — ${paths.cleanExpName}`,
      UTI: 'public.comma-separated-values-text',
    });
  }

  return exportPath;
}

/**
 * Consulta todos os registros estruturados de severidade do banco de dados
 */
export function fetchStructuredCaptures(experimentId: number) {
  const query = `
    SELECT 
      c.id as id_captura,
      c.file_path,
      c.timestamp,
      e.name as experimento,
      e.evaluator as avaliador,
      e.crop as cultura,
      e.target as alvo,
      p.block_number as bloco,
      p.treatment_number as tratamento_num,
      p.treatment_name as tratamento_desc,
      p.position as parcela,
      p.grid_row as linha_croqui,
      p.grid_col as coluna_croqui,
      c.level_value as estrato,
      c.sublevel_value as subamostra,
      c.leaf_surface as face_folha,
      c.strata_path as caminho_hierarquico,
      c.severity_value as severidade_pct,
      c.evaluation_type as tipo_avaliacao,
      c.is_defoliated as desfolha,
      c.metadata
    FROM captures c
    JOIN plots p ON c.plot_id = p.id
    JOIN experiments e ON p.experiment_id = e.id
    WHERE e.id = ?
    ORDER BY p.grid_row, p.grid_col, c.id
  `;
  return db.getAllSync<any>(query, experimentId);
}

/**
 * Sincroniza em disco os arquivos do pacote (metadata.csv de 33 colunas, croqui_ensaio.json e LEIA_ME)
 */
export async function syncExperimentPackageFiles(experimentId: number): Promise<PackagePaths> {
  const paths = await ensurePackageDirectories(experimentId);
  const rows = fetchStructuredCaptures(experimentId);

  const sampleOccurrences: Record<string, number> = {};
  const processedRows: any[] = [];

  for (const r of rows) {
    const fullPath = r.caminho_hierarquico || `${r.estrato || 'Geral'} › ${r.subamostra || 'Amostra'}`;
    let statusDuplicacao = 'ORIGINAL';
    let filename = 'AVALIACAO_VISUAL_SEM_FOTO';

    if (r.desfolha === 1) {
      statusDuplicacao = 'DESFOLHA_REGISTRADA';
      filename = 'DESFOLHA_SEM_IMAGEM';
    } else {
      const sampleKey = `P${r.parcela}_${fullPath}`;
      const count = (sampleOccurrences[sampleKey] || 0) + 1;
      sampleOccurrences[sampleKey] = count;
      if (count > 1) {
        statusDuplicacao = `REAVALIACAO_DUPLICADA_DUP${count} (Manter ambas)`;
      }
    }

    processedRows.push({
      ...r,
      filename,
      statusDuplicacao,
    });
  }

  // Monta e grava metadata.csv (33 colunas canônicas, 100% compatível com PWA e R/Python)
  const headers = [
    'ID_Captura',
    'Nome_Arquivo',
    'Data_Hora',
    'Experimento',
    'Avaliador',
    'Cultura',
    'Alvo',
    'Bloco',
    'Tratamento_Num',
    'Tratamento_Desc',
    'Parcela',
    'Linha_Croqui',
    'Coluna_Croqui',
    'Estrato',
    'Subamostra',
    'Face_Folha',
    'Caminho_Hierarquico',
    'Severidade_Visual_Pct',
    'Tipo_Avaliacao',
    'Desfolha_Ausente',
    'Status_Duplicacao',
    'Angulo_Inclinacao_Deg',
    'Nivel_Gravidade_OK',
    'Modo_Obturador',
    'Tolerancia_Nivel',
    'Aruco_Detectado',
    'Aruco_Qtd',
    'Aruco_IDs',
    'Nivel_Optico_OK',
    'Angulo_Optico_Deg',
    'Score_Optico_Pct',
    'Delay_Auto_Disparo_ms',
    'Metadados_Raw_JSON',
  ];

  const csvLines = [headers.join(';')];
  processedRows.forEach((r) => {
    let metaObj: any = {};
    try {
      if (r.metadata) metaObj = JSON.parse(r.metadata);
    } catch {}

    const safeTratDesc = String(r.tratamento_desc || '').replace(/"/g, '""');
    const safePath = String(r.caminho_hierarquico || `${r.estrato} › ${r.subamostra}`).replace(/"/g, '""');
    const safeMeta = String(r.metadata || '').replace(/"/g, '""');

    const line = [
      r.id_captura,
      r.filename,
      r.timestamp,
      r.experimento,
      r.avaliador,
      r.cultura,
      r.alvo,
      r.bloco,
      r.tratamento_num,
      `"${safeTratDesc}"`,
      r.parcela,
      r.linha_croqui,
      r.coluna_croqui,
      r.estrato,
      r.subamostra,
      r.face_folha || 'N/A',
      `"${safePath}"`,
      r.severidade_pct !== null && r.severidade_pct !== undefined ? r.severidade_pct : '',
      r.tipo_avaliacao || 'visual',
      r.desfolha === 1 ? 'SIM' : 'NAO',
      r.statusDuplicacao,
      metaObj.tilt_angle ?? '',
      metaObj.leveled ? 'SIM' : metaObj.leveled === false ? 'NAO' : '',
      metaObj.shutter_mode ?? '',
      metaObj.level_tolerance ?? '',
      metaObj.aruco_detected ? 'SIM' : metaObj.aruco_detected === false ? 'NAO' : '',
      metaObj.aruco_count ?? '',
      Array.isArray(metaObj.aruco_ids) ? metaObj.aruco_ids.join(',') : '',
      metaObj.optical_leveled ? 'SIM' : metaObj.optical_leveled === false ? 'NAO' : '',
      metaObj.optical_tilt_degrees ?? '',
      metaObj.optical_score ?? '',
      metaObj.auto_capture_delay_ms ?? '',
      `"${safeMeta}"`,
    ];
    csvLines.push(line.join(';'));
  });

  await FileSystem.writeAsStringAsync(paths.csvPath, csvLines.join('\n'), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  // Monta e grava croqui_ensaio.json
  const configBundle = buildCroquiBundle(experimentId);
  await FileSystem.writeAsStringAsync(paths.jsonPath, JSON.stringify(configBundle, null, 2), {
    encoding: FileSystem.EncodingType.UTF8,
  });

  // Monta e grava LEIA_ME_SINCRONIZACAO_DRIVE.txt
  const exp = configBundle.experiment;
  const visualCount = processedRows.filter((r) => r.desfolha !== 1).length;
  const defoliatedCount = processedRows.length - visualCount;
  const driveGuide = `
================================================================================
SEVFIELD — PACOTE DE DADOS DE SEVERIDADE A CAMPO
================================================================================

Ensaio: ${exp?.name || 'Ensaio'}
Avaliador: ${exp?.evaluator || 'N/A'}
Data do Pacote: ${new Date().toLocaleString()}
Total de Registros: ${rows.length}
Avaliações de Severidade (%): ${visualCount}
Registros de Desfolha: ${defoliatedCount}

CONTEÚDO DO PACOTE:
- metadata.csv: Planilha completa de severidade (33 colunas, separador ';').
- croqui_ensaio.json: Estrutura completa do croqui (importável no Android e iOS).
================================================================================
  `.trim();
  await FileSystem.writeAsStringAsync(paths.readmePath, driveGuide, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  return paths;
}

/**
 * Gera um pacote ZIP ultraleve (~15 KB) contendo metadata.csv, croqui_ensaio.json e LEIA-ME
 */
export async function generateDataOnlyZipPackage(
  experimentId: number,
  onProgress?: (ratio: number, statusText: string) => void
): Promise<string> {
  onProgress?.(0.1, 'Sincronizando dados e croqui...');
  const paths = await syncExperimentPackageFiles(experimentId);

  const zip = new JSZip();

  onProgress?.(0.4, 'Lendo metadados e configuração...');
  const csvContent = await FileSystem.readAsStringAsync(paths.csvPath, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const jsonContent = await FileSystem.readAsStringAsync(paths.jsonPath, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const readmeContent = await FileSystem.readAsStringAsync(paths.readmePath, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  zip.file('metadata.csv', csvContent);
  zip.file('croqui_ensaio.json', jsonContent);
  zip.file('LEIA_ME_SINCRONIZACAO_DRIVE.txt', readmeContent);

  onProgress?.(0.8, 'Compactando arquivo ZIP ultraleve...');
  const zipBase64 = await zip.generateAsync({
    type: 'base64',
    compression: 'DEFLATE',
  });

  const zipFileName = `${paths.cleanExpName}_Dados_Severidade.zip`;
  const zipPath = `${FileSystem.cacheDirectory}${zipFileName}`;

  await FileSystem.writeAsStringAsync(zipPath, zipBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  onProgress?.(1.0, 'Pacote gerado com sucesso!');
  return zipPath;
}
