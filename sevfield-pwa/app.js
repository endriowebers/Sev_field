(() => {
  'use strict';

  const STORAGE_KEY = 'sevfield_pwa_db_v1';
  const QUICK_PRESETS = [0, 1, 2, 5, 10, 20, 50];
  const BUILTIN_CROQUIS = [
    {
      key: 'soja_exe_1_v126',
      name: 'soja_exe_1',
      label: 'Exp. 1 — soja_exe_1',
      url: './croquis/Croqui_soja_exe_1.json',
    },
    {
      key: 'Soja_ex2_v126',
      name: 'Soja_ex2',
      label: 'Exp. 2 — Soja_ex2',
      url: './croquis/Croqui_Soja_ex2.json',
    },
  ];

  // Registra Service Worker para funcionamento 100% offline no iOS/Android/Web
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker não registrado (normal em file://):', err);
      });
    });
  }

  // ==================== UTILITÁRIOS ====================
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeName(name, fallback = 'Item') {
    if (!name || !String(name).trim()) return fallback;
    return String(name)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_');
  }

  function suggestNextEvaluationName(currentName) {
    const trimmed = String(currentName || 'Ensaio').trim();
    const avRegex = /(\b(?:av\.?|avalia[cç][aã]o)\s*)(\d+)\s*$/i;
    const match = trimmed.match(avRegex);
    if (match) {
      const nextNum = parseInt(match[2], 10) + 1;
      return trimmed.replace(avRegex, `$1${nextNum}`);
    }
    return `${trimmed} - Av. 2`;
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  let toastTimer = null;
  function showToast(msg) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    root.innerHTML = `<div class="toast">${escapeHtml(msg)}</div>`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      root.innerHTML = '';
    }, 3000);
  }

  // ==================== BANCO LOCAL (localStorage) ====================
  function loadDB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.experiments)) return parsed;
      }
    } catch (e) {
      console.error('Erro ao ler armazenamento local:', e);
    }
    return {
      nextExpId: 1,
      nextPlotId: 1,
      nextCapId: 1,
      activeExpId: null,
      experiments: [],
    };
  }

  let DB = loadDB();

  function saveDB() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DB));
    } catch (e) {
      console.error('Erro ao salvar armazenamento local:', e);
      alert('Aviso: Falha ao salvar no armazenamento local do dispositivo.');
    }
  }

  function getActiveExperiment() {
    if (!DB.experiments.length) return null;
    let exp = DB.experiments.find((e) => e.id === DB.activeExpId);
    if (!exp) {
      exp = DB.experiments[0];
      DB.activeExpId = exp.id;
      saveDB();
    }
    return exp;
  }

  // ==================== ESTRATIFICAÇÃO (PRODUTO CARTESIANO) ====================
  function generateCartesianTasks(levels) {
    if (!Array.isArray(levels) || levels.length === 0) return [];
    const results = [];
    let counter = 0;

    function recurse(levelIdx, currentPath, currentMap) {
      const level = levels[levelIdx];
      let items = Array.isArray(level.items) ? level.items : [];
      if (level.type === 'numeric' && items.length === 0) {
        const count = level.numericCount || 1;
        const prefix = level.prefix || level.name;
        items = Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
      }
      if (items.length === 0) items = ['Padrão'];

      for (const item of items) {
        const nextPath = [...currentPath, item];
        const nextMap = { ...currentMap, [level.name]: item };
        if (levelIdx === levels.length - 1) {
          counter++;
          const strataPath = nextPath.join(' › ');
          const levelValue = nextPath[0] || 'Geral';
          const sublevelValue =
            nextPath.length > 1
              ? nextPath[1]
              : `${levels[0]?.name ? 'Amostra' : 'Subamostra'} ${counter}`;
          const surfaceLevel = levels.find(
            (l) => /(face|superf[ií]cie)/i.test(l.name) || item === 'Adaxial' || item === 'Abaxial'
          );
          const surfaceValue = surfaceLevel ? nextMap[surfaceLevel.name] : null;
          results.push({
            index: counter - 1,
            path: nextPath,
            pathMap: nextMap,
            strataPath,
            levelValue,
            sublevelValue,
            surfaceValue,
          });
        } else {
          recurse(levelIdx + 1, nextPath, nextMap);
        }
      }
    }

    recurse(0, [], {});
    return results;
  }

  function getTasksForExperiment(exp) {
    const strat = exp.stratification;
    if (!strat) {
      return [
        {
          index: 0,
          path: ['Amostra 1'],
          pathMap: { Amostra: 'Amostra 1' },
          strataPath: 'Amostra 1',
          levelValue: 'Geral',
          sublevelValue: 'Amostra 1',
          surfaceValue: null,
        },
      ];
    }

    if (strat.hierarchy_json) {
      try {
        const parsed =
          typeof strat.hierarchy_json === 'string'
            ? JSON.parse(strat.hierarchy_json)
            : strat.hierarchy_json;
        const tasks = generateCartesianTasks(parsed);
        if (tasks.length > 0) return tasks;
      } catch { }
    }

    let strata = ['Baixeiro', 'Médio', 'Superior'];
    try {
      if (strat.levels_json) {
        strata =
          typeof strat.levels_json === 'string'
            ? JSON.parse(strat.levels_json)
            : strat.levels_json;
      }
    } catch { }
    const samplesCount = strat.samples_per_level || 3;
    const subName = strat.sublevel_name || 'Folha';
    const fallbackLevels = [
      { id: 'lvl_1', name: strat.level_name || 'Estrato', type: 'custom', items: strata },
      {
        id: 'lvl_2',
        name: subName,
        type: 'numeric',
        prefix: subName,
        numericCount: samplesCount,
        items: Array.from({ length: samplesCount }, (_, i) => `${subName} ${i + 1}`),
      },
    ];
    if (strat.include_leaf_surface === 1) {
      fallbackLevels.push({
        id: 'lvl_3',
        name: 'Face Foliar',
        type: 'custom',
        items: ['Adaxial', 'Abaxial'],
      });
    }
    return generateCartesianTasks(fallbackLevels);
  }

  // ==================== OPERAÇÕES DE NEGÓCIO ====================
  function getExperimentTreatments(exp) {
    const map = new Map();
    (exp.treatments || []).forEach((t) => {
      map.set(Number(t.treatment_number), {
        treatment_number: Number(t.treatment_number),
        description: t.description || `Tratamento ${t.treatment_number}`,
        plot_count: 0,
      });
    });
    (exp.plots || []).forEach((p) => {
      const num = Number(p.treatment_number);
      if (map.has(num)) {
        const entry = map.get(num);
        entry.plot_count += 1;
        if (!entry.description && p.treatment_name) entry.description = p.treatment_name;
      } else {
        map.set(num, {
          treatment_number: num,
          description: p.treatment_name || `Tratamento ${num}`,
          plot_count: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.treatment_number - b.treatment_number);
  }

  function updateTreatmentNames(exp, updates) {
    const treatMap = new Map();
    (exp.treatments || []).forEach((t) =>
      treatMap.set(Number(t.treatment_number), {
        treatment_number: Number(t.treatment_number),
        description: t.description,
      })
    );

    updates.forEach((u) => {
      const num = Number(u.treatment_number);
      const finalName = String(u.description || '').trim() || `Tratamento ${num}`;
      treatMap.set(num, { treatment_number: num, description: finalName });
      (exp.plots || []).forEach((p) => {
        if (Number(p.treatment_number) === num) {
          p.treatment_name = finalName;
        }
      });
    });

    exp.treatments = Array.from(treatMap.values()).sort(
      (a, b) => a.treatment_number - b.treatment_number
    );
    saveDB();
  }

  function cloneExperimentZeroed(sourceExp, newName, evaluator) {
    const nowIso = new Date().toISOString();
    const newId = DB.nextExpId++;
    const treatments = getExperimentTreatments(sourceExp).map((t) => ({
      treatment_number: t.treatment_number,
      description: t.description,
    }));
    const plots = (sourceExp.plots || []).map((p) => ({
      id: DB.nextPlotId++,
      block_number: p.block_number,
      treatment_number: p.treatment_number,
      treatment_name: p.treatment_name,
      grid_row: p.grid_row,
      grid_col: p.grid_col,
      position: p.position,
      status: 'empty',
    }));

    const cloned = {
      id: newId,
      name: String(newName || '').trim() || suggestNextEvaluationName(sourceExp.name),
      evaluator: String(evaluator || '').trim() || sourceExp.evaluator || 'Avaliador',
      crop: sourceExp.crop || 'Soja',
      target: sourceExp.target || 'Alvo',
      design: sourceExp.design || 'DBC',
      grid_rows: sourceExp.grid_rows || 4,
      grid_cols: sourceExp.grid_cols || 5,
      shutter_mode: sourceExp.shutter_mode || 'auto',
      date: nowIso,
      status: 'ongoing',
      created_at: nowIso,
      treatments,
      stratification: sourceExp.stratification
        ? JSON.parse(JSON.stringify(sourceExp.stratification))
        : null,
      plots,
      captures: [],
    };

    DB.experiments.unshift(cloned);
    DB.activeExpId = cloned.id;
    saveDB();
    return cloned;
  }

  function resetExperimentEvaluations(exp) {
    exp.captures = [];
    (exp.plots || []).forEach((p) => {
      p.status = 'empty';
    });
    exp.status = 'ongoing';
    exp.date = new Date().toISOString();
    saveDB();
  }

  function importBundleObject(bundle, customNameOverride = null) {
    // 1. Pacote de sincronização de avaliações (EVALUATIONS_SYNC)
    if (
      bundle.type === 'EVALUATIONS_SYNC' ||
      (Array.isArray(bundle.captures) && !bundle.plots)
    ) {
      const exp = getActiveExperiment();
      if (!exp) {
        throw new Error('Selecione ou importe o croqui do ensaio antes de mesclar avaliações.');
      }
      const incoming = bundle.captures || [];
      if (!incoming.length) {
        throw new Error('O pacote de sincronização não contém avaliações.');
      }
      const tasks = getTasksForExperiment(exp);
      let count = 0;
      const affected = new Set();

      incoming.forEach((c) => {
        const plot = exp.plots.find(
          (p) => Number(p.block_number) === Number(c.bloco) && Number(p.position) === Number(c.parcela)
        );
        if (!plot) return;
        const strataPath = c.caminho_hierarquico || `${c.estrato} › ${c.subamostra}`;
        const existing = exp.captures.find(
          (cap) => cap.plot_id === plot.id && cap.strata_path === strataPath
        );
        const sevVal =
          c.severidade_pct !== undefined && c.severidade_pct !== null && c.severidade_pct !== ''
            ? Number(c.severidade_pct)
            : null;
        const isDefol = Number(c.desfolha) === 1 ? 1 : 0;
        const timeVal = c.timestamp || new Date().toISOString();

        if (existing) {
          existing.severity_value = sevVal;
          existing.is_defoliated = isDefol;
          existing.timestamp = timeVal;
          existing.evaluation_type = c.tipo_avaliacao || 'visual';
          existing.level_value = c.estrato || 'Geral';
          existing.sublevel_value = c.subamostra || 'Amostra';
          existing.leaf_surface = c.face_folha || null;
          existing.metadata = JSON.stringify({ syncedFromEvaluator: c.avaliador, isTeamSync: true });
        } else {
          exp.captures.push({
            id: DB.nextCapId++,
            plot_id: plot.id,
            timestamp: timeVal,
            level_value: c.estrato || 'Geral',
            sublevel_value: c.subamostra || 'Amostra',
            leaf_surface: c.face_folha || null,
            strata_path: strataPath,
            strata_json: '{}',
            severity_value: sevVal,
            evaluation_type: c.tipo_avaliacao || 'visual',
            is_defoliated: isDefol,
            metadata: JSON.stringify({ syncedFromEvaluator: c.avaliador, isTeamSync: true }),
          });
        }
        count++;
        affected.add(plot.id);
      });

      affected.forEach((plotId) => {
        const plot = exp.plots.find((p) => p.id === plotId);
        if (!plot) return;
        const plotCaps = exp.captures.filter((c) => c.plot_id === plotId);
        const allDone = tasks.every((t) => plotCaps.some((c) => c.strata_path === t.strataPath));
        plot.status = allDone ? 'completed' : plotCaps.length > 0 ? 'partial' : 'empty';
      });

      saveDB();
      return { type: 'sync', count, evaluator: bundle.evaluator || 'Colega' };
    }

    // 2. Pacote de Croqui Completo (croqui_ensaio.json)
    if (!bundle.experiment || !Array.isArray(bundle.plots)) {
      throw new Error('Arquivo JSON inválido. Esperado croqui_ensaio.json ou pacote ZIP do SevField.');
    }

    const src = bundle.experiment;
    const nowIso = new Date().toISOString();
    const newId = DB.nextExpId++;

    const treatments = Array.isArray(bundle.treatments)
      ? bundle.treatments.map((t) => ({
        treatment_number: Number(t.treatment_number),
        description: t.description || `Tratamento ${t.treatment_number}`,
      }))
      : [];

    const plots = bundle.plots.map((p, idx) => ({
      id: DB.nextPlotId++,
      block_number: Number(p.block ?? p.block_number ?? 1),
      treatment_number: Number(p.treatment ?? p.treatment_number ?? 1),
      treatment_name:
        p.treatmentName || p.treatment_name || `Tratamento ${p.treatment ?? p.treatment_number ?? 1}`,
      grid_row: Number(p.row ?? p.grid_row ?? 1),
      grid_col: Number(p.col ?? p.grid_col ?? idx + 1),
      position: Number(p.pos ?? p.position ?? idx + 1),
      status: 'empty',
    }));

    const expName = customNameOverride || src.name || `Ensaio_${newId}`;
    const newExp = {
      id: newId,
      name: expName,
      evaluator: src.evaluator || 'Avaliador',
      crop: src.crop || 'Soja',
      target: src.target || 'Alvo',
      design: src.design || 'DBC',
      grid_rows: Number(src.grid_rows) || Math.max(...plots.map((p) => p.grid_row), 1),
      grid_cols: Number(src.grid_cols) || Math.max(...plots.map((p) => p.grid_col), 1),
      shutter_mode: src.shutter_mode || 'auto',
      date: nowIso,
      status: 'ongoing',
      created_at: nowIso,
      treatments,
      stratification: bundle.stratification || null,
      plots,
      captures: [],
    };

    DB.experiments.unshift(newExp);
    DB.activeExpId = newExp.id;
    saveDB();
    return { type: 'croqui', experiment: newExp };
  }

  // ==================== EXPORTAÇÃO (COMPATÍVEL 100% COM ANDROID) ====================
  function buildCroquiBundle(exp) {
    return {
      app: 'SevField',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      experiment: {
        id: exp.id,
        name: exp.name,
        evaluator: exp.evaluator,
        crop: exp.crop,
        target: exp.target,
        design: exp.design,
        grid_rows: exp.grid_rows,
        grid_cols: exp.grid_cols,
        shutter_mode: exp.shutter_mode || 'auto',
        date: exp.date,
        status: exp.status || 'ongoing',
        created_at: exp.created_at || exp.date,
      },
      treatments: getExperimentTreatments(exp).map((t, idx) => ({
        id: idx + 1,
        experiment_id: exp.id,
        treatment_number: t.treatment_number,
        description: t.description,
      })),
      stratification: exp.stratification || null,
      plots: (exp.plots || [])
        .slice()
        .sort((a, b) => a.position - b.position)
        .map((p) => ({
          block: p.block_number,
          treatment: p.treatment_number,
          treatmentName: p.treatment_name,
          row: p.grid_row,
          col: p.grid_col,
          pos: p.position,
        })),
    };
  }

  function buildStructuredRows(exp) {
    const plotById = new Map((exp.plots || []).map((p) => [p.id, p]));
    return (exp.captures || [])
      .map((c) => {
        const p = plotById.get(c.plot_id);
        if (!p) return null;
        return {
          id_captura: c.id,
          timestamp: c.timestamp,
          experimento: exp.name,
          avaliador: exp.evaluator,
          cultura: exp.crop || '',
          alvo: exp.target || '',
          bloco: p.block_number,
          tratamento_num: p.treatment_number,
          tratamento_desc: p.treatment_name || '',
          parcela: p.position,
          linha_croqui: p.grid_row,
          coluna_croqui: p.grid_col,
          estrato: c.level_value || 'Geral',
          subamostra: c.sublevel_value || 'Amostra',
          face_folha: c.leaf_surface || null,
          caminho_hierarquico: c.strata_path || `${c.level_value} › ${c.sublevel_value}`,
          severidade_pct: c.severity_value,
          tipo_avaliacao: c.evaluation_type || 'visual',
          desfolha: c.is_defoliated === 1 ? 1 : 0,
          metadata: c.metadata || '',
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.linha_croqui - b.linha_croqui || a.coluna_croqui - b.coluna_croqui || a.id_captura - b.id_captura);
  }

  function buildMetadataCsv(exp) {
    const rows = buildStructuredRows(exp);
    const headers = [
      'ID_Captura', 'Nome_Arquivo', 'Data_Hora', 'Experimento', 'Avaliador',
      'Cultura', 'Alvo', 'Bloco', 'Tratamento_Num', 'Tratamento_Desc',
      'Parcela', 'Linha_Croqui', 'Coluna_Croqui', 'Estrato', 'Subamostra',
      'Face_Folha', 'Caminho_Hierarquico', 'Severidade_Visual_Pct',
      'Tipo_Avaliacao', 'Desfolha_Ausente', 'Status_Duplicacao',
      'Angulo_Inclinacao_Deg', 'Nivel_Gravidade_OK', 'Modo_Obturador',
      'Tolerancia_Nivel', 'Aruco_Detectado', 'Aruco_Qtd', 'Aruco_IDs',
      'Nivel_Optico_OK', 'Angulo_Optico_Deg', 'Score_Optico_Pct',
      'Delay_Auto_Disparo_ms', 'Metadados_Raw_JSON',
    ];

    const occurrences = {};
    const lines = [headers.join(';')];

    rows.forEach((r) => {
      const key = `P${r.parcela}_${r.caminho_hierarquico}`;
      let statusDup = 'ORIGINAL';
      if (r.desfolha === 1) {
        statusDup = 'DESFOLHA_REGISTRADA';
      } else {
        occurrences[key] = (occurrences[key] || 0) + 1;
        if (occurrences[key] > 1) {
          statusDup = `REAVALIACAO_DUPLICADA_DUP${occurrences[key]} (Manter ambas)`;
        }
      }
      const filename =
        r.desfolha === 1 ? 'DESFOLHA_SEM_IMAGEM' : 'AVALIACAO_VISUAL_SEM_FOTO';

      const line = [
        r.id_captura,
        filename,
        r.timestamp,
        r.experimento,
        r.avaliador,
        r.cultura,
        r.alvo,
        r.bloco,
        r.tratamento_num,
        `"${String(r.tratamento_desc).replace(/"/g, '""')}"`,
        r.parcela,
        r.linha_croqui,
        r.coluna_croqui,
        r.estrato,
        r.subamostra,
        r.face_folha || 'N/A',
        `"${String(r.caminho_hierarquico).replace(/"/g, '""')}"`,
        r.severidade_pct !== null && r.severidade_pct !== undefined ? r.severidade_pct : '',
        r.tipo_avaliacao,
        r.desfolha === 1 ? 'SIM' : 'NAO',
        statusDup,
        '', '', '', '', '', '', '', '', '', '', '',
        `"${String(r.metadata || '').replace(/"/g, '""')}"`,
      ];
      lines.push(line.join(';'));
    });

    return lines.join('\n');
  }

  async function shareOrDownloadBlob(blob, filename, mimeType) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function exportDataZip(exp) {
    const rows = buildStructuredRows(exp);
    if (!rows.length) {
      alert('Nenhuma avaliação registrada ainda neste ensaio.');
      return;
    }
    if (typeof window.JSZip === 'undefined') {
      alert('Biblioteca JSZip indisponível.');
      return;
    }

    const zip = new window.JSZip();
    const csv = buildMetadataCsv(exp);
    const croquiJson = JSON.stringify(buildCroquiBundle(exp), null, 2);
    const defolCount = rows.filter((r) => r.desfolha === 1).length;
    const readme = [
      '================================================================================',
      'SEVFIELD iOS/WEB PWA — PACOTE DE DADOS DE SEVERIDADE',
      '================================================================================',
      `Ensaio: ${exp.name}`,
      `Avaliador: ${exp.evaluator}`,
      `Data do Pacote: ${new Date().toLocaleString('pt-BR')}`,
      `Total de Registros: ${rows.length}`,
      `Registros de Desfolha: ${defolCount}`,
      'Formato 100% compatível com o SevField Android e SevField Desktop Processor.',
      '================================================================================',
    ].join('\n');

    zip.file('metadata.csv', csv);
    zip.file('croqui_ensaio.json', croquiJson);
    zip.file('LEIA_ME_SINCRONIZACAO_DRIVE.txt', readme);

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const fname = `${sanitizeName(exp.name, 'Ensaio')}_Dados_Severidade.zip`;
    await shareOrDownloadBlob(blob, fname, 'application/zip');
    showToast(`Pacote ${fname} gerado!`);
  }

  async function exportCsvOnly(exp) {
    const rows = buildStructuredRows(exp);
    if (!rows.length) {
      alert('Nenhuma avaliação registrada ainda neste ensaio.');
      return;
    }
    const csv = buildMetadataCsv(exp);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const fname = `metadata_${sanitizeName(exp.name, 'Ensaio')}.csv`;
    await shareOrDownloadBlob(blob, fname, 'text/csv');
    showToast('CSV exportado!');
  }

  function parseSevFieldJson(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      throw new Error('O conteúdo JSON está vazio.');
    }

    let cleaned = rawText
      .replace(/^\uFEFF/, '')
      .replace(/\u00A0/g, ' ')
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2018\u2019]/g, "'")
      .trim();

    // Remove cercas de código markdown caso o texto tenha sido copiado de chats/docs
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

    try {
      return JSON.parse(cleaned);
    } catch {
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        const candidate = cleaned.slice(firstBrace, lastBrace + 1);
        try {
          return JSON.parse(candidate);
        } catch {
          // Segue para diagnóstico detalhado abaixo
        }
      }

      if (firstBrace !== -1 && (lastBrace === -1 || lastBrace < cleaned.length - 1)) {
        throw new Error(
          'O texto JSON parece incompleto ou cortado (o WhatsApp costuma truncar mensagens muito longas). Peça ao colega para enviar o arquivo .json em anexo ou o pacote .zip e importe selecionando o arquivo.'
        );
      }

      throw new Error(
        'Não foi possível ler o JSON. Verifique se o arquivo é um croqui_ensaio.json / Avaliacoes_*.json válido do SevField ou importe o arquivo .zip diretamente.'
      );
    }
  }

  async function shareJsonAsZipFile(zipFileName, innerJsonName, data) {
    const jsonStr = JSON.stringify(data, null, 2);
    if (typeof window.JSZip !== 'undefined') {
      const zip = new window.JSZip();
      zip.file(innerJsonName, jsonStr);
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const safeZip = zipFileName.endsWith('.zip') ? zipFileName : `${zipFileName}.zip`;
      await shareOrDownloadBlob(blob, safeZip, 'application/zip');
      showToast(`Arquivo ${safeZip} pronto para WhatsApp!`);
      return;
    }
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    await shareOrDownloadBlob(blob, innerJsonName, 'application/json');
    showToast(`Arquivo ${innerJsonName} pronto para envio!`);
  }

  // ==================== ESTADO DA INTERFACE ====================
  const state = {
    screen: 'home', // 'home' | 'grid' | 'eval' | 'export' | 'new'
    activePlotId: null,
    currentTaskIndex: 0,
    severityDraft: '',
    // Novo experimento rascunho
    newExpDraft: null,
  };

  function openScreen(screen, opts = {}) {
    state.screen = screen;
    if (opts.plotId !== undefined) {
      state.activePlotId = opts.plotId;
      initPlotEvaluationState();
    }
    render();
    window.scrollTo(0, 0);
  }

  function initPlotEvaluationState() {
    const exp = getActiveExperiment();
    if (!exp) return;
    const tasks = getTasksForExperiment(exp);
    const plotCaps = (exp.captures || []).filter((c) => c.plot_id === state.activePlotId);
    const capByPath = new Map(plotCaps.map((c) => [c.strata_path, c]));

    let nextIdx = 0;
    for (let i = 0; i < tasks.length; i++) {
      if (!capByPath.has(tasks[i].strataPath)) {
        nextIdx = i;
        break;
      }
      if (i === tasks.length - 1) nextIdx = tasks.length - 1;
    }

    state.currentTaskIndex = nextIdx;
    const curTask = tasks[nextIdx];
    const rec = curTask ? capByPath.get(curTask.strataPath) : null;
    state.severityDraft =
      rec && rec.is_defoliated === 0 && rec.severity_value !== null
        ? String(rec.severity_value)
        : '';
  }

  // ==================== ÍCONES SVG INLINE ====================
  const ICONS = {
    home: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>`,
    grid: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
    edit: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    refresh: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>`,
    upload: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    download: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    share: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>`,
    plus: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
    leaf: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>`,
    phone: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`,
    close: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  };

  // ==================== MODAIS ====================
  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  function openEditTreatmentsModal(exp) {
    if (!exp) return;
    const treatments = getExperimentTreatments(exp);
    const drafts = {};
    treatments.forEach((t) => {
      drafts[t.treatment_number] = t.description;
    });

    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-overlay" id="modal-bg">
        <div class="modal-card">
          <div class="modal-header">
            <div>
              <h3 class="modal-title">Editar Nomes dos Tratamentos</h3>
              <div style="font-size:12px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(exp.name)} • ${treatments.length} tratamentos</div>
            </div>
            <button class="icon-btn" id="m-close">${ICONS.close}</button>
          </div>
          <p class="card-sub" style="font-size:12px;">Alterar um tratamento atualiza automaticamente todas as parcelas (blocos) correspondentes e as exportações.</p>
          ${treatments.length > 6
        ? `<input class="text-input" id="m-search" placeholder="Filtrar (ex: T13 ou Controle)..." />`
        : ''
      }
          <div id="m-treat-list" style="max-height:46dvh;overflow-y:auto;padding-right:2px;">
            ${treatments
        .map(
          (t) => `
              <div class="treat-edit-row" data-tnum="${t.treatment_number}">
                <div class="treat-badge">T${t.treatment_number}<div style="font-size:9px;font-weight:800;color:#ffffff;">${t.plot_count}p</div></div>
                <input class="text-input treat-draft-input" data-tnum="${t.treatment_number}" value="${escapeHtml(drafts[t.treatment_number] || '')}" placeholder="Tratamento ${t.treatment_number}" />
              </div>`
        )
        .join('')}
          </div>
          <div class="btn-row" style="margin-top:14px;border-top:1px solid #e2e8f0;padding-top:12px;">
            <button class="btn btn-outline btn-grow" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary btn-grow" id="m-save">Salvar Nomes</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('modal-bg').onclick = (ev) => {
      if (ev.target.id === 'modal-bg') closeModal();
    };

    const searchEl = document.getElementById('m-search');
    if (searchEl) {
      searchEl.oninput = (ev) => {
        const q = ev.target.value.trim().toLowerCase();
        document.querySelectorAll('#m-treat-list .treat-edit-row').forEach((row) => {
          const tnum = Number(row.dataset.tnum);
          const match =
            !q ||
            `t${tnum}`.includes(q) ||
            String(tnum).includes(q) ||
            (drafts[tnum] || '').toLowerCase().includes(q);
          row.style.display = match ? '' : 'none';
        });
      };
    }

    document.querySelectorAll('.treat-draft-input').forEach((inp) => {
      inp.oninput = (ev) => {
        drafts[Number(ev.target.dataset.tnum)] = ev.target.value;
      };
    });

    document.getElementById('m-save').onclick = () => {
      const updates = treatments.map((t) => ({
        treatment_number: t.treatment_number,
        description: drafts[t.treatment_number],
      }));
      updateTreatmentNames(exp, updates);
      closeModal();
      render();
      showToast('Nomes dos tratamentos atualizados em todo o croqui!');
    };
  }

  function openResetEvaluationModal(exp) {
    if (!exp) return;
    let mode = 'clone';
    let newName = suggestNextEvaluationName(exp.name);
    let evaluator = exp.evaluator || '';

    const totalPlots = (exp.plots || []).length;
    const completedPlots = (exp.plots || []).filter((p) => p.status === 'completed').length;
    const totalCaptures = (exp.captures || []).length;
    const treatmentCount = getExperimentTreatments(exp).length;

    function renderModal() {
      const root = document.getElementById('modal-root');
      root.innerHTML = `
        <div class="modal-overlay" id="modal-bg">
          <div class="modal-card">
            <div class="modal-header">
              <div>
                <h3 class="modal-title">Nova Avaliação / Zerar</h3>
                <div style="font-size:12px;font-weight:700;color:#0f172a;margin-top:2px;">Base: ${escapeHtml(exp.name)}</div>
              </div>
              <button class="icon-btn" id="m-close">${ICONS.close}</button>
            </div>

            <div class="stats-strip">
              <div><div class="stat-val">${totalPlots}</div><div class="stat-lbl">Parcelas</div></div>
              <div><div class="stat-val">${treatmentCount}</div><div class="stat-lbl">Tratamentos</div></div>
              <div><div class="stat-val" style="color:#059669;">${completedPlots}/${totalPlots}</div><div class="stat-lbl">Concluídas</div></div>
            </div>

            <div class="segmented">
              <button class="seg-btn ${mode === 'clone' ? 'active-green' : ''}" id="tab-clone">Nova Avaliação</button>
              <button class="seg-btn ${mode === 'reset' ? 'active-red' : ''}" id="tab-reset">Zerar Atual</button>
            </div>

            ${mode === 'clone'
          ? `
              <div class="info-banner">
                <strong>Recomendado:</strong> Clona exatamente o mesmo croqui (blocos, parcelas, tratamentos e estratificação) já zerado (0%) para uma nova rodada, mantendo a avaliação anterior preservada no app.
              </div>
              <label class="field-label">Nome da Nova Avaliação</label>
              <input class="text-input" id="inp-new-name" value="${escapeHtml(newName)}" placeholder="Ex: Soja_ex2 - Av. 2" />
              <label class="field-label">Avaliador</label>
              <input class="text-input" id="inp-new-eval" value="${escapeHtml(evaluator)}" placeholder="Nome do avaliador" />
              <button class="btn btn-success btn-full" id="btn-do-clone">Criar Nova Avaliação Zerada</button>
            `
          : `
              <div class="warn-banner">
                <strong>Atenção:</strong> Apaga permanentemente os <strong>${totalCaptures} registros</strong> já coletados em "${escapeHtml(exp.name)}" e retorna todas as <strong>${totalPlots} parcelas</strong> para Pendente (0%).<br/><br/>
                O croqui, os nomes dos tratamentos e a estratificação continuam idênticos.<br/><br/>
                Certifique-se de já ter exportado os dados antes de zerar!
              </div>
              <button class="btn btn-danger btn-full" id="btn-do-reset">Zerar Avaliação Atual</button>
            `
        }

            <button class="btn btn-outline btn-full" style="margin-top:8px;" id="m-cancel">Cancelar</button>
          </div>
        </div>
      `;

      document.getElementById('m-close').onclick = closeModal;
      document.getElementById('m-cancel').onclick = closeModal;
      document.getElementById('modal-bg').onclick = (ev) => {
        if (ev.target.id === 'modal-bg') closeModal();
      };
      document.getElementById('tab-clone').onclick = () => {
        mode = 'clone';
        renderModal();
      };
      document.getElementById('tab-reset').onclick = () => {
        mode = 'reset';
        renderModal();
      };

      if (mode === 'clone') {
        document.getElementById('inp-new-name').oninput = (ev) => {
          newName = ev.target.value;
        };
        document.getElementById('inp-new-eval').oninput = (ev) => {
          evaluator = ev.target.value;
        };
        document.getElementById('btn-do-clone').onclick = () => {
          if (!newName.trim()) {
            alert('Informe o nome da nova avaliação.');
            return;
          }
          const created = cloneExperimentZeroed(exp, newName, evaluator);
          closeModal();
          render();
          showToast(`Nova avaliação "${created.name}" criada zerada!`);
        };
      } else {
        document.getElementById('btn-do-reset').onclick = () => {
          const ok = confirm(
            `Tem certeza que deseja apagar as ${totalCaptures} notas de "${exp.name}"?\n\nTodas as ${totalPlots} parcelas voltarão para 0% (Pendente), mantendo o croqui e tratamentos intactos.`
          );
          if (!ok) return;
          resetExperimentEvaluations(exp);
          closeModal();
          render();
          showToast(`Avaliação "${exp.name}" zerada!`);
        };
      }
    }

    renderModal();
  }

  function openImportModal() {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-overlay" id="modal-bg">
        <div class="modal-card">
          <div class="modal-header">
            <h3 class="modal-title">Importar Ensaio (.zip ou .json)</h3>
            <button class="icon-btn" id="m-close">${ICONS.close}</button>
          </div>

          <div class="info-banner">
            <strong>Dica rápida:</strong> Os dois croquis de campo (<em>soja_exe_1</em> e <em>Soja_ex2</em>) já vêm embutidos offline. Você também pode importar qualquer arquivo <code>.json</code> ou <code>.zip</code> do WhatsApp, AirDrop ou Arquivos.
          </div>

          <label class="field-label">Croquis Pré-carregados (100% Offline)</label>
          <div class="btn-row" style="margin-bottom:12px;">
            ${BUILTIN_CROQUIS.map(
      (c) =>
        `<button class="btn btn-outline-green btn-sm btn-grow btn-builtin-croqui" data-url="${escapeHtml(c.url)}" data-label="${escapeHtml(c.label)}">+ ${escapeHtml(c.label)}</button>`
    ).join('')}
          </div>

          <label class="field-label">1. Selecionar arquivo (.json, .zip ou .txt)</label>
          <input type="file" id="inp-file" accept=".zip,.json,.txt,application/zip,application/json,text/plain" class="text-input" style="padding:10px;" />

          <label class="field-label">Nome opcional ao importar (deixe em branco para manter o original)</label>
          <input class="text-input" id="inp-import-name" placeholder="Ex: Soja_ex2 - Av. 2" />

          <div style="text-align:center;font-size:12px;font-weight:800;color:#0f172a;margin:4px 0 10px;">— ou cole o texto JSON abaixo —</div>

          <label class="field-label">2. Colar JSON do Croqui ou Sincronização da Equipe</label>
          <textarea class="text-area" id="inp-json-text" placeholder="Cole aqui o JSON compartilhado pelo colega..."></textarea>

          <div class="btn-row">
            <button class="btn btn-outline btn-grow" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary btn-grow" id="btn-import-json">Importar JSON</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('modal-bg').onclick = (ev) => {
      if (ev.target.id === 'modal-bg') closeModal();
    };

    document.querySelectorAll('.btn-builtin-croqui').forEach((btn) => {
      btn.onclick = async () => {
        const customName = document.getElementById('inp-import-name').value.trim() || null;
        try {
          const resp = await fetch(btn.dataset.url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const text = await resp.text();
          const bundle = parseSevFieldJson(text);
          const res = importBundleObject(bundle, customName);
          closeModal();
          render();
          showToast(`Croqui "${res.experiment.name}" carregado zerado!`);
        } catch (err) {
          alert('Erro ao carregar croqui embutido: ' + (err.message || err));
        }
      };
    });

    document.getElementById('inp-file').onchange = async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const customName = document.getElementById('inp-import-name').value.trim() || null;

      try {
        let jsonText = '';
        if (file.name.toLowerCase().endsWith('.zip')) {
          const zip = await window.JSZip.loadAsync(file);
          const croquiFile =
            zip.file('croqui_ensaio.json') ||
            Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith('.json'));
          if (!croquiFile) {
            throw new Error('Não encontrei o arquivo croqui_ensaio.json dentro deste ZIP.');
          }
          jsonText = await croquiFile.async('string');
        } else {
          jsonText = await file.text();
        }

        const bundle = parseSevFieldJson(jsonText);
        const res = importBundleObject(bundle, customName);
        closeModal();
        render();
        if (res.type === 'sync') {
          showToast(`${res.count} avaliações mescladas de ${res.evaluator}!`);
        } else {
          showToast(`Croqui "${res.experiment.name}" importado zerado!`);
        }
      } catch (err) {
        alert('Erro ao importar arquivo: ' + (err.message || err));
      }
    };

    document.getElementById('btn-import-json').onclick = () => {
      const raw = document.getElementById('inp-json-text').value.trim();
      const customName = document.getElementById('inp-import-name').value.trim() || null;
      if (!raw) {
        alert('Selecione um arquivo .zip/.json ou cole o texto JSON.');
        return;
      }
      try {
        const bundle = parseSevFieldJson(raw);
        const res = importBundleObject(bundle, customName);
        closeModal();
        render();
        if (res.type === 'sync') {
          showToast(`${res.count} avaliações mescladas de ${res.evaluator}!`);
        } else {
          showToast(`Croqui "${res.experiment.name}" importado!`);
        }
      } catch (err) {
        alert('Erro ao importar JSON: ' + (err.message || err));
      }
    };
  }

  function openInlineTreatmentModal(exp, plot) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-overlay" id="modal-bg">
        <div class="modal-card">
          <div class="modal-header">
            <h3 class="modal-title">Editar Tratamento T${plot.treatment_number}</h3>
            <button class="icon-btn" id="m-close">${ICONS.close}</button>
          </div>
          <p class="card-sub" style="font-size:12px;">O novo nome será atualizado automaticamente em todos os blocos deste ensaio.</p>
          <input class="text-input" id="inp-inline-tname" value="${escapeHtml(plot.treatment_name)}" />
          <div class="btn-row">
            <button class="btn btn-outline btn-grow" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary btn-grow" id="m-save">Salvar</button>
          </div>
        </div>
      </div>
    `;
    const inp = document.getElementById('inp-inline-tname');
    inp.focus();
    inp.select();

    const doSave = () => {
      updateTreatmentNames(exp, [
        { treatment_number: plot.treatment_number, description: inp.value },
      ]);
      closeModal();
      render();
      showToast(`T${plot.treatment_number} atualizado em todo o ensaio!`);
    };

    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-save').onclick = doSave;
    document.getElementById('modal-bg').onclick = (ev) => {
      if (ev.target.id === 'modal-bg') closeModal();
    };
    inp.onkeydown = (ev) => {
      if (ev.key === 'Enter') doSave();
    };
  }

  function openIosGuideModal() {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-overlay" id="modal-bg">
        <div class="modal-card">
          <div class="modal-header">
            <h3 class="modal-title">Instalar no iPhone / iPad (Offline)</h3>
            <button class="icon-btn" id="m-close">${ICONS.close}</button>
          </div>
          ${isStandalone
        ? `<div class="info-banner"><strong>Instalado!</strong> Você já está rodando o SevField em modo aplicativo na Tela de Início com suporte 100% offline.</div>`
        : `<div class="info-banner">Siga estes passos no <strong>Safari</strong> para instalar como aplicativo offline no iPhone/iPad:</div>`
      }
          <ol style="padding-left:18px;font-size:13px;line-height:1.6;color:#334155;margin:0 0 14px;">
            <li>Abra este endereço no navegador <strong>Safari</strong> (não use Chrome no iOS).</li>
            <li>Toque no botão <strong>Compartilhar</strong> (ícone de quadrado com seta para cima na barra inferior).</li>
            <li>Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.</li>
            <li>Confirme tocando em <strong>Adicionar</strong>.</li>
            <li>Abra o ícone <strong>SevField</strong> na Tela de Início uma vez com internet para gravar o cache offline. Depois funciona 100% sem sinal no campo!</li>
          </ol>
          <button class="btn btn-primary btn-full" id="m-ok">Entendido</button>
        </div>
      </div>
    `;
    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-ok').onclick = closeModal;
    document.getElementById('modal-bg').onclick = (ev) => {
      if (ev.target.id === 'modal-bg') closeModal();
    };
  }

  // ==================== RENDERIZAÇÃO DAS TELAS ====================
  function renderHome() {
    const exp = getActiveExperiment();
    const isOfflineReady = 'serviceWorker' in navigator;

    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="top-header top-header-home">
        <div class="header-info">
          <div class="brand-greeting">Bem-vindo ao</div>
          <div class="brand-title">SevField</div>
          <div class="version-pill">● iOS / Web Offline v1.2.7</div>
        </div>
        <button class="icon-btn" id="btn-top-import" title="Importar ZIP ou JSON">${ICONS.download}</button>
      </div>

      <div class="page-body">
        <div class="card">
          <div class="card-title-row">
            <span style="color:#10b981;">${ICONS.leaf}</span>
            <h2 class="card-title">Ensaio Selecionado</h2>
          </div>

          ${exp
        ? `
            <p class="card-sub">${escapeHtml(exp.name)} • ${escapeHtml(exp.crop || '')} ${exp.evaluator ? `• ${escapeHtml(exp.evaluator)}` : ''}</p>
            <div class="btn-row">
              <button class="btn btn-primary btn-grow" id="btn-open-grid">${ICONS.grid} Abrir Croqui</button>
              <button class="btn btn-slate" id="btn-new-exp" title="Novo Experimento">${ICONS.plus}</button>
            </div>
            <div class="btn-row" style="margin-top:10px;">
              <button class="btn btn-outline btn-sm btn-grow" id="btn-home-edit-t">${ICONS.edit} Editar Tratamentos</button>
              <button class="btn btn-outline-green btn-sm btn-grow" id="btn-home-reset">${ICONS.refresh} Nova Av. / Zerar</button>
            </div>
          `
        : `
            <p class="card-sub">Nenhum experimento carregado ainda. Importe o arquivo <strong>.zip</strong> do Android (ex.: <em>Soja_ex2</em> ou <em>soja_exe_1</em>) ou crie um novo ensaio.</p>
            <div class="btn-row">
              <button class="btn btn-success btn-grow" id="btn-empty-import">${ICONS.download} Importar ZIP / JSON</button>
              <button class="btn btn-primary" id="btn-new-exp">${ICONS.plus} Novo</button>
            </div>
          `
      }
        </div>

        ${DB.experiments.length > 0
        ? `
          <div class="section-label">Ensaios Cadastrados (${DB.experiments.length})</div>
          <div class="chips-scroll">
            ${DB.experiments
          .map((item) => {
            const done = (item.plots || []).filter((p) => p.status === 'completed').length;
            const tot = (item.plots || []).length;
            return `<button class="exp-chip ${exp && item.id === exp.id ? 'active' : ''}" data-exp-id="${item.id}">${escapeHtml(item.name)} (${done}/${tot})</button>`;
          })
          .join('')}
          </div>
        `
        : ''
      }

        <div class="section-label">Ações Rápidas</div>
        <div class="quick-grid">
          <div class="action-tile" id="tile-import">
            <div class="tile-icon" style="background:#0b1f6a;color:#ffffff;">${ICONS.download}</div>
            <div class="tile-title">Importar Ensaio</div>
            <div class="tile-desc">ZIP do Android ou JSON</div>
          </div>
          <div class="action-tile" id="tile-export">
            <div class="tile-icon" style="background:#047857;color:#ffffff;">${ICONS.upload}</div>
            <div class="tile-title">Exportar Dados</div>
            <div class="tile-desc">ZIP, CSV & Equipe</div>
          </div>
          <div class="action-tile" id="tile-new">
            <div class="tile-icon" style="background:#b45309;color:#ffffff;">${ICONS.plus}</div>
            <div class="tile-title">Novo Ensaio</div>
            <div class="tile-desc">Croqui DBC ou DIC</div>
          </div>
          <div class="action-tile" id="tile-guide">
            <div class="tile-icon" style="background:#6d28d9;color:#ffffff;">${ICONS.phone}</div>
            <div class="tile-title">Guia iOS Offline</div>
            <div class="tile-desc">${isOfflineReady ? 'Adicionar à Tela Inicial' : 'Instruções Safari'}</div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-top-import').onclick = openImportModal;
    document.getElementById('tile-import').onclick = openImportModal;
    document.getElementById('tile-export').onclick = () => openScreen('export');
    document.getElementById('tile-new').onclick = () => startNewExperimentWizard();
    document.getElementById('tile-guide').onclick = openIosGuideModal;

    if (exp) {
      document.getElementById('btn-open-grid').onclick = () => openScreen('grid');
      document.getElementById('btn-new-exp').onclick = () => startNewExperimentWizard();
      document.getElementById('btn-home-edit-t').onclick = () => openEditTreatmentsModal(exp);
      document.getElementById('btn-home-reset').onclick = () => openResetEvaluationModal(exp);
    } else {
      document.getElementById('btn-empty-import').onclick = openImportModal;
      document.getElementById('btn-new-exp').onclick = () => startNewExperimentWizard();
    }

    document.querySelectorAll('.exp-chip').forEach((chip) => {
      chip.onclick = () => {
        DB.activeExpId = Number(chip.dataset.expId);
        saveDB();
        render();
      };
    });
  }

  function renderGrid() {
    const exp = getActiveExperiment();
    if (!exp) {
      openScreen('home');
      return;
    }

    const plots = exp.plots || [];
    const total = plots.length;
    const completed = plots.filter((p) => p.status === 'completed').length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    // Calcula média por parcela
    const plotAvgs = {};
    plots.forEach((p) => {
      const vals = (exp.captures || [])
        .filter((c) => c.plot_id === p.id && c.is_defoliated === 0 && c.severity_value !== null)
        .map((c) => Number(c.severity_value));
      if (vals.length > 0) {
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        plotAvgs[p.id] = Number(avg.toFixed(1));
      }
    });

    const rows = exp.grid_rows || Math.max(...plots.map((p) => p.grid_row), 1);
    const cols = exp.grid_cols || Math.max(...plots.map((p) => p.grid_col), 1);

    let matrixHtml = '';
    for (let r = 1; r <= rows; r++) {
      matrixHtml += '<div class="matrix-row">';
      for (let c = 1; c <= cols; c++) {
        const plot = plots.find((p) => p.grid_row === r && p.grid_col === c);
        if (!plot) continue;
        const dotColor =
          plot.status === 'completed'
            ? '#047857'
            : plot.status === 'partial'
              ? '#b45309'
              : '#475569';
        matrixHtml += `
          <div class="plot-card status-${plot.status || 'empty'}" data-plot-id="${plot.id}">
            <span class="plot-pos">#${plot.position}</span>
            <span class="plot-dot" style="background:${dotColor};"></span>
            <div class="plot-t">T${plot.treatment_number}</div>
            <div class="plot-b">B${plot.block_number}</div>
            ${plotAvgs[plot.id] !== undefined ? `<div class="plot-avg">${plotAvgs[plot.id]}%</div>` : ''}
            <div class="plot-name">${escapeHtml(plot.treatment_name)}</div>
          </div>
        `;
      }
      matrixHtml += '</div>';
    }

    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="top-header">
        <button class="icon-btn" id="btn-grid-home">${ICONS.home}</button>
        <div class="header-info">
          <div class="header-subtitle">Croqui Espacial de Campo</div>
          <div class="header-title">${escapeHtml(exp.name)}</div>
        </div>
        <button class="icon-btn" id="btn-grid-share" title="Compartilhar Croqui">${ICONS.share}</button>
        <button class="icon-btn" id="btn-grid-export" title="Exportar Dados">${ICONS.upload}</button>
      </div>

      <div class="page-body">
        <div class="blue-banner" id="banner-share">
          <div style="width:40px;height:40px;border-radius:20px;background:#0b1f6a;color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${ICONS.share}</div>
          <div style="flex:1;">
            <div style="font-size:15px;font-weight:900;color:#000000;">Compartilhar Croqui com a Equipe</div>
            <div style="font-size:12px;font-weight:700;color:#0f172a;">Envie o croqui (.JSON) para colegas no iOS ou Android</div>
          </div>
        </div>

        <div class="card">
          <div class="progress-top">
            <div>
              <div style="font-size:15px;font-weight:900;color:#000000;">Progresso da Amostragem</div>
              <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:2px;">${completed} de ${total} parcelas concluídas (${pct}%)</div>
            </div>
            <span class="pct-badge">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct === 0 ? 0 : Math.max(4, pct)}%;"></div>
          </div>
          <div class="legend-row">
            <span class="legend-item"><span class="legend-dot" style="background:#ffffff;"></span>Pendente</span>
            <span class="legend-item"><span class="legend-dot" style="background:#facc15;"></span>Parcial</span>
            <span class="legend-item"><span class="legend-dot" style="background:#047857;"></span>Concluído</span>
          </div>
        </div>

        <div class="btn-row" style="margin-bottom:14px;">
          <button class="btn btn-outline btn-sm btn-grow" id="btn-grid-edit-t">${ICONS.edit} Editar Tratamentos</button>
          <button class="btn btn-outline-green btn-sm btn-grow" id="btn-grid-reset">${ICONS.refresh} Nova Av. / Zerar</button>
        </div>

        <p style="font-size:13px;font-weight:800;color:#000000;margin:0 0 10px;">Toque em qualquer parcela para iniciar ou continuar a avaliação (%):</p>

        <div class="matrix-scroll">
          <div class="matrix-box">${matrixHtml}</div>
        </div>
      </div>
    `;

    const doShareCroqui = () => {
      shareJsonAsZipFile(
        `Croqui_${sanitizeName(exp.name)}.zip`,
        'croqui_ensaio.json',
        buildCroquiBundle(exp)
      );
    };

    document.getElementById('btn-grid-home').onclick = () => openScreen('home');
    document.getElementById('btn-grid-share').onclick = doShareCroqui;
    document.getElementById('banner-share').onclick = doShareCroqui;
    document.getElementById('btn-grid-export').onclick = () => openScreen('export');
    document.getElementById('btn-grid-edit-t').onclick = () => openEditTreatmentsModal(exp);
    document.getElementById('btn-grid-reset').onclick = () => openResetEvaluationModal(exp);

    document.querySelectorAll('.plot-card').forEach((card) => {
      card.onclick = () => openScreen('eval', { plotId: Number(card.dataset.plotId) });
    });
  }

  function renderEvaluation() {
    const exp = getActiveExperiment();
    if (!exp) {
      openScreen('home');
      return;
    }

    const sortedPlots = (exp.plots || []).slice().sort((a, b) => a.position - b.position);
    const plotIndex = sortedPlots.findIndex((p) => p.id === state.activePlotId);
    const plot = sortedPlots[plotIndex];
    if (!plot) {
      openScreen('grid');
      return;
    }

    const tasks = getTasksForExperiment(exp);
    const plotCaps = (exp.captures || []).filter((c) => c.plot_id === plot.id);
    const capByPath = new Map(plotCaps.map((c) => [c.strata_path, c]));

    const evaluatedCount = tasks.filter((t) => capByPath.has(t.strataPath)).length;
    const validVals = tasks
      .map((t) => capByPath.get(t.strataPath))
      .filter((r) => r && r.is_defoliated === 0 && r.severity_value !== null)
      .map((r) => Number(r.severity_value));
    const avgSev = validVals.length
      ? (validVals.reduce((a, b) => a + b, 0) / validVals.length).toFixed(2)
      : null;
    const progressPct = tasks.length ? Math.round((evaluatedCount / tasks.length) * 100) : 0;
    const currentTask = tasks[state.currentTaskIndex] || tasks[0];

    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="top-header">
        <button class="icon-btn" id="btn-eval-grid" title="Voltar ao Croqui">${ICONS.grid}</button>
        <div class="header-info">
          <div class="header-subtitle">${escapeHtml(exp.name)}</div>
          <div class="header-title">Bloco ${plot.block_number} • Parcela #${plot.position}</div>
        </div>
      </div>

      <div class="page-body">
        <div class="treatment-banner">
          <div class="treatment-banner-top">
            <div class="treatment-banner-left">
              <span class="treatment-code-pill">T${plot.treatment_number}</span>
              <span class="treatment-meta-text">BLOCO ${plot.block_number} • PARCELA #${plot.position}</span>
            </div>
            <button class="treatment-edit-pill" id="btn-inline-edit-t" title="Editar nome do tratamento">${ICONS.edit} Editar</button>
          </div>
          <div class="treatment-banner-name">${escapeHtml(plot.treatment_name || `Tratamento ${plot.treatment_number}`)}</div>
        </div>

        <div style="margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;font-size:13px;color:#000000;font-weight:800;">
            <span>Amostra ${state.currentTaskIndex + 1} de ${tasks.length} (${progressPct}% concluído)</span>
            ${avgSev ? `<span>Média: <strong style="color:#0b1f6a;">${avgSev}%</strong></span>` : ''}
          </div>
          <div class="progress-track" style="margin:6px 0 0;">
            <div class="progress-fill" style="width:${progressPct === 0 ? 0 : Math.max(4, progressPct)}%;"></div>
          </div>
        </div>

        <div class="stratum-card">
          <div class="stratum-pill">● AMOSTRA ATUAL</div>
          <div class="stratum-path">${escapeHtml(currentTask.strataPath)}</div>

          <div style="font-size:13px;color:#ffffff;font-weight:800;margin-bottom:6px;">Severidade Observada (%):</div>
          <div class="severity-box">
            <input
              id="inp-severity"
              class="severity-input"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0.0"
              value="${escapeHtml(state.severityDraft)}"
            />
            <span class="severity-pct">%</span>
          </div>

          <div class="presets-row">
            ${QUICK_PRESETS.map(
      (v) =>
        `<button class="preset-btn ${state.severityDraft === String(v) ? 'active' : ''}" data-preset="${v}">${v}%</button>`
    ).join('')}
          </div>

          <div class="btn-row">
            <button class="btn btn-outline-danger" id="btn-defoliated">Desfolha</button>
            <button class="btn btn-success btn-grow" id="btn-confirm-sev">
              ${state.currentTaskIndex === tasks.length - 1 ? 'Concluir Parcela ✓' : 'Confirmar ➔'}
            </button>
          </div>
        </div>

        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:8px;">
            <strong style="font-size:15px;color:#000000;">Amostras da Parcela #${plot.position}</strong>
            <span class="pct-badge">${evaluatedCount} / ${tasks.length}</span>
          </div>
          <div>
            ${tasks
        .map((t, idx) => {
          const rec = capByPath.get(t.strataPath);
          let label = 'Pendente';
          let cls = 'badge-pending';
          if (rec) {
            if (rec.is_defoliated === 1) {
              label = 'Desfolha';
              cls = 'badge-defol';
            } else if (rec.severity_value !== null) {
              label = `${Number(rec.severity_value).toFixed(1)}%`;
              cls = 'badge-ok';
            }
          }
          return `
                  <div class="audit-row ${idx === state.currentTaskIndex ? 'current' : ''}" data-task-idx="${idx}">
                    <span class="audit-idx">${idx + 1}</span>
                    <span class="audit-path">${escapeHtml(t.strataPath)}</span>
                    <span class="audit-badge ${cls}">${label}</span>
                  </div>
                `;
        })
        .join('')}
          </div>
        </div>

        <div class="btn-row">
          <button class="btn btn-slate btn-grow" id="btn-prev-plot" ${plotIndex <= 0 ? 'disabled' : ''}>‹ Parcela Anterior</button>
          <button class="btn btn-slate btn-grow" id="btn-next-plot" ${plotIndex >= sortedPlots.length - 1 ? 'disabled' : ''}>Próxima Parcela ›</button>
        </div>
      </div>
    `;

    const sevInput = document.getElementById('inp-severity');

    function saveEntry(isDefoliated, overrideVal = undefined) {
      let sevVal = null;
      if (!isDefoliated) {
        let raw = overrideVal !== undefined ? String(overrideVal) : sevInput.value.trim();
        raw = raw.replace(/[,;]/g, '.');
        if (raw.startsWith('.')) raw = '0' + raw;
        const parts = raw.split('.');
        if (parts.length > 2) raw = parts[0] + '.' + parts.slice(1).join('');

        if (raw === '') {
          alert('Digite a severidade (0 a 100%) ou toque em Desfolha.');
          return;
        }
        const parsed = parseFloat(raw);
        if (isNaN(parsed) || parsed < 0 || parsed > 100) {
          alert('A severidade deve estar entre 0% e 100%.');
          return;
        }
        sevVal = parsed;
      }

      const nowIso = new Date().toISOString();
      const existing = exp.captures.find(
        (c) => c.plot_id === plot.id && c.strata_path === currentTask.strataPath
      );
      if (existing) {
        existing.severity_value = sevVal;
        existing.is_defoliated = isDefoliated ? 1 : 0;
        existing.timestamp = nowIso;
        existing.level_value = currentTask.levelValue;
        existing.sublevel_value = currentTask.sublevelValue;
        existing.leaf_surface = currentTask.surfaceValue;
      } else {
        exp.captures.push({
          id: DB.nextCapId++,
          plot_id: plot.id,
          timestamp: nowIso,
          level_value: currentTask.levelValue,
          sublevel_value: currentTask.sublevelValue,
          leaf_surface: currentTask.surfaceValue,
          strata_path: currentTask.strataPath,
          strata_json: JSON.stringify(currentTask.pathMap || {}),
          severity_value: sevVal,
          evaluation_type: 'visual',
          is_defoliated: isDefoliated ? 1 : 0,
          metadata: '',
        });
      }

      const updatedPlotCaps = exp.captures.filter((c) => c.plot_id === plot.id);
      const isAllDone = tasks.every((t) =>
        updatedPlotCaps.some((c) => c.strata_path === t.strataPath)
      );
      plot.status = isAllDone ? 'completed' : 'partial';
      saveDB();

      if (state.currentTaskIndex < tasks.length - 1) {
        state.currentTaskIndex += 1;
        const nextTask = tasks[state.currentTaskIndex];
        const nextRec = updatedPlotCaps.find((c) => c.strata_path === nextTask.strataPath);
        state.severityDraft =
          nextRec && nextRec.is_defoliated === 0 && nextRec.severity_value !== null
            ? String(nextRec.severity_value)
            : '';
        render();
        const inpAfter = document.getElementById('inp-severity');
        if (inpAfter) inpAfter.focus();
      } else {
        state.severityDraft = '';
        render();
        if (isAllDone) {
          openPlotCompletionModal(exp, plot, sortedPlots, plotIndex, tasks);
        }
      }
    }

    sevInput.oninput = (ev) => {
      ev.target.value = ev.target.value.replace(/[^0-9.,;]/g, '');
      state.severityDraft = ev.target.value;
    };
    sevInput.onkeydown = (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        saveEntry(false);
      }
    };

    document.getElementById('btn-eval-grid').onclick = () => openScreen('grid');
    document.getElementById('btn-inline-edit-t').onclick = () => openInlineTreatmentModal(exp, plot);
    document.getElementById('btn-defoliated').onclick = () => saveEntry(true);
    document.getElementById('btn-confirm-sev').onclick = () => saveEntry(false);

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.onclick = () => saveEntry(false, Number(btn.dataset.preset));
    });

    document.querySelectorAll('.audit-row').forEach((row) => {
      row.onclick = () => {
        const idx = Number(row.dataset.taskIdx);
        state.currentTaskIndex = idx;
        const rec = capByPath.get(tasks[idx].strataPath);
        state.severityDraft =
          rec && rec.is_defoliated === 0 && rec.severity_value !== null
            ? String(rec.severity_value)
            : '';
        render();
        const inpAfter = document.getElementById('inp-severity');
        if (inpAfter) inpAfter.focus();
      };
    });

    document.getElementById('btn-prev-plot').onclick = () => {
      if (plotIndex > 0) openScreen('eval', { plotId: sortedPlots[plotIndex - 1].id });
    };
    document.getElementById('btn-next-plot').onclick = () => {
      if (plotIndex < sortedPlots.length - 1)
        openScreen('eval', { plotId: sortedPlots[plotIndex + 1].id });
    };
  }

  function openPlotCompletionModal(exp, plot, sortedPlots, plotIndex, tasks) {
    const plotCaps = exp.captures.filter((c) => c.plot_id === plot.id);
    const valid = plotCaps.filter((c) => c.is_defoliated === 0 && c.severity_value !== null);
    const avg = valid.length
      ? (valid.reduce((s, c) => s + Number(c.severity_value), 0) / valid.length).toFixed(2)
      : '0.0';
    const hasNext = plotIndex < sortedPlots.length - 1;

    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-overlay" id="modal-bg">
        <div class="modal-card" style="text-align:center;">
          <div style="font-size:44px;margin-bottom:6px;">✅</div>
          <h3 class="modal-title" style="font-size:19px;">Parcela #${plot.position} Concluída!</h3>
          <p class="card-sub">Tratamento: T${plot.treatment_number} (${escapeHtml(plot.treatment_name)})</p>
          <div class="stats-strip" style="grid-template-columns:1fr 1fr;">
            <div><div class="stat-val" style="color:#059669;">${avg}%</div><div class="stat-lbl">Média Severidade</div></div>
            <div><div class="stat-val">${valid.length}/${tasks.length}</div><div class="stat-lbl">Folhas Avaliadas</div></div>
          </div>
          ${hasNext
        ? `<button class="btn btn-primary btn-full" id="m-next-plot" style="margin-bottom:8px;">Avançar para Próxima Parcela ➔</button>`
        : `<button class="btn btn-success btn-full" id="m-back-grid" style="margin-bottom:8px;">Ensaio Completo! Voltar ao Croqui</button>`
      }
          <button class="btn btn-outline btn-full" id="m-see-grid">Ver Croqui Geral</button>
        </div>
      </div>
    `;

    if (hasNext) {
      document.getElementById('m-next-plot').onclick = () => {
        closeModal();
        openScreen('eval', { plotId: sortedPlots[plotIndex + 1].id });
      };
    } else {
      document.getElementById('m-back-grid').onclick = () => {
        closeModal();
        openScreen('grid');
      };
    }
    document.getElementById('m-see-grid').onclick = () => {
      closeModal();
      openScreen('grid');
    };
    document.getElementById('modal-bg').onclick = (ev) => {
      if (ev.target.id === 'modal-bg') closeModal();
    };
  }

  function renderExport() {
    const exp = getActiveExperiment();
    const totalPlots = exp ? (exp.plots || []).length : 0;
    const completedPlots = exp ? (exp.plots || []).filter((p) => p.status === 'completed').length : 0;
    const totalCaptures = exp ? (exp.captures || []).length : 0;
    const defolCount = exp ? (exp.captures || []).filter((c) => c.is_defoliated === 1).length : 0;

    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="top-header">
        <button class="icon-btn" id="btn-exp-back">${ICONS.back}</button>
        <div class="header-info">
          <div class="header-subtitle">Exportação Compatível com Android & PC</div>
          <div class="header-title">Sincronizar e Exportar</div>
        </div>
      </div>

      <div class="page-body">
        ${!exp
        ? `<div class="card"><p class="card-sub">Nenhum experimento ativo para exportar.</p></div>`
        : `
          <div class="card">
            <h3 class="card-title" style="color:#191970;">${escapeHtml(exp.name)}</h3>
            <p class="card-sub">Avaliador: ${escapeHtml(exp.evaluator || 'N/A')}</p>
            <div class="stats-strip" style="margin-bottom:0;">
              <div><div class="stat-val">${completedPlots}/${totalPlots}</div><div class="stat-lbl">Parcelas</div></div>
              <div><div class="stat-val">${totalCaptures}</div><div class="stat-lbl">Avaliações</div></div>
              <div><div class="stat-val" style="color:#d97706;">${defolCount}</div><div class="stat-lbl">Desfolhas</div></div>
            </div>
          </div>

          <button class="btn btn-success btn-full" id="btn-export-zip" style="margin-bottom:10px;padding:15px;">
            ${ICONS.upload} Exportar Dados de Severidade (.ZIP)
          </button>

          <button class="btn btn-outline btn-full" id="btn-export-csv" style="margin-bottom:10px;">
            Exportar apenas Tabela CSV (metadata.csv)
          </button>

          <button class="btn btn-outline btn-full" id="btn-sync-team" style="margin-bottom:10px;">
            Sincronizar Avaliações com Colega (.ZIP p/ WhatsApp)
          </button>

          <button class="btn btn-outline btn-full" id="btn-share-croqui">
            Compartilhar Croqui do Ensaio (.ZIP p/ WhatsApp)
          </button>
        `
      }
      </div>
    `;

    document.getElementById('btn-exp-back').onclick = () => openScreen('home');
    if (exp) {
      document.getElementById('btn-export-zip').onclick = () => exportDataZip(exp);
      document.getElementById('btn-export-csv').onclick = () => exportCsvOnly(exp);
      document.getElementById('btn-share-croqui').onclick = () => {
        shareJsonAsZipFile(
          `Croqui_${sanitizeName(exp.name)}.zip`,
          'croqui_ensaio.json',
          buildCroquiBundle(exp)
        );
      };
      document.getElementById('btn-sync-team').onclick = () => {
        const rows = buildStructuredRows(exp);
        if (!rows.length) {
          alert('Nenhuma avaliação realizada ainda para sincronizar.');
          return;
        }
        const syncBundle = {
          app: 'SevField',
          version: '1.0',
          type: 'EVALUATIONS_SYNC',
          exportedAt: new Date().toISOString(),
          experimentName: exp.name,
          evaluator: exp.evaluator,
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
            tipo_avaliacao: r.tipo_avaliacao,
            desfolha: r.desfolha,
            metadata: r.metadata,
          })),
        };
        const safeEval = sanitizeName(exp.evaluator || 'Equipe', 'Equipe');
        shareJsonAsZipFile(
          `Avaliacoes_${sanitizeName(exp.name)}_${safeEval}.zip`,
          'avaliacoes_equipe.json',
          syncBundle
        );
      };
    }
  }

  // ==================== ASSISTENTE SIMPLIFICADO DE NOVO ENSAIO ====================
  function startNewExperimentWizard() {
    state.newExpDraft = {
      name: '',
      evaluator: '',
      crop: 'Soja',
      target: 'Corynespora cassiicola',
      design: 'DBC',
      rows: 4,
      cols: 6,
      plants: 2,
      thirds: 'Médio',
      leaves: 1,
    };
    openScreen('new');
  }

  function renderNewExperiment() {
    const d = state.newExpDraft;
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="top-header">
        <button class="icon-btn" id="btn-new-back">${ICONS.back}</button>
        <div class="header-info">
          <div class="header-subtitle">Configuração de Croqui</div>
          <div class="header-title">Novo Experimento</div>
        </div>
      </div>

      <div class="page-body">
        <div class="card">
          <label class="field-label">Nome do Experimento *</label>
          <input class="text-input" id="n-name" value="${escapeHtml(d.name)}" placeholder="Ex: Soja_ex3" />

          <label class="field-label">Avaliador *</label>
          <input class="text-input" id="n-eval" value="${escapeHtml(d.evaluator)}" placeholder="Seu nome" />

          <div class="btn-row">
            <div style="flex:1;">
              <label class="field-label">Cultura</label>
              <input class="text-input" id="n-crop" value="${escapeHtml(d.crop)}" />
            </div>
            <div style="flex:1;">
              <label class="field-label">Alvo / Doença</label>
              <input class="text-input" id="n-target" value="${escapeHtml(d.target)}" />
            </div>
          </div>

          <label class="field-label">Delineamento</label>
          <select class="select-input" id="n-design">
            <option value="DBC" ${d.design === 'DBC' ? 'selected' : ''}>DBC (Blocos Casualizados)</option>
            <option value="DIC" ${d.design === 'DIC' ? 'selected' : ''}>DIC (Inteiramente Casualizado)</option>
          </select>

          <div class="btn-row">
            <div style="flex:1;">
              <label class="field-label">Blocos / Repetições (Linhas)</label>
              <input class="text-input" id="n-rows" type="number" min="1" max="30" value="${d.rows}" />
            </div>
            <div style="flex:1;">
              <label class="field-label">Tratamentos (Colunas)</label>
              <input class="text-input" id="n-cols" type="number" min="1" max="50" value="${d.cols}" />
            </div>
          </div>

          <label class="field-label">Plantas por Parcela</label>
          <input class="text-input" id="n-plants" type="number" min="1" max="20" value="${d.plants}" />

          <label class="field-label">Terços da Planta (separe por vírgula, ou deixe vazio)</label>
          <input class="text-input" id="n-thirds" value="${escapeHtml(d.thirds)}" placeholder="Ex: Baixeiro, Médio, Superior" />

          <label class="field-label">Folhas por Terço</label>
          <input class="text-input" id="n-leaves" type="number" min="1" max="10" value="${d.leaves}" />

          <div class="info-banner">Os tratamentos são sorteados automaticamente por bloco. Depois você pode editar todos os nomes em <strong>Editar Tratamentos</strong>.</div>

          <button class="btn btn-primary btn-full" id="btn-create-exp">Criar Experimento e Abrir Croqui</button>
        </div>
      </div>
    `;

    document.getElementById('btn-new-back').onclick = () => openScreen('home');
    document.getElementById('btn-create-exp').onclick = () => {
      const name = document.getElementById('n-name').value.trim();
      const evaluator = document.getElementById('n-eval').value.trim();
      const crop = document.getElementById('n-crop').value.trim() || 'Soja';
      const target = document.getElementById('n-target').value.trim() || 'Alvo';
      const design = document.getElementById('n-design').value;
      const rows = Math.max(1, parseInt(document.getElementById('n-rows').value, 10) || 4);
      const cols = Math.max(1, parseInt(document.getElementById('n-cols').value, 10) || 4);
      const plants = Math.max(1, parseInt(document.getElementById('n-plants').value, 10) || 2);
      const thirdsRaw = document.getElementById('n-thirds').value.trim();
      const leaves = Math.max(1, parseInt(document.getElementById('n-leaves').value, 10) || 1);

      if (!name || !evaluator) {
        alert('Preencha o Nome do Experimento e o Avaliador.');
        return;
      }

      const treatments = Array.from({ length: cols }, (_, i) => ({
        treatment_number: i + 1,
        description: i === 0 ? 'Controle' : `Tratamento ${i + 1}`,
      }));

      const plots = [];
      let pos = 1;
      if (design === 'DBC') {
        for (let r = 1; r <= rows; r++) {
          const rand = shuffleArray(Array.from({ length: cols }, (_, i) => i + 1));
          for (let c = 1; c <= cols; c++) {
            const tNum = rand[c - 1];
            plots.push({
              id: DB.nextPlotId++,
              block_number: r,
              treatment_number: tNum,
              treatment_name: treatments[tNum - 1].description,
              grid_row: r,
              grid_col: c,
              position: pos++,
              status: 'empty',
            });
          }
        }
      } else {
        const pool = [];
        for (let r = 1; r <= rows; r++) {
          for (let t = 1; t <= cols; t++) pool.push(t);
        }
        const rand = shuffleArray(pool);
        let idx = 0;
        for (let r = 1; r <= rows; r++) {
          for (let c = 1; c <= cols; c++) {
            const tNum = rand[idx++];
            plots.push({
              id: DB.nextPlotId++,
              block_number: 1,
              treatment_number: tNum,
              treatment_name: treatments[tNum - 1].description,
              grid_row: r,
              grid_col: c,
              position: pos++,
              status: 'empty',
            });
          }
        }
      }

      const hierarchy = [
        {
          id: 'lvl_planta',
          name: 'Planta',
          type: 'numeric',
          prefix: 'Planta',
          numericCount: plants,
          items: Array.from({ length: plants }, (_, i) => `Planta ${i + 1}`),
        },
      ];
      const thirdsList = thirdsRaw
        ? thirdsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        : [];
      if (thirdsList.length) {
        hierarchy.push({
          id: 'lvl_terco',
          name: 'Terço da Planta',
          type: 'custom',
          items: thirdsList,
        });
      }
      if (thirdsList.length || leaves > 1) {
        hierarchy.push({
          id: 'lvl_folha',
          name: 'Folha',
          type: 'numeric',
          prefix: 'Folha',
          numericCount: leaves,
          items: Array.from({ length: leaves }, (_, i) => `Folha ${i + 1}`),
        });
      }

      const nowIso = new Date().toISOString();
      const newExp = {
        id: DB.nextExpId++,
        name,
        evaluator,
        crop,
        target,
        design,
        grid_rows: rows,
        grid_cols: cols,
        shutter_mode: 'auto',
        date: nowIso,
        status: 'ongoing',
        created_at: nowIso,
        treatments,
        stratification: {
          level_name: 'Planta',
          levels_json: JSON.stringify(hierarchy[0].items),
          sublevel_name: hierarchy[1] ? hierarchy[1].name : 'Subamostra',
          samples_per_level: leaves,
          include_leaf_surface: 0,
          hierarchy_json: JSON.stringify(hierarchy),
        },
        plots,
        captures: [],
      };

      DB.experiments.unshift(newExp);
      DB.activeExpId = newExp.id;
      saveDB();
      showToast(`Experimento "${name}" criado!`);
      openScreen('grid');
    };
  }

  function render() {
    switch (state.screen) {
      case 'grid':
        renderGrid();
        break;
      case 'eval':
        renderEvaluation();
        break;
      case 'export':
        renderExport();
        break;
      case 'new':
        renderNewExperiment();
        break;
      default:
        renderHome();
    }
  }

  async function preloadBuiltInCroquis() {
    DB.seededCroquis = DB.seededCroquis || {};
    const hadActiveBefore = DB.activeExpId;
    let added = 0;
    let updated = 0;

    for (const item of BUILTIN_CROQUIS) {
      if (DB.seededCroquis[item.key]) continue;
      const existingExp = (DB.experiments || []).find(
        (e) => String(e.name || '').trim().toLowerCase() === item.name.toLowerCase()
      );
      if (existingExp) {
        // Atualiza de forma segura blocos (Linha 1 = B4 ... Linha 4 = B1) e T8 (Branco e Laranja) sem apagar notas
        const gRows = Number(existingExp.grid_rows || 4);
        const t8Desc = 'Branco e Laranja - Extrato 07 + Conídios';
        (existingExp.plots || []).forEach((p) => {
          p.block_number = (gRows + 1) - Number(p.grid_row || 1);
          if (Number(p.treatment_number) === 8) p.treatment_name = t8Desc;
        });
        (existingExp.treatments || []).forEach((t) => {
          if (Number(t.treatment_number) === 8) t.description = t8Desc;
        });
        DB.seededCroquis[item.key] = true;
        updated++;
        continue;
      }
      try {
        const resp = await fetch(item.url);
        if (!resp.ok) continue;
        const txt = await resp.text();
        const bundle = parseSevFieldJson(txt);
        importBundleObject(bundle);
        DB.seededCroquis[item.key] = true;
        added++;
      } catch (err) {
        console.warn('Falha ao pré-carregar croqui:', item.name, err);
      }
    }

    if (added > 0 || updated > 0) {
      if (hadActiveBefore) {
        DB.activeExpId = hadActiveBefore;
      }
      saveDB();
      render();
      showToast(
        added > 0
          ? 'Croquis dos Experimentos 1 e 2 prontos no app!'
          : 'Croquis atualizados (Blocos 4→1 e T8 Branco e Laranja)!'
      );
    }
  }

  render();
  preloadBuiltInCroquis();
})();
