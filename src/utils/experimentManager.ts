import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { db } from '../database';
import { StratumLevel, generateCartesianTasks } from '../types/stratification';
import { getExperimentPackagePaths, parseSevFieldJson, syncExperimentPackageFiles } from './packageManager';
import { BUILTIN_CROQUIS } from '../data/builtinCroquis';

export interface TreatmentItem {
  treatment_number: number;
  description: string;
  plot_count: number;
}

export interface ExperimentEvaluationStats {
  experimentId: number;
  name: string;
  evaluator: string;
  totalPlots: number;
  completedPlots: number;
  partialPlots: number;
  totalCaptures: number;
  treatmentCount: number;
}

export interface ImportResult {
  kind: 'sync' | 'croqui';
  experimentId: number;
  experimentName: string;
  insertedCount?: number;
  evaluator?: string;
  plotsCount?: number;
}

/**
 * Sugere automaticamente o nome da próxima avaliação sequencial.
 * Ex: "Soja_ex2" -> "Soja_ex2 - Av. 2"
 *     "Soja_ex2 - Av. 2" -> "Soja_ex2 - Av. 3"
 */
export function suggestNextEvaluationName(currentName: string): string {
  const trimmed = (currentName || 'Ensaio').trim();
  const avRegex = /(\b(?:av\.?|avalia[cç][aã]o)\s*)(\d+)\s*$/i;
  const match = trimmed.match(avRegex);
  if (match) {
    const nextNum = parseInt(match[2], 10) + 1;
    return trimmed.replace(avRegex, `$1${nextNum}`);
  }
  return `${trimmed} - Av. 2`;
}

/**
 * Gera a lista de tarefas hierárquicas (produto cartesiano) de um experimento
 */
export function getTasksForExperiment(experimentId: number) {
  const strat = db.getFirstSync<any>(
    'SELECT * FROM stratifications WHERE experiment_id = ?',
    experimentId
  );

  if (strat?.hierarchy_json) {
    try {
      const parsed: StratumLevel[] =
        typeof strat.hierarchy_json === 'string'
          ? JSON.parse(strat.hierarchy_json)
          : strat.hierarchy_json;
      const tasks = generateCartesianTasks(parsed);
      if (tasks.length > 0) return tasks;
    } catch {}
  }

  if (strat) {
    const strata: string[] = strat.levels_json
      ? JSON.parse(strat.levels_json)
      : ['Baixeiro', 'Médio', 'Superior'];
    const samplesCount = strat.samples_per_level || 3;
    const subName = strat.sublevel_name || 'Folha';
    const hasSurface = strat.include_leaf_surface === 1;

    const fallbackLevels: StratumLevel[] = [
      {
        id: 'lvl_1',
        name: strat.level_name || 'Estrato',
        type: 'custom',
        items: strata,
      },
      {
        id: 'lvl_2',
        name: subName,
        type: 'numeric',
        prefix: subName,
        numericCount: samplesCount,
        items: Array.from({ length: samplesCount }, (_, i) => `${subName} ${i + 1}`),
      },
    ];

    if (hasSurface) {
      fallbackLevels.push({
        id: 'lvl_3',
        name: 'Face Foliar',
        type: 'custom',
        items: ['Adaxial', 'Abaxial'],
      });
    }

    return generateCartesianTasks(fallbackLevels);
  }

  return [];
}

/**
 * Retorna estatísticas de progresso e avaliação de um experimento.
 */
export function getExperimentEvaluationStats(experimentId: number): ExperimentEvaluationStats | null {
  try {
    const exp = db.getFirstSync<{ id: number; name: string; evaluator: string }>(
      'SELECT id, name, evaluator FROM experiments WHERE id = ?',
      experimentId
    );
    if (!exp) return null;

    const plotStats = db.getFirstSync<{
      total: number;
      completed: number;
      partial: number;
      treatments: number;
    }>(
      `SELECT 
         COUNT(*) as total,
         SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
         SUM(CASE WHEN status = 'partial' THEN 1 ELSE 0 END) as partial,
         COUNT(DISTINCT treatment_number) as treatments
       FROM plots
       WHERE experiment_id = ?`,
      experimentId
    );

    const captureStats = db.getFirstSync<{ count: number }>(
      `SELECT COUNT(*) as count
       FROM captures c
       JOIN plots p ON c.plot_id = p.id
       WHERE p.experiment_id = ?`,
      experimentId
    );

    return {
      experimentId: exp.id,
      name: exp.name,
      evaluator: exp.evaluator || '',
      totalPlots: plotStats?.total || 0,
      completedPlots: plotStats?.completed || 0,
      partialPlots: plotStats?.partial || 0,
      totalCaptures: captureStats?.count || 0,
      treatmentCount: plotStats?.treatments || 0,
    };
  } catch (err) {
    console.error('Erro ao obter estatísticas do experimento:', err);
    return null;
  }
}

/**
 * Retorna a lista ordenada de todos os tratamentos de um experimento
 */
export function getExperimentTreatments(experimentId: number): TreatmentItem[] {
  const map = new Map<number, TreatmentItem>();

  const treatRows = db.getAllSync<{ treatment_number: number; description: string }>(
    'SELECT treatment_number, description FROM treatments WHERE experiment_id = ? ORDER BY treatment_number ASC',
    experimentId
  );

  for (const row of treatRows) {
    map.set(row.treatment_number, {
      treatment_number: row.treatment_number,
      description: row.description || `Tratamento ${row.treatment_number}`,
      plot_count: 0,
    });
  }

  const plotGroups = db.getAllSync<{
    treatment_number: number;
    treatment_name: string | null;
    plot_count: number;
  }>(
    `SELECT treatment_number, MAX(treatment_name) as treatment_name, COUNT(*) as plot_count
     FROM plots
     WHERE experiment_id = ?
     GROUP BY treatment_number
     ORDER BY treatment_number ASC`,
    experimentId
  );

  for (const pg of plotGroups) {
    const existing = map.get(pg.treatment_number);
    if (existing) {
      existing.plot_count = pg.plot_count;
      if (!existing.description && pg.treatment_name) {
        existing.description = pg.treatment_name;
      }
    } else {
      map.set(pg.treatment_number, {
        treatment_number: pg.treatment_number,
        description: pg.treatment_name || `Tratamento ${pg.treatment_number}`,
        plot_count: pg.plot_count,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.treatment_number - b.treatment_number);
}

/**
 * Atualiza o nome de um tratamento específico em `treatments` e em todas as parcelas (`plots`).
 */
export function updateSingleTreatmentName(
  experimentId: number,
  treatmentNumber: number,
  newName: string
): string {
  const finalName = newName.trim() || `Tratamento ${treatmentNumber}`;

  db.withTransactionSync(() => {
    const existing = db.getFirstSync<{ id: number }>(
      'SELECT id FROM treatments WHERE experiment_id = ? AND treatment_number = ?',
      experimentId,
      treatmentNumber
    );

    if (existing) {
      db.runSync(
        'UPDATE treatments SET description = ? WHERE experiment_id = ? AND treatment_number = ?',
        finalName,
        experimentId,
        treatmentNumber
      );
    } else {
      db.runSync(
        'INSERT INTO treatments (experiment_id, treatment_number, description) VALUES (?, ?, ?)',
        experimentId,
        treatmentNumber,
        finalName
      );
    }

    db.runSync(
      'UPDATE plots SET treatment_name = ? WHERE experiment_id = ? AND treatment_number = ?',
      finalName,
      experimentId,
      treatmentNumber
    );
  });

  syncExperimentPackageFiles(experimentId).catch((err) =>
    console.warn('Erro ao sincronizar pacote após editar tratamento:', err)
  );

  return finalName;
}

/**
 * Atualiza em lote os nomes de múltiplos tratamentos de um experimento.
 */
export function updateExperimentTreatments(
  experimentId: number,
  updates: Array<{ treatment_number: number; description: string }>
): void {
  db.withTransactionSync(() => {
    for (const item of updates) {
      const finalName = item.description.trim() || `Tratamento ${item.treatment_number}`;

      const existing = db.getFirstSync<{ id: number }>(
        'SELECT id FROM treatments WHERE experiment_id = ? AND treatment_number = ?',
        experimentId,
        item.treatment_number
      );

      if (existing) {
        db.runSync(
          'UPDATE treatments SET description = ? WHERE experiment_id = ? AND treatment_number = ?',
          finalName,
          experimentId,
          item.treatment_number
        );
      } else {
        db.runSync(
          'INSERT INTO treatments (experiment_id, treatment_number, description) VALUES (?, ?, ?)',
          experimentId,
          item.treatment_number,
          finalName
        );
      }

      db.runSync(
        'UPDATE plots SET treatment_name = ? WHERE experiment_id = ? AND treatment_number = ?',
        finalName,
        experimentId,
        item.treatment_number
      );
    }
  });

  syncExperimentPackageFiles(experimentId).catch((err) =>
    console.warn('Erro ao sincronizar pacote após atualizar tratamentos:', err)
  );
}

/**
 * Zera todas as avaliações do experimento atual mantendo croqui, tratamentos e estratificação.
 */
export async function resetExperimentEvaluations(experimentId: number): Promise<void> {
  const nowIso = new Date().toISOString();

  db.withTransactionSync(() => {
    db.runSync(
      'DELETE FROM captures WHERE plot_id IN (SELECT id FROM plots WHERE experiment_id = ?)',
      experimentId
    );
    db.runSync("UPDATE plots SET status = 'empty' WHERE experiment_id = ?", experimentId);
    db.runSync("UPDATE experiments SET status = 'ongoing', date = ? WHERE id = ?", nowIso, experimentId);
  });

  try {
    const paths = getExperimentPackagePaths(experimentId);
    const legacyImgDir = `${paths.packageDir}imagens/`;
    const imgDirInfo = await FileSystem.getInfoAsync(legacyImgDir);
    if (imgDirInfo.exists) {
      await FileSystem.deleteAsync(legacyImgDir, { idempotent: true });
    }
    await syncExperimentPackageFiles(experimentId);
  } catch (err) {
    console.warn('Aviso ao limpar/sincronizar pasta local após zerar avaliação:', err);
  }
}

/**
 * Clona a estrutura completa de um experimento em um novo registro zerado (preservando histórico).
 */
export async function cloneExperimentForNewEvaluation(
  sourceExperimentId: number,
  options: { newName: string; evaluator?: string }
): Promise<{ id: number; name: string }> {
  const sourceExp = db.getFirstSync<any>(
    'SELECT * FROM experiments WHERE id = ?',
    sourceExperimentId
  );

  if (!sourceExp) {
    throw new Error('Experimento de origem não encontrado.');
  }

  const finalName = options.newName.trim() || suggestNextEvaluationName(sourceExp.name);
  const finalEvaluator = options.evaluator?.trim() || sourceExp.evaluator || 'Avaliador';
  const nowIso = new Date().toISOString();

  const sourceTreatments = getExperimentTreatments(sourceExperimentId);
  const sourceStrat = db.getFirstSync<any>(
    'SELECT * FROM stratifications WHERE experiment_id = ?',
    sourceExperimentId
  );
  const sourcePlots = db.getAllSync<any>(
    'SELECT * FROM plots WHERE experiment_id = ? ORDER BY position ASC',
    sourceExperimentId
  );

  let newExpId = 0;

  db.withTransactionSync(() => {
    const res = db.runSync(
      `INSERT INTO experiments (
         name, evaluator, crop, target, design, grid_rows, grid_cols, shutter_mode, date, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ongoing', ?)`,
      finalName,
      finalEvaluator,
      sourceExp.crop || 'Soja',
      sourceExp.target || 'Alvo',
      sourceExp.design || 'DBC',
      sourceExp.grid_rows || 4,
      sourceExp.grid_cols || 5,
      'auto',
      nowIso,
      nowIso
    );
    newExpId = res.lastInsertRowId;

    const treatStmt = db.prepareSync(
      'INSERT INTO treatments (experiment_id, treatment_number, description) VALUES (?, ?, ?)'
    );
    for (const t of sourceTreatments) {
      treatStmt.executeSync([newExpId, t.treatment_number, t.description]);
    }
    treatStmt.finalizeSync();

    if (sourceStrat) {
      db.runSync(
        `INSERT INTO stratifications (
           experiment_id, level_name, levels_json, sublevel_name, samples_per_level, include_leaf_surface, hierarchy_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newExpId,
        sourceStrat.level_name,
        sourceStrat.levels_json,
        sourceStrat.sublevel_name,
        sourceStrat.samples_per_level,
        sourceStrat.include_leaf_surface ?? 0,
        sourceStrat.hierarchy_json || null
      );
    }

    const plotStmt = db.prepareSync(
      `INSERT INTO plots (
         experiment_id, block_number, treatment_number, treatment_name, grid_row, grid_col, position, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'empty')`
    );
    for (const p of sourcePlots) {
      plotStmt.executeSync([
        newExpId,
        p.block_number,
        p.treatment_number,
        p.treatment_name,
        p.grid_row,
        p.grid_col,
        p.position,
      ]);
    }
    plotStmt.finalizeSync();
  });

  try {
    await syncExperimentPackageFiles(newExpId);
  } catch (err) {
    console.warn('Aviso ao inicializar pacote do novo ensaio:', err);
  }

  return { id: newExpId, name: finalName };
}

/**
 * Lê um arquivo .zip ou .json/.txt local (via DocumentPicker ou Intent do WhatsApp)
 * e extrai o texto JSON. Detecta ZIP automaticamente pelos magic bytes (PK) mesmo em
 * URIs content:// sem extensão de arquivo.
 */
export async function readJsonTextFromPickedFile(uri: string, fileName: string): Promise<string> {
  let readableUri = uri;
  let tempPath: string | null = null;

  try {
    // URIs content:// do WhatsApp/Drive podem exigir cópia imediata para o cache local
    if (uri.startsWith('content://')) {
      tempPath = `${FileSystem.cacheDirectory}sevfield_import_${Date.now()}.tmp`;
      await FileSystem.copyAsync({ from: uri, to: tempPath });
      readableUri = tempPath;
    }

    const lower = (fileName || uri || '').toLowerCase();
    const base64 = await FileSystem.readAsStringAsync(readableUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    // Magic bytes de arquivo ZIP ('PK' = 0x50 0x4B -> Base64 começa com 'UEs')
    const isZip = lower.endsWith('.zip') || base64.startsWith('UEs');

    if (isZip) {
      const zip = await JSZip.loadAsync(base64, { base64: true });
      const croquiEntry =
        zip.file('croqui_ensaio.json') ||
        zip.file('avaliacoes_equipe.json') ||
        Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith('.json'));

      if (!croquiEntry) {
        throw new Error('Não foi encontrado nenhum arquivo .json do SevField dentro deste pacote ZIP.');
      }
      return await croquiEntry.async('string');
    }

    return await FileSystem.readAsStringAsync(readableUri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
  } finally {
    if (tempPath) {
      FileSystem.deleteAsync(tempPath, { idempotent: true }).catch(() => {});
    }
  }
}

/**
 * Garante que os croquis oficiais embutidos no APK (soja_exe_1 e Soja_ex2) estejam
 * disponíveis já na primeira abertura do aplicativo — e alinha blocos (4->1) e T8
 * (Branco e Laranja) sem apagar nenhuma avaliação já registrada.
 */
export function ensureBuiltInCroquisSeeded(): { seededCount: number; updatedCount: number } {
  let seededCount = 0;
  let updatedCount = 0;
  const t8Desc = 'Branco e Laranja - Extrato 07 + Conídios';

  for (const item of BUILTIN_CROQUIS) {
    try {
      const existing = db.getFirstSync<{ id: number; grid_rows: number }>(
        'SELECT id, grid_rows FROM experiments WHERE LOWER(TRIM(name)) = LOWER(?) ORDER BY id DESC LIMIT 1',
        item.name
      );

      if (!existing) {
        importBundleText(JSON.stringify(item.data), null);
        seededCount++;
      } else {
        const gRows = Number(existing.grid_rows || 4);
        const firstRowPlot = db.getFirstSync<{ block_number: number }>(
          'SELECT block_number FROM plots WHERE experiment_id = ? AND grid_row = 1 LIMIT 1',
          existing.id
        );
        const t8Row = db.getFirstSync<{ description: string }>(
          'SELECT description FROM treatments WHERE experiment_id = ? AND treatment_number = 8 LIMIT 1',
          existing.id
        );

        const needsBlockFix = firstRowPlot && Number(firstRowPlot.block_number) !== gRows;
        const needsT8Fix = !t8Row || t8Row.description !== t8Desc;

        if (needsBlockFix || needsT8Fix) {
          db.withTransactionSync(() => {
            if (needsBlockFix) {
              db.runSync(
                'UPDATE plots SET block_number = (? + 1) - grid_row WHERE experiment_id = ?',
                gRows,
                existing.id
              );
            }
            if (needsT8Fix) {
              db.runSync(
                'UPDATE treatments SET description = ? WHERE experiment_id = ? AND treatment_number = 8',
                t8Desc,
                existing.id
              );
              db.runSync(
                'UPDATE plots SET treatment_name = ? WHERE experiment_id = ? AND treatment_number = 8',
                t8Desc,
                existing.id
              );
            }
          });
          syncExperimentPackageFiles(existing.id).catch(() => {});
          updatedCount++;
        }
      }
    } catch (err) {
      console.warn('Falha ao garantir croqui embutido:', item.name, err);
    }
  }

  return { seededCount, updatedCount };
}

/**
 * Importa um pacote JSON (croqui completo ou EVALUATIONS_SYNC) de forma atômica e tolerante
 */
export function importBundleText(
  rawJsonText: string,
  currentExperimentId: number | null,
  customNameOverride?: string
): ImportResult {
  const bundle = parseSevFieldJson(rawJsonText);

  // 1. Pacote de sincronização de avaliações da equipe (EVALUATIONS_SYNC)
  if (bundle.type === 'EVALUATIONS_SYNC' || (Array.isArray(bundle.captures) && !bundle.plots)) {
    if (!currentExperimentId) {
      throw new Error('Selecione ou importe o croqui do ensaio antes de mesclar as avaliações do colega.');
    }

    const incomingCaptures = bundle.captures || [];
    if (incomingCaptures.length === 0) {
      throw new Error('O pacote de sincronização não contém avaliações registradas.');
    }

    const expRow = db.getFirstSync<{ name: string }>(
      'SELECT name FROM experiments WHERE id = ?',
      currentExperimentId
    );
    const plots = db.getAllSync<any>(
      'SELECT id, block_number, position FROM plots WHERE experiment_id = ?',
      currentExperimentId
    );
    const tasks = getTasksForExperiment(currentExperimentId);

    let insertedCount = 0;
    const affectedPlotIds = new Set<number>();

    db.withTransactionSync(() => {
      const insertStmt = db.prepareSync(`
        INSERT INTO captures (
          plot_id, file_path, timestamp, level_value, sublevel_value,
          leaf_surface, strata_path, severity_value, evaluation_type, is_defoliated, metadata
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const c of incomingCaptures) {
        const targetPlot = plots.find(
          (p) => Number(p.block_number) === Number(c.bloco) && Number(p.position) === Number(c.parcela)
        );
        if (!targetPlot) continue;

        const targetStrataPath = c.caminho_hierarquico || `${c.estrato || 'Geral'} › ${c.subamostra || 'Amostra'}`;
        const existing = db.getFirstSync<{ id: number }>(
          'SELECT id FROM captures WHERE plot_id = ? AND strata_path = ?',
          targetPlot.id,
          targetStrataPath
        );

        let parsedMeta: any = {};
        try {
          if (c.metadata) {
            parsedMeta = typeof c.metadata === 'string' ? JSON.parse(c.metadata) : c.metadata;
          }
        } catch {}

        const metaStr = JSON.stringify({
          ...parsedMeta,
          syncedFromEvaluator: c.avaliador || bundle.evaluator || 'Colega',
          isTeamSync: true,
          isDuplicate: !!existing,
        });

        const sevVal =
          c.severidade_pct !== undefined && c.severidade_pct !== null && c.severidade_pct !== ''
            ? Number(c.severidade_pct)
            : null;
        const evalType = c.tipo_avaliacao || 'visual';
        const isDefol = Number(c.desfolha) === 1 ? 1 : 0;
        const timeVal = c.timestamp || new Date().toISOString();

        if (existing) {
          db.runSync(
            `UPDATE captures 
             SET severity_value = ?, evaluation_type = ?, is_defoliated = ?, timestamp = ?, metadata = ?,
                 level_value = ?, sublevel_value = ?, leaf_surface = ?
             WHERE id = ?`,
            sevVal,
            evalType,
            isDefol,
            timeVal,
            metaStr,
            c.estrato || 'Geral',
            c.subamostra || 'Amostra',
            c.face_folha || null,
            existing.id
          );
        } else {
          insertStmt.executeSync([
            targetPlot.id,
            null,
            timeVal,
            c.estrato || 'Geral',
            c.subamostra || 'Amostra',
            c.face_folha || null,
            targetStrataPath,
            sevVal,
            evalType,
            isDefol,
            metaStr,
          ]);
        }

        insertedCount++;
        affectedPlotIds.add(targetPlot.id);
      }
      insertStmt.finalizeSync();

      // Atualiza status real (completed vs partial) conforme tarefas da estratificação
      for (const plotId of affectedPlotIds) {
        const plotCaps = db.getAllSync<{ strata_path: string }>(
          'SELECT strata_path FROM captures WHERE plot_id = ?',
          plotId
        );
        const capPaths = new Set(plotCaps.map((x) => x.strata_path));
        const allDone =
          tasks.length > 0
            ? tasks.every((t) => capPaths.has(t.strataPath))
            : plotCaps.length > 0;
        const newStatus = allDone ? 'completed' : plotCaps.length > 0 ? 'partial' : 'empty';
        db.runSync('UPDATE plots SET status = ? WHERE id = ?', newStatus, plotId);
      }
    });

    syncExperimentPackageFiles(currentExperimentId).catch(console.warn);

    return {
      kind: 'sync',
      experimentId: currentExperimentId,
      experimentName: expRow?.name || 'Ensaio',
      insertedCount,
      evaluator: bundle.evaluator || 'Colega',
    };
  }

  // 2. Pacote de Croqui Completo (croqui_ensaio.json)
  if (!bundle.experiment || !Array.isArray(bundle.plots) || bundle.plots.length === 0) {
    throw new Error('Formato de arquivo inválido. Esperado croqui_ensaio.json ou pacote ZIP do SevField.');
  }

  const exp = bundle.experiment;
  const nowIso = new Date().toISOString();
  const baseName = (customNameOverride && customNameOverride.trim()) || exp.name || 'Ensaio_Importado';
  const gridRows =
    Number(exp.grid_rows) ||
    Math.max(...bundle.plots.map((p: any) => Number(p.row ?? p.grid_row ?? 1)), 1);
  const gridCols =
    Number(exp.grid_cols) ||
    Math.max(...bundle.plots.map((p: any) => Number(p.col ?? p.grid_col ?? 1)), 1);

  let newExpId = 0;

  db.withTransactionSync(() => {
    const res = db.runSync(
      `INSERT INTO experiments (
         name, evaluator, crop, target, design, grid_rows, grid_cols, shutter_mode, date, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ongoing', ?)`,
      baseName,
      exp.evaluator || 'Equipe',
      exp.crop || 'Soja',
      exp.target || 'Alvo',
      exp.design || 'DBC',
      gridRows,
      gridCols,
      'auto',
      nowIso,
      nowIso
    );
    newExpId = res.lastInsertRowId;

    // Tratamentos (aceita bundle.treatments ou deduz a partir das parcelas)
    const treatMap = new Map<number, string>();
    if (Array.isArray(bundle.treatments)) {
      for (const t of bundle.treatments) {
        const tNum = Number(t.treatment_number ?? t.number);
        if (!isNaN(tNum)) {
          treatMap.set(tNum, t.description || `Tratamento ${tNum}`);
        }
      }
    }
    for (const p of bundle.plots) {
      const tNum = Number(p.treatment ?? p.treatment_number ?? 1);
      if (!treatMap.has(tNum)) {
        treatMap.set(tNum, p.treatmentName || p.treatment_name || `Tratamento ${tNum}`);
      }
    }

    const treatStmt = db.prepareSync(
      'INSERT INTO treatments (experiment_id, treatment_number, description) VALUES (?, ?, ?)'
    );
    for (const [tNum, desc] of Array.from(treatMap.entries()).sort((a, b) => a[0] - b[0])) {
      treatStmt.executeSync([newExpId, tNum, desc]);
    }
    treatStmt.finalizeSync();

    // Estratificação
    if (bundle.stratification) {
      const s = bundle.stratification;
      const levelsJsonStr =
        typeof s.levels_json === 'string'
          ? s.levels_json
          : JSON.stringify(s.levels_json || ['Planta 1', 'Planta 2']);
      const hierarchyJsonStr = s.hierarchy_json
        ? typeof s.hierarchy_json === 'string'
          ? s.hierarchy_json
          : JSON.stringify(s.hierarchy_json)
        : null;

      db.runSync(
        `INSERT INTO stratifications (
           experiment_id, level_name, levels_json, sublevel_name, samples_per_level, include_leaf_surface, hierarchy_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newExpId,
        s.level_name || 'Planta',
        levelsJsonStr,
        s.sublevel_name || 'Subamostra',
        Number(s.samples_per_level) || 1,
        Number(s.include_leaf_surface) ? 1 : 0,
        hierarchyJsonStr
      );
    }

    // Parcelas (aceita formato curto de exportação e formato bruto SQLite)
    const plotStmt = db.prepareSync(
      `INSERT INTO plots (
         experiment_id, block_number, treatment_number, treatment_name, grid_row, grid_col, position, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'empty')`
    );
    bundle.plots.forEach((p: any, idx: number) => {
      const tNum = Number(p.treatment ?? p.treatment_number ?? 1);
      const tName = p.treatmentName || p.treatment_name || treatMap.get(tNum) || `Tratamento ${tNum}`;
      plotStmt.executeSync([
        newExpId,
        Number(p.block ?? p.block_number ?? 1),
        tNum,
        tName,
        Number(p.row ?? p.grid_row ?? 1),
        Number(p.col ?? p.grid_col ?? idx + 1),
        Number(p.pos ?? p.position ?? idx + 1),
      ]);
    });
    plotStmt.finalizeSync();
  });

  syncExperimentPackageFiles(newExpId).catch(console.warn);

  return {
    kind: 'croqui',
    experimentId: newExpId,
    experimentName: baseName,
    plotsCount: bundle.plots.length,
  };
}
