import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../database';
import { useExperimentStore } from '../store/useExperimentStore';
import { StratumLevel, STRATIFICATION_PRESETS } from '../types/stratification';
import { NestedStratificationDiagram } from '../components/NestedStratificationDiagram';

interface PlotCell {
  row: number;
  col: number;
  position: number;
  block: number;
  treatment: number;
}

// Algoritmo Fisher-Yates para aleatorização estatística de tratamentos
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export default function NewExperimentScreen({ navigation }: any) {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Etapa 1: Identificação
  const [name, setName] = useState('');
  const [evaluator, setEvaluator] = useState('');
  const [crop, setCrop] = useState('Soja');
  const [target, setTarget] = useState('Ferrugem Asiática');
  const [design, setDesign] = useState<'DBC' | 'DIC'>('DBC');

  // Etapa 2: Croqui Matricial & Aleatorização dos Blocos
  const [rows, setRows] = useState(4);
  const [cols, setCols] = useState(5);
  const [matrix, setMatrix] = useState<PlotCell[]>(() => generateInitialMatrix(4, 5, 'DBC'));
  const [selectedCell, setSelectedCell] = useState<PlotCell | null>(null);
  const [editTreatmentInput, setEditTreatmentInput] = useState('1');
  const [editBlockInput, setEditBlockInput] = useState('1');
  const [showCellModal, setShowCellModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');

  // Modal de Entrada Guiada da Ordem dos Blocos
  const [showBlockSequenceModal, setShowBlockSequenceModal] = useState(false);
  const [editingBlockIndex, setEditingBlockIndex] = useState<number | null>(null);
  const [blockSequenceText, setBlockSequenceText] = useState('');

  // Etapa 3: Dicionário de Tratamentos
  const [treatmentDescriptions, setTreatmentDescriptions] = useState<{ [key: number]: string }>({});

  // Etapa 4: Estratificação Multi-Nível Recursiva & Amostragem
  const [levels, setLevels] = useState<StratumLevel[]>([
    {
      id: 'lvl_1',
      name: 'Terço da Planta',
      type: 'custom',
      items: ['Baixeiro', 'Médio', 'Superior'],
    },
    {
      id: 'lvl_2',
      name: 'Folha',
      type: 'numeric',
      prefix: 'Folha',
      numericCount: 3,
      items: ['Folha 1', 'Folha 2', 'Folha 3'],
    },
  ]);

  // Modal para adicionar novo nível / subestrato
  const [showAddLevelModal, setShowAddLevelModal] = useState(false);
  const [newLevelName, setNewLevelName] = useState('');
  const [newLevelType, setNewLevelType] = useState<'custom' | 'numeric'>('custom');
  const [newLevelCount, setNewLevelCount] = useState(2);
  const [newLevelPrefix, setNewLevelPrefix] = useState('Subamostra');
  const [newLevelCustomItems, setNewLevelCustomItems] = useState('Superior, Médio, Inferior');

  // Modal de Presets agronômicos
  const [showPresetsModal, setShowPresetsModal] = useState(false);

  // Inputs temporários para adicionar itens avulsos em cada nível
  const [activeItemInputs, setActiveItemInputs] = useState<{ [levelId: string]: string }>({});

  const startExperiment = useExperimentStore((state) => state.startExperiment);

  // Inicializa a grade com aleatorização por bloco (DBC) ou geral (DIC)
  function generateInitialMatrix(numRows: number, numCols: number, expDesign: 'DBC' | 'DIC'): PlotCell[] {
    const cells: PlotCell[] = [];
    let pos = 1;

    if (expDesign === 'DBC') {
      for (let r = 1; r <= numRows; r++) {
        // Gera tratamentos de 1 a cols e aleatoriza para cada bloco
        const baseTreatments = Array.from({ length: numCols }, (_, i) => i + 1);
        const randomized = shuffleArray(baseTreatments);
        for (let c = 1; c <= numCols; c++) {
          cells.push({
            row: r,
            col: c,
            position: pos++,
            block: r,
            treatment: randomized[c - 1],
          });
        }
      }
    } else {
      // DIC: Aleatorização inteiramente casualizada
      const totalPlots = numRows * numCols;
      const numTreatments = numCols;
      const reps = Math.floor(totalPlots / numTreatments);
      let allTreatments: number[] = [];
      for (let t = 1; t <= numTreatments; t++) {
        for (let i = 0; i < reps; i++) {
          allTreatments.push(t);
        }
      }
      while (allTreatments.length < totalPlots) {
        allTreatments.push(1);
      }
      allTreatments = shuffleArray(allTreatments);
      let idx = 0;
      for (let r = 1; r <= numRows; r++) {
        for (let c = 1; c <= numCols; c++) {
          cells.push({
            row: r,
            col: c,
            position: pos++,
            block: 1,
            treatment: allTreatments[idx++],
          });
        }
      }
    }
    return cells;
  }

  // Atualiza a matriz se o usuário alterar as dimensões
  const handleUpdateDimensions = (newRows: number, newCols: number) => {
    setRows(newRows);
    setCols(newCols);
    setMatrix(generateInitialMatrix(newRows, newCols, design));
  };

  // Re-sortear todos os blocos aleatoriamente
  const handleRandomizeAllBlocks = () => {
    setMatrix(generateInitialMatrix(rows, cols, design));
    Alert.alert(
      'Aleatorização Concluída 🎲',
      'Os tratamentos foram casualizados de forma independente dentro de cada bloco.'
    );
  };

  // Abre modal para configurar a sequência de um bloco específico
  const handleOpenBlockSequenceEditor = (blockNumber: number) => {
    setEditingBlockIndex(blockNumber);
    // Pega a sequência atual das parcelas do bloco
    const blockCells = matrix
      .filter((c) => c.block === blockNumber)
      .sort((a, b) => a.col - b.col);
    const seq = blockCells.map((c) => c.treatment).join(', ');
    setBlockSequenceText(seq);
  };

  // Salva a sequência digitada para o bloco
  const handleSaveBlockSequence = () => {
    if (editingBlockIndex === null) return;

    const parts = blockSequenceText
      .split(/[,;\s]+/)
      .map((p) => parseInt(p.trim(), 10))
      .filter((n) => !isNaN(n));

    const blockCells = matrix
      .filter((c) => c.block === editingBlockIndex)
      .sort((a, b) => a.row - b.row || a.col - b.col);
    if (parts.length !== blockCells.length) {
      Alert.alert(
        'Quantidade Incorreta',
        `O Bloco ${editingBlockIndex} possui ${blockCells.length} parcelas. Você inseriu ${parts.length} tratamentos.`
      );
      return;
    }

    const treatmentByPos = new Map<number, number>();
    blockCells.forEach((cell, idx) => {
      treatmentByPos.set(cell.position, parts[idx]);
    });

    setMatrix((prev) =>
      prev.map((c) => {
        if (c.block === editingBlockIndex && treatmentByPos.has(c.position)) {
          return { ...c, treatment: treatmentByPos.get(c.position)! };
        }
        return c;
      })
    );

    setEditingBlockIndex(null);
    setBlockSequenceText('');
  };

  // Sortear apenas um bloco individual
  const handleRandomizeSingleBlock = (blockNumber: number) => {
    const blockCells = matrix.filter((c) => c.block === blockNumber);
    const treatments = blockCells.map((c) => c.treatment);
    const shuffled = shuffleArray(treatments);

    let idx = 0;
    setMatrix((prev) =>
      prev.map((c) => {
        if (c.block === blockNumber) {
          return { ...c, treatment: shuffled[idx++] };
        }
        return c;
      })
    );
  };

  // Validação estatística das repetições dos tratamentos
  const statsValidation = useMemo(() => {
    const counts: { [key: number]: number } = {};
    const blockCheck: { [key: string]: boolean } = {};
    let hasDuplicateInBlock = false;

    matrix.forEach((cell) => {
      counts[cell.treatment] = (counts[cell.treatment] || 0) + 1;
      const key = `${cell.block}_${cell.treatment}`;
      if (blockCheck[key]) {
        hasDuplicateInBlock = true;
      }
      blockCheck[key] = true;
    });

    const treatmentNumbers = Object.keys(counts).map(Number).sort((a, b) => a - b);
    const repCounts = treatmentNumbers.map((t) => counts[t]);
    const firstRep = repCounts[0] || 0;
    const isBalanced = repCounts.every((r) => r === firstRep);

    return {
      treatmentNumbers,
      counts,
      isBalanced,
      expectedReps: firstRep,
      hasDuplicateInBlock,
    };
  }, [matrix]);

  // Abre modal para editar a parcela clicada
  const handleCellPress = (cell: PlotCell) => {
    setSelectedCell(cell);
    setEditTreatmentInput(cell.treatment.toString());
    setEditBlockInput(cell.block.toString());
    setShowCellModal(true);
  };

  // Salva alteração manual na célula
  const handleSaveCellEdit = () => {
    if (!selectedCell) return;
    const treatNum = parseInt(editTreatmentInput, 10) || 1;
    const blockNum = parseInt(editBlockInput, 10) || 1;

    setMatrix((prev) =>
      prev.map((c) =>
        c.row === selectedCell.row && c.col === selectedCell.col
          ? { ...c, treatment: treatNum, block: blockNum }
          : c
      )
    );
    setShowCellModal(false);
  };

  // Importar CSV colado
  const handleImportCsv = () => {
    try {
      const lines = csvText.trim().split('\n');
      const newCells: PlotCell[] = [];
      let maxR = 1;
      let maxC = 1;
      let pos = 1;

      lines.forEach((line) => {
        const parts = line.split(/[,;\t]/).map((p) => p.trim());
        if (parts.length >= 4) {
          const r = parseInt(parts[0], 10);
          const c = parseInt(parts[1], 10);
          const b = parseInt(parts[2], 10);
          const t = parseInt(parts[3], 10);
          if (!isNaN(r) && !isNaN(c) && !isNaN(b) && !isNaN(t)) {
            newCells.push({ row: r, col: c, position: pos++, block: b, treatment: t });
            if (r > maxR) maxR = r;
            if (c > maxC) maxC = c;
          }
        }
      });

      if (newCells.length > 0) {
        setRows(maxR);
        setCols(maxC);
        setMatrix(newCells);
        setShowCsvModal(false);
        setCsvText('');
        Alert.alert('Sucesso', `${newCells.length} parcelas importadas do CSV!`);
      } else {
        Alert.alert('Erro', 'Nenhuma linha válida encontrada. Use o formato: Linha,Coluna,Bloco,Tratamento');
      }
    } catch {
      Alert.alert('Erro', 'Falha ao processar texto do CSV.');
    }
  };

  // Avançar para a Etapa 3 (Dicionário de Tratamentos)
  const handleGoToStep3 = () => {
    if (!statsValidation.isBalanced) {
      Alert.alert(
        'Aviso de Balanceamento',
        'Os tratamentos não possuem o mesmo número de repetições. Deseja prosseguir mesmo assim?',
        [
          { text: 'Revisar Croqui', style: 'cancel' },
          { text: 'Prosseguir', onPress: () => setCurrentStep(3) },
        ]
      );
      return;
    }
    setCurrentStep(3);
  };

  // Adicionar novo nível de subestrato
  const handleAddLevel = (
    nameInput: string,
    typeInput: 'custom' | 'numeric',
    countInput: number = 2,
    prefixInput: string = '',
    customItemsStr: string = ''
  ) => {
    const trimmedName = nameInput.trim() || `Nível ${levels.length + 1}`;
    const newId = `lvl_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    let items: string[] = [];
    if (typeInput === 'numeric') {
      const p = prefixInput.trim() || trimmedName;
      items = Array.from({ length: Math.max(1, countInput) }, (_, i) => `${p} ${i + 1}`);
    } else {
      items = customItemsStr
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (items.length === 0) {
        items = [`${trimmedName} A`, `${trimmedName} B`];
      }
    }

    setLevels((prev) => [
      ...prev,
      {
        id: newId,
        name: trimmedName,
        type: typeInput,
        items,
        numericCount: typeInput === 'numeric' ? countInput : undefined,
        prefix: typeInput === 'numeric' ? prefixInput : undefined,
      },
    ]);

    setShowAddLevelModal(false);
    setNewLevelName('');
  };

  // Remover nível de estrato
  const handleRemoveLevel = (index: number) => {
    if (levels.length <= 1) {
      Alert.alert('Aviso', 'O ensaio precisa de pelo menos 1 nível de estrato.');
      return;
    }
    setLevels((prev) => prev.filter((_, i) => i !== index));
  };

  // Mover nível (reordenar hierarquia)
  const handleMoveLevel = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= levels.length) return;
    const updated = [...levels];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);
    setLevels(updated);
  };

  // Atualizar nome de um nível
  const handleUpdateLevelName = (index: number, text: string) => {
    const updated = [...levels];
    updated[index] = { ...updated[index], name: text };
    setLevels(updated);
  };

  // Alternar tipo do nível (custom <-> numeric)
  const handleToggleLevelType = (index: number) => {
    const lvl = levels[index];
    const updated = [...levels];
    if (lvl.type === 'custom') {
      const count = Math.max(1, lvl.items.length);
      const prefix = lvl.name;
      updated[index] = {
        ...lvl,
        type: 'numeric',
        prefix,
        numericCount: count,
        items: Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`),
      };
    } else {
      updated[index] = {
        ...lvl,
        type: 'custom',
        numericCount: undefined,
        prefix: undefined,
      };
    }
    setLevels(updated);
  };

  // Atualizar quantidade numérica de um nível
  const handleUpdateNumericCount = (index: number, count: number) => {
    const safeCount = Math.max(1, Math.min(20, count));
    const lvl = levels[index];
    const prefix = lvl.prefix || lvl.name;
    const items = Array.from({ length: safeCount }, (_, i) => `${prefix} ${i + 1}`);
    const updated = [...levels];
    updated[index] = {
      ...lvl,
      numericCount: safeCount,
      items,
    };
    setLevels(updated);
  };

  // Adicionar item individual a um estrato customizado
  const handleAddItemToLevel = (levelId: string) => {
    const text = activeItemInputs[levelId]?.trim();
    if (!text) return;

    setLevels((prev) =>
      prev.map((lvl) => {
        if (lvl.id === levelId) {
          if (lvl.items.includes(text)) {
            Alert.alert('Aviso', 'Este item já existe neste estrato.');
            return lvl;
          }
          return { ...lvl, items: [...lvl.items, text] };
        }
        return lvl;
      })
    );

    setActiveItemInputs((prev) => ({ ...prev, [levelId]: '' }));
  };

  // Remover item individual de um estrato customizado
  const handleRemoveItemFromLevel = (levelId: string, itemIndex: number) => {
    setLevels((prev) =>
      prev.map((lvl) => {
        if (lvl.id === levelId) {
          if (lvl.items.length <= 1) {
            Alert.alert('Aviso', 'Cada estrato precisa conter pelo menos 1 item.');
            return lvl;
          }
          return { ...lvl, items: lvl.items.filter((_, i) => i !== itemIndex) };
        }
        return lvl;
      })
    );
  };

  // Salvar ensaio completo no banco e iniciar
  const handleFinalizeExperiment = () => {
    if (!name.trim()) {
      Alert.alert('Erro', 'O ensaio precisa de um nome.');
      return;
    }

    try {
      const sanitizedName = name.trim().replace(/\s+/g, '_');
      const createdAt = new Date().toISOString();

      let expId = 0;

      db.withTransactionSync(() => {
        // 1. Cria Experimento com detecção dinâmica das colunas existentes
        const expCols = db.getAllSync<{ name: string }>('PRAGMA table_info(experiments)');
        const colNames = expCols.map((c) => c.name);
        const hasCreatedAt = colNames.includes('created_at');
        const hasDate = colNames.includes('date');

        let expQuery = '';
        let expParams: any[] = [];

        if (hasCreatedAt && hasDate) {
          expQuery = `INSERT INTO experiments (name, evaluator, crop, target, design, grid_rows, grid_cols, shutter_mode, date, created_at, status)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ongoing')`;
          expParams = [
            sanitizedName,
            evaluator.trim() || 'Avaliador',
            crop.trim() || 'Soja',
            target.trim() || 'Alvo',
            design,
            rows,
            cols,
            'auto',
            createdAt,
            createdAt,
          ];
        } else if (hasDate) {
          expQuery = `INSERT INTO experiments (name, evaluator, crop, target, design, grid_rows, grid_cols, shutter_mode, date, status)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ongoing')`;
          expParams = [
            sanitizedName,
            evaluator.trim() || 'Avaliador',
            crop.trim() || 'Soja',
            target.trim() || 'Alvo',
            design,
            rows,
            cols,
            'auto',
            createdAt,
          ];
        } else {
          expQuery = `INSERT INTO experiments (name, evaluator, crop, target, design, grid_rows, grid_cols, shutter_mode, created_at, status)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ongoing')`;
          expParams = [
            sanitizedName,
            evaluator.trim() || 'Avaliador',
            crop.trim() || 'Soja',
            target.trim() || 'Alvo',
            design,
            rows,
            cols,
            'auto',
            createdAt,
          ];
        }

        const expResult = db.runSync(expQuery, ...expParams);
        expId = expResult.lastInsertRowId;

        // 2. Salva Dicionário de Tratamentos
        statsValidation.treatmentNumbers.forEach((tNum) => {
          const desc = treatmentDescriptions[tNum]?.trim() || `Tratamento ${tNum}`;
          db.runSync(
            `INSERT INTO treatments (experiment_id, treatment_number, description)
             VALUES (?, ?, ?)`,
            expId,
            tNum,
            desc
          );
        });

        // 3. Salva Configuração de Estratificação Multi-Nível
        const primaryLevel = levels[0];
        const secondLevel = levels[1];
        const hasLeafSurface = levels.some((l) =>
          /(face|superf[ií]cie)/i.test(l.name)
        );

        const stratCols = db.getAllSync<{ name: string }>('PRAGMA table_info(stratifications)');
        const hasHierarchy = stratCols.map((c) => c.name).includes('hierarchy_json');

        if (hasHierarchy) {
          db.runSync(
            `INSERT INTO stratifications (experiment_id, level_name, levels_json, sublevel_name, samples_per_level, include_leaf_surface, hierarchy_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            expId,
            primaryLevel?.name || 'Nível 1',
            JSON.stringify(primaryLevel?.items || []),
            secondLevel?.name || 'Subamostra',
            secondLevel?.items.length || 1,
            hasLeafSurface ? 1 : 0,
            JSON.stringify(levels)
          );
        } else {
          db.runSync(
            `INSERT INTO stratifications (experiment_id, level_name, levels_json, sublevel_name, samples_per_level, include_leaf_surface)
             VALUES (?, ?, ?, ?, ?, ?)`,
            expId,
            primaryLevel?.name || 'Nível 1',
            JSON.stringify(primaryLevel?.items || []),
            secondLevel?.name || 'Subamostra',
            secondLevel?.items.length || 1,
            hasLeafSurface ? 1 : 0
          );
        }

        // 4. Salva Parcelas do Croqui Matricial
        matrix.forEach((cell) => {
          const tDesc = treatmentDescriptions[cell.treatment]?.trim() || `Tratamento ${cell.treatment}`;
          db.runSync(
            `INSERT INTO plots (experiment_id, block_number, treatment_number, treatment_name, grid_row, grid_col, position, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'empty')`,
            expId,
            cell.block,
            cell.treatment,
            tDesc,
            cell.row,
            cell.col,
            cell.position
          );
        });
      });

      // Atualiza estado global e redireciona para a grade de parcelas
      startExperiment(expId, sanitizedName);
      navigation.replace('PlotGrid');
    } catch (error: any) {
      console.error('Falha ao criar ensaio:', error);
      Alert.alert(
        'Falha ao Salvar Ensaio',
        `Não foi possível gravar o ensaio:\n\n${error?.message || String(error)}`
      );
    }
  };

  const totalAvaliacoesEstimadas = useMemo(() => {
    const totalPlots = matrix.length;
    const perPlot = levels.reduce((acc, lvl) => acc * Math.max(1, lvl.items.length), 1);
    return totalPlots * perPlot;
  }, [matrix, levels]);

  // Lista dos blocos únicos para o modal de configuração de blocos
  const uniqueBlocks = useMemo(() => {
    const bSet = new Set<number>();
    matrix.forEach((c) => bSet.add(c.block));
    return Array.from(bSet).sort((a, b) => a - b);
  }, [matrix]);

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            if (currentStep > 1) {
              setCurrentStep((currentStep - 1) as 1 | 2 | 3 | 4);
            } else {
              navigation.goBack();
            }
          }}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color={theme.colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Novo Ensaio de Campo</Text>
      </View>

      {/* Indicador de Etapas */}
      <View style={styles.stepIndicator}>
        {[1, 2, 3, 4].map((step) => (
          <View key={step} style={styles.stepItem}>
            <View
              style={[
                styles.stepCircle,
                currentStep === step && styles.stepCircleActive,
                currentStep > step && styles.stepCircleDone,
              ]}
            >
              <Text
                style={[
                  styles.stepNumber,
                  (currentStep === step || currentStep > step) && styles.stepNumberActive,
                ]}
              >
                {step}
              </Text>
            </View>
            <Text style={styles.stepLabel}>
              {step === 1 && 'Identificação'}
              {step === 2 && 'Croqui & Blocos'}
              {step === 3 && 'Tratamentos'}
              {step === 4 && 'Estratificação'}
            </Text>
          </View>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* ==================== ETAPA 1 ==================== */}
        {currentStep === 1 && (
          <View>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Identificação do Ensaio</Text>
              <Text style={styles.helperText}>
                O nome será usado para nomear os arquivos de severidade e o pacote de dados sem caracteres especiais.
              </Text>

              <Text style={styles.label}>Nome do Ensaio *</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Soja_Safra_2026_Fungicidas"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
              />

              <Text style={styles.label}>Nome do Avaliador *</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: João da Silva"
                value={evaluator}
                onChangeText={setEvaluator}
              />

              <View style={styles.row}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Cultura</Text>
                  <TextInput style={styles.input} value={crop} onChangeText={setCrop} />
                </View>
                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.label}>Alvo Biológico</Text>
                  <TextInput style={styles.input} value={target} onChangeText={setTarget} />
                </View>
              </View>

              <Text style={styles.label}>Delineamento Experimental</Text>
              <View style={styles.segmentedControl}>
                <TouchableOpacity
                  style={[styles.segmentBtn, design === 'DBC' && styles.segmentBtnActive]}
                  onPress={() => {
                    setDesign('DBC');
                    setMatrix(generateInitialMatrix(rows, cols, 'DBC'));
                  }}
                >
                  <Text style={[styles.segmentText, design === 'DBC' && styles.segmentTextActive]}>
                    DBC (Blocos Casualizados)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.segmentBtn, design === 'DIC' && styles.segmentBtnActive]}
                  onPress={() => {
                    setDesign('DIC');
                    setMatrix(generateInitialMatrix(rows, cols, 'DIC'));
                  }}
                >
                  <Text style={[styles.segmentText, design === 'DIC' && styles.segmentTextActive]}>
                    DIC (Inteiramente Casual)
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              style={styles.primaryButton}
              onPress={() => {
                if (!name.trim()) {
                  Alert.alert('Atenção', 'Informe o nome do ensaio.');
                  return;
                }
                if (!evaluator.trim()) {
                  Alert.alert('Atenção', 'Informe o nome do avaliador.');
                  return;
                }
                setCurrentStep(2);
              }}
            >
              <Text style={styles.primaryButtonText}>Avançar para o Croqui</Text>
              <Ionicons name="arrow-forward" size={20} color={theme.colors.card} />
            </TouchableOpacity>
          </View>
        )}

        {/* ==================== ETAPA 2 ==================== */}
        {currentStep === 2 && (
          <View>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Dimensões & Aleatorização dos Blocos</Text>
              <View style={styles.row}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.label}>Linhas (Blocos)</Text>
                  <View style={styles.counterRow}>
                    <TouchableOpacity
                      onPress={() => handleUpdateDimensions(Math.max(1, rows - 1), cols)}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="remove" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                    <Text style={styles.counterVal}>{rows}</Text>
                    <TouchableOpacity
                      onPress={() => handleUpdateDimensions(rows + 1, cols)}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="add" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={{ flex: 1, marginLeft: 8 }}>
                  <Text style={styles.label}>Colunas (Tratamentos)</Text>
                  <View style={styles.counterRow}>
                    <TouchableOpacity
                      onPress={() => handleUpdateDimensions(rows, Math.max(1, cols - 1))}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="remove" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                    <Text style={styles.counterVal}>{cols}</Text>
                    <TouchableOpacity
                      onPress={() => handleUpdateDimensions(rows, cols + 1)}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="add" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Botões de Ação para Aleatorização */}
              <View style={styles.actionButtonsGrid}>
                <TouchableOpacity
                  style={styles.randomizeButton}
                  onPress={handleRandomizeAllBlocks}
                >
                  <Ionicons name="dice-outline" size={18} color="#FFF" />
                  <Text style={styles.randomizeButtonText}>Aleatorizar Blocos</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.actionOutlineBtn}
                  onPress={() => setShowBlockSequenceModal(true)}
                >
                  <Ionicons name="list-outline" size={18} color={theme.colors.primary} />
                  <Text style={styles.actionOutlineBtnText}>Ordem dos Blocos</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.actionOutlineBtn}
                  onPress={() => setShowCsvModal(true)}
                >
                  <Ionicons name="document-text-outline" size={18} color={theme.colors.primary} />
                  <Text style={styles.actionOutlineBtnText}>Importar CSV</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Validador Estatístico em Tempo Real */}
            <View
              style={[
                styles.validationBanner,
                {
                  backgroundColor: statsValidation.isBalanced ? '#DCFCE7' : '#FEF3C7',
                  borderColor: statsValidation.isBalanced ? theme.colors.success : theme.colors.warning,
                },
              ]}
            >
              <Ionicons
                name={statsValidation.isBalanced ? 'checkmark-circle' : 'alert-circle'}
                size={22}
                color={statsValidation.isBalanced ? theme.colors.success : theme.colors.warning}
              />
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={styles.validationTitle}>
                  {statsValidation.isBalanced
                    ? `Croqui Balanceado (${statsValidation.treatmentNumbers.length} Tratamentos, ${statsValidation.expectedReps} repetições)`
                    : 'Atenção: Matriz com repetições desiguais'}
                </Text>
                <Text style={styles.validationSubtitle}>
                  {statsValidation.hasDuplicateInBlock
                    ? '⚠️ Há tratamentos repetidos no mesmo bloco. Ajuste a ordem.'
                    : 'Toque em qualquer parcela para editar individualmente.'}
                </Text>
              </View>
            </View>

            {/* Grade Matricial Interativa */}
            <Text style={[styles.label, { marginTop: 12, marginBottom: 8 }]}>
              Visualização Espacial das Parcelas ({matrix.length} parcelas)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={styles.gridMatrix}>
                {Array.from({ length: rows }, (_, rIdx) => rIdx + 1).map((r) => (
                  <View key={`row_${r}`} style={styles.gridMatrixRow}>
                    {Array.from({ length: cols }, (_, cIdx) => cIdx + 1).map((c) => {
                      const cell = matrix.find((item) => item.row === r && item.col === c);
                      if (!cell) return null;
                      return (
                        <TouchableOpacity
                          key={`cell_${r}_${c}`}
                          style={styles.matrixCell}
                          onPress={() => handleCellPress(cell)}
                        >
                          <Text style={styles.cellPos}>#{cell.position}</Text>
                          <Text style={styles.cellTreat}>T{cell.treatment}</Text>
                          <Text style={styles.cellBlock}>B{cell.block}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>

            <TouchableOpacity style={[styles.primaryButton, { marginTop: 24 }]} onPress={handleGoToStep3}>
              <Text style={styles.primaryButtonText}>Avançar para Tratamentos</Text>
              <Ionicons name="arrow-forward" size={20} color={theme.colors.card} />
            </TouchableOpacity>
          </View>
        )}

        {/* ==================== ETAPA 3 ==================== */}
        {currentStep === 3 && (
          <View>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Significado dos Tratamentos</Text>
              <Text style={styles.helperText}>
                O app identificou {statsValidation.treatmentNumbers.length} tratamentos no croqui. Preencha
                o nome agronômico, produto ou dose de cada um:
              </Text>

              {statsValidation.treatmentNumbers.map((tNum) => (
                <View key={tNum} style={styles.treatmentItemRow}>
                  <View style={styles.treatmentBadge}>
                    <Text style={styles.treatmentBadgeText}>T{tNum}</Text>
                  </View>
                  <TextInput
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                    placeholder={tNum === 1 ? 'Ex: Testemunha' : `Ex: Fungicida ${tNum} (0.5 L/ha)`}
                    value={treatmentDescriptions[tNum] || ''}
                    onChangeText={(val) =>
                      setTreatmentDescriptions((prev) => ({ ...prev, [tNum]: val }))
                    }
                  />
                </View>
              ))}
            </View>

            <TouchableOpacity style={styles.primaryButton} onPress={() => setCurrentStep(4)}>
              <Text style={styles.primaryButtonText}>Avançar para Amostragem</Text>
              <Ionicons name="arrow-forward" size={20} color={theme.colors.card} />
            </TouchableOpacity>
          </View>
        )}

        {/* ==================== ETAPA 4 ==================== */}
        {currentStep === 4 && (
          <View>
            {/* Header da Etapa */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.sectionTitle}>Estratificação Hierárquica</Text>
                <TouchableOpacity
                  style={styles.presetButton}
                  onPress={() => setShowPresetsModal(true)}
                >
                  <Ionicons name="sparkles-outline" size={16} color={theme.colors.primary} />
                  <Text style={styles.presetButtonText}>Modelos Prontos</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.helperText}>
                Adicione subestratos (ex: Parcela › Planta › Terço › Folha › Face) com caixinhas aninhadas visíveis em tempo real.
              </Text>
            </View>

            {/* DIAGRAMA ILUSTRATIVO EM TEMPO REAL DAS CAIXINHAS ANINHADAS */}
            <NestedStratificationDiagram
              levels={levels}
              totalPlots={matrix.length}
              plotLabel={`Parcela (#1 até #${matrix.length})`}
            />

            {/* Lista dos Níveis de Estrato Configurados */}
            <View style={{ marginVertical: 8 }}>
              <Text style={[styles.label, { marginBottom: 10, fontSize: 14 }]}>
                Níveis de Subdivisão da Amostra ({levels.length} níveis ativos)
              </Text>

              {levels.map((lvl, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === levels.length - 1;

                return (
                  <View key={lvl.id} style={styles.levelCard}>
                    {/* Linha Superior do Card do Nível */}
                    <View style={styles.levelCardHeader}>
                      <View style={styles.levelBadge}>
                        <Text style={styles.levelBadgeText}>Nível {idx + 1}</Text>
                      </View>

                      <TextInput
                        style={styles.levelNameInput}
                        value={lvl.name}
                        onChangeText={(text) => handleUpdateLevelName(idx, text)}
                        placeholder="Nome do Nível (ex: Terço, Folha)"
                      />

                      <View style={styles.levelHeaderActions}>
                        <TouchableOpacity
                          style={[styles.levelActionIconBtn, isFirst && { opacity: 0.3 }]}
                          onPress={() => handleMoveLevel(idx, 'up')}
                          disabled={isFirst}
                        >
                          <Ionicons name="chevron-up" size={18} color={theme.colors.textPrimary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.levelActionIconBtn, isLast && { opacity: 0.3 }]}
                          onPress={() => handleMoveLevel(idx, 'down')}
                          disabled={isLast}
                        >
                          <Ionicons name="chevron-down" size={18} color={theme.colors.textPrimary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.levelActionIconBtn, levels.length <= 1 && { opacity: 0.3 }]}
                          onPress={() => handleRemoveLevel(idx)}
                          disabled={levels.length <= 1}
                        >
                          <Ionicons name="trash-outline" size={18} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                    </View>

                    {/* Alternador de Tipo: Custom vs Numérico */}
                    <View style={styles.levelTypeRow}>
                      <TouchableOpacity
                        style={[styles.levelTypeBtn, lvl.type === 'custom' && styles.levelTypeBtnActive]}
                        onPress={() => lvl.type !== 'custom' && handleToggleLevelType(idx)}
                      >
                        <Text
                          style={[
                            styles.levelTypeBtnText,
                            lvl.type === 'custom' && styles.levelTypeBtnTextActive,
                          ]}
                        >
                          Lista de Nomes (ex: Baixeiro, Superior)
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.levelTypeBtn, lvl.type === 'numeric' && styles.levelTypeBtnActive]}
                        onPress={() => lvl.type !== 'numeric' && handleToggleLevelType(idx)}
                      >
                        <Text
                          style={[
                            styles.levelTypeBtnText,
                            lvl.type === 'numeric' && styles.levelTypeBtnTextActive,
                          ]}
                        >
                          Quantidade (ex: 1, 2, 3...)
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Conteúdo específico conforme o tipo */}
                    {lvl.type === 'numeric' ? (
                      <View style={styles.counterRowBox}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.label}>Prefixo do Nome</Text>
                          <TextInput
                            style={[styles.input, { marginBottom: 0, paddingVertical: 6 }]}
                            value={lvl.prefix || lvl.name}
                            onChangeText={(text) => {
                              const updated = [...levels];
                              const prefix = text;
                              const count = lvl.numericCount || lvl.items.length;
                              updated[idx] = {
                                ...lvl,
                                prefix,
                                items: Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`),
                              };
                              setLevels(updated);
                            }}
                            placeholder="Ex: Folha"
                          />
                        </View>

                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.label}>Quantidade</Text>
                          <View style={styles.counterRow}>
                            <TouchableOpacity
                              onPress={() =>
                                handleUpdateNumericCount(idx, (lvl.numericCount || lvl.items.length) - 1)
                              }
                              style={styles.miniBtn}
                            >
                              <Ionicons name="remove" size={18} color={theme.colors.primary} />
                            </TouchableOpacity>
                            <Text style={styles.counterVal}>
                              {lvl.numericCount || lvl.items.length}
                            </Text>
                            <TouchableOpacity
                              onPress={() =>
                                handleUpdateNumericCount(idx, (lvl.numericCount || lvl.items.length) + 1)
                              }
                              style={styles.miniBtn}
                            >
                              <Ionicons name="add" size={18} color={theme.colors.primary} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    ) : (
                      <View>
                        <View style={styles.tagContainer}>
                          {lvl.items.map((it, itemIdx) => (
                            <View key={itemIdx} style={styles.tag}>
                              <Text style={styles.tagText}>{it}</Text>
                              <TouchableOpacity
                                onPress={() => handleRemoveItemFromLevel(lvl.id, itemIdx)}
                                style={styles.tagRemove}
                              >
                                <Ionicons name="close-circle" size={16} color={theme.colors.primary} />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </View>

                        <View style={styles.addTagRow}>
                          <TextInput
                            style={[styles.input, { flex: 1, marginBottom: 0, marginRight: 8, paddingVertical: 6 }]}
                            placeholder={`Adicionar a ${lvl.name}...`}
                            value={activeItemInputs[lvl.id] || ''}
                            onChangeText={(val) =>
                              setActiveItemInputs((prev) => ({ ...prev, [lvl.id]: val }))
                            }
                            onSubmitEditing={() => handleAddItemToLevel(lvl.id)}
                          />
                          <TouchableOpacity
                            style={styles.addTagBtn}
                            onPress={() => handleAddItemToLevel(lvl.id)}
                          >
                            <Ionicons name="add" size={20} color={theme.colors.card} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}

              {/* Botão para Adicionar Novo Subestrato */}
              <TouchableOpacity
                style={styles.addLevelMainButton}
                onPress={() => {
                  setNewLevelName('');
                  setNewLevelType('custom');
                  setShowAddLevelModal(true);
                }}
              >
                <Ionicons name="add-circle" size={22} color="#166534" />
                <Text style={styles.addLevelMainButtonText}>
                  + Adicionar Subestrato (Nível {levels.length + 1})
                </Text>
              </TouchableOpacity>
            </View>

            {/* Resumo Final */}
            <View style={styles.summaryCard}>
              <Ionicons name="analytics-outline" size={28} color={theme.colors.primary} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.summaryTitle}>Resumo do Ensaio</Text>
                <Text style={styles.summaryDesc}>
                  • {matrix.length} Parcelas ({rows}x{cols}){'\n'}• {statsValidation.treatmentNumbers.length} Tratamentos{'\n'}• Estrutura: {levels.map((l) => `${l.name} (${l.items.length})`).join(' › ')}{'\n'}• Estimativa total: {totalAvaliacoesEstimadas} avaliações visuais
                </Text>
              </View>
            </View>

            <TouchableOpacity style={styles.primaryButton} onPress={handleFinalizeExperiment}>
              <Text style={styles.primaryButtonText}>Criar e Iniciar Ensaio</Text>
              <Ionicons name="checkmark-done" size={22} color={theme.colors.card} />
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Modal: Configurar Sequência / Ordem dos Blocos */}
      <Modal visible={showBlockSequenceModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Ordem dos Tratamentos por Bloco</Text>
              <TouchableOpacity onPress={() => setShowBlockSequenceModal(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              Verifique e ajuste a sequência dos tratamentos em cada bloco conforme seu croqui de campo:
            </Text>

            <ScrollView style={{ maxHeight: 380, marginTop: 10 }}>
              {uniqueBlocks.map((bNum) => {
                const blockCells = matrix
                  .filter((c) => c.block === bNum)
                  .sort((a, b) => a.col - b.col);

                return (
                  <View key={`b_card_${bNum}`} style={styles.blockRowCard}>
                    <View style={styles.blockRowHeader}>
                      <Text style={styles.blockRowTitle}>Bloco {bNum}</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          style={styles.blockActionMiniBtn}
                          onPress={() => handleRandomizeSingleBlock(bNum)}
                        >
                          <Ionicons name="dice-outline" size={14} color={theme.colors.primary} />
                          <Text style={styles.blockActionMiniText}>Sortear</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.blockActionMiniBtn}
                          onPress={() => handleOpenBlockSequenceEditor(bNum)}
                        >
                          <Ionicons name="pencil-outline" size={14} color={theme.colors.primary} />
                          <Text style={styles.blockActionMiniText}>Digitar</Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    {/* Sequência de Chips */}
                    <View style={styles.chipsRow}>
                      {blockCells.map((cell) => (
                        <View key={`cell_chip_${cell.position}`} style={styles.treatChip}>
                          <Text style={styles.treatChipText}>T{cell.treatment}</Text>
                        </View>
                      ))}
                    </View>

                    {/* Editor de Sequência Aberto para este Bloco */}
                    {editingBlockIndex === bNum && (
                      <View style={styles.inlineEditorBox}>
                        <Text style={styles.inlineEditorLabel}>
                          Digite os números separados por vírgula (ex: 3, 1, 5, 2, 4):
                        </Text>
                        <TextInput
                          style={styles.inlineInput}
                          value={blockSequenceText}
                          onChangeText={setBlockSequenceText}
                          placeholder="3, 1, 5, 2, 4"
                          keyboardType="numbers-and-punctuation"
                          autoFocus
                        />
                        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                          <TouchableOpacity
                            style={styles.miniCancelBtn}
                            onPress={() => setEditingBlockIndex(null)}
                          >
                            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Cancelar</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.miniSaveBtn}
                            onPress={handleSaveBlockSequence}
                          >
                            <Text style={{ fontSize: 12, color: '#FFF', fontWeight: 'bold' }}>Aplicar</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: theme.colors.primary }]}
                onPress={() => setShowBlockSequenceModal(false)}
              >
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Concluir</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Edição de Parcela Individual */}
      <Modal visible={showCellModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Editar Parcela #{selectedCell?.position} (Linha {selectedCell?.row}, Col {selectedCell?.col})
            </Text>

            <Text style={styles.label}>Número do Tratamento</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={editTreatmentInput}
              onChangeText={setEditTreatmentInput}
            />

            <Text style={styles.label}>Número do Bloco</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={editBlockInput}
              onChangeText={setEditBlockInput}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#E2E8F0' }]}
                onPress={() => setShowCellModal(false)}
              >
                <Text style={{ color: theme.colors.textPrimary, fontWeight: 'bold' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: theme.colors.primary }]}
                onPress={handleSaveCellEdit}
              >
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Salvar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Importar CSV */}
      <Modal visible={showCsvModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '80%' }]}>
            <Text style={styles.modalTitle}>Importar Croqui via CSV</Text>
            <Text style={styles.helperText}>
              Cole as linhas da sua planilha no formato:{'\n'}
              <Text style={{ fontWeight: 'bold' }}>Linha, Coluna, Bloco, Tratamento</Text>
            </Text>

            <TextInput
              style={[styles.input, styles.csvInput]}
              multiline
              numberOfLines={8}
              placeholder={'1, 1, 1, 3\n1, 2, 1, 1\n1, 3, 1, 2\n2, 1, 2, 2...'}
              value={csvText}
              onChangeText={setCsvText}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#E2E8F0' }]}
                onPress={() => setShowCsvModal(false)}
              >
                <Text style={{ color: theme.colors.textPrimary, fontWeight: 'bold' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: theme.colors.primary }]}
                onPress={handleImportCsv}
              >
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Carregar CSV</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Adicionar Novo Subestrato / Nível */}
      <Modal visible={showAddLevelModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Adicionar Novo Subestrato</Text>
              <TouchableOpacity onPress={() => setShowAddLevelModal(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              Este estrato será subdividido dentro do nível anterior (Nível {levels.length + 1}).
            </Text>

            {/* Sugestões Rápidas de Estrato Agronômico */}
            <Text style={[styles.label, { marginTop: 10 }]}>Sugestões Frequentes:</Text>
            <View style={styles.quickPresetTagRow}>
              {[
                { name: 'Planta', type: 'numeric' as const, count: 2, prefix: 'Planta' },
                { name: 'Terço da Planta', type: 'custom' as const, items: 'Baixeiro, Médio, Superior' },
                { name: 'Folha', type: 'numeric' as const, count: 3, prefix: 'Folha' },
                { name: 'Face Foliar', type: 'custom' as const, items: 'Adaxial, Abaxial' },
                { name: 'Ramo', type: 'numeric' as const, count: 2, prefix: 'Ramo' },
                { name: 'Subparcela', type: 'custom' as const, items: 'Subparcela A, Subparcela B' },
              ].map((sug, sIdx) => (
                <TouchableOpacity
                  key={sIdx}
                  style={styles.quickPresetTag}
                  onPress={() => {
                    setNewLevelName(sug.name);
                    setNewLevelType(sug.type);
                    if (sug.type === 'numeric') {
                      setNewLevelCount(sug.count);
                      setNewLevelPrefix(sug.prefix);
                    } else {
                      setNewLevelCustomItems(sug.items);
                    }
                  }}
                >
                  <Text style={styles.quickPresetTagText}>+ {sug.name}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Nome do Nível / Subestrato</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Terço, Planta, Folha, Face"
              value={newLevelName}
              onChangeText={setNewLevelName}
            />

            <Text style={styles.label}>Formato de Amostragem</Text>
            <View style={styles.levelTypeRow}>
              <TouchableOpacity
                style={[styles.levelTypeBtn, newLevelType === 'custom' && styles.levelTypeBtnActive]}
                onPress={() => setNewLevelType('custom')}
              >
                <Text
                  style={[
                    styles.levelTypeBtnText,
                    newLevelType === 'custom' && styles.levelTypeBtnTextActive,
                  ]}
                >
                  Nomes Fixos
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.levelTypeBtn, newLevelType === 'numeric' && styles.levelTypeBtnActive]}
                onPress={() => setNewLevelType('numeric')}
              >
                <Text
                  style={[
                    styles.levelTypeBtnText,
                    newLevelType === 'numeric' && styles.levelTypeBtnTextActive,
                  ]}
                >
                  Contagem (1..N)
                </Text>
              </TouchableOpacity>
            </View>

            {newLevelType === 'custom' ? (
              <View>
                <Text style={styles.label}>Itens (separados por vírgula)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: Superior, Médio, Inferior"
                  value={newLevelCustomItems}
                  onChangeText={setNewLevelCustomItems}
                />
              </View>
            ) : (
              <View>
                <Text style={styles.label}>Prefixo do Nome</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: Folha, Planta"
                  value={newLevelPrefix}
                  onChangeText={setNewLevelPrefix}
                />

                <View style={styles.counterRowBox}>
                  <Text style={styles.label}>Quantidade de Itens</Text>
                  <View style={styles.counterRow}>
                    <TouchableOpacity
                      onPress={() => setNewLevelCount(Math.max(1, newLevelCount - 1))}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="remove" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                    <Text style={styles.counterVal}>{newLevelCount}</Text>
                    <TouchableOpacity
                      onPress={() => setNewLevelCount(newLevelCount + 1)}
                      style={styles.miniBtn}
                    >
                      <Ionicons name="add" size={18} color={theme.colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#E2E8F0' }]}
                onPress={() => setShowAddLevelModal(false)}
              >
                <Text style={{ color: theme.colors.textPrimary, fontWeight: 'bold' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: theme.colors.primary }]}
                onPress={() =>
                  handleAddLevel(
                    newLevelName,
                    newLevelType,
                    newLevelCount,
                    newLevelPrefix,
                    newLevelCustomItems
                  )
                }
              >
                <Text style={{ color: '#FFF', fontWeight: 'bold' }}>Adicionar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Modelos Agronômicos Prontos (Presets) */}
      <Modal visible={showPresetsModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Modelos Agronômicos Prontos</Text>
              <TouchableOpacity onPress={() => setShowPresetsModal(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              Selecione uma estrutura padrão de estratificação agronômica:
            </Text>

            <ScrollView style={{ marginTop: 10, maxHeight: 380 }}>
              {STRATIFICATION_PRESETS.map((preset) => (
                <TouchableOpacity
                  key={preset.id}
                  style={styles.presetCardItem}
                  onPress={() => {
                    setLevels(preset.levels);
                    setShowPresetsModal(false);
                  }}
                >
                  <View style={styles.presetCardTitleRow}>
                    <Ionicons name={preset.icon as any} size={20} color={theme.colors.primary} />
                    <Text style={styles.presetCardTitle}>{preset.title}</Text>
                  </View>
                  <Text style={styles.presetCardDesc}>{preset.description}</Text>
                  <View style={styles.presetChipsRow}>
                    {preset.levels.map((l, lIdx) => (
                      <View key={lIdx} style={styles.presetChip}>
                        <Text style={styles.presetChipText}>
                          N{lIdx + 1}: {l.name} ({l.items.length})
                        </Text>
                      </View>
                    ))}
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#E2E8F0' }]}
                onPress={() => setShowPresetsModal(false)}
              >
                <Text style={{ color: theme.colors.textPrimary, fontWeight: 'bold' }}>Fechar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backButton: {
    padding: theme.spacing.xs,
    marginRight: theme.spacing.sm,
  },
  headerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: theme.colors.primary,
  },
  stepIndicator: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: theme.colors.card,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  stepItem: {
    alignItems: 'center',
    flex: 1,
  },
  stepCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  stepCircleActive: {
    backgroundColor: theme.colors.primary,
  },
  stepCircleDone: {
    backgroundColor: theme.colors.success,
  },
  stepNumber: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: 'bold',
  },
  stepNumberActive: {
    color: '#FFF',
  },
  stepLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  scrollContent: {
    padding: theme.spacing.md,
  },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  sectionTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 15,
    color: theme.colors.primary,
    marginBottom: 4,
  },
  helperText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.md,
    lineHeight: 16,
  },
  label: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textPrimary,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.input,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: theme.typography.fontFamily.body,
    color: theme.colors.textPrimary,
    backgroundColor: '#FFF',
    marginBottom: theme.spacing.md,
  },
  row: {
    flexDirection: 'row',
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: theme.borderRadius.input,
    padding: 3,
    marginBottom: theme.spacing.md,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  segmentBtnActive: {
    backgroundColor: theme.colors.primary,
  },
  segmentText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: '#FFF',
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.input,
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginBottom: theme.spacing.md,
  },
  counterRowBox: {
    marginTop: 6,
    marginBottom: 6,
  },
  miniBtn: {
    padding: 6,
  },
  counterVal: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    fontWeight: 'bold',
    color: theme.colors.primary,
  },
  actionButtonsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  randomizeButton: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primary,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.input,
    gap: 6,
  },
  randomizeButtonText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
  },
  actionOutlineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.input,
    gap: 4,
    backgroundColor: '#FFF',
  },
  actionOutlineBtnText: {
    color: theme.colors.primary,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: '600',
  },
  validationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.card,
    borderWidth: 1,
    marginBottom: theme.spacing.md,
  },
  validationTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  validationSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  gridMatrix: {
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: theme.borderRadius.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  gridMatrixRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  matrixCell: {
    width: 64,
    height: 64,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    marginRight: 6,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cellPos: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fontFamily.body,
  },
  cellTreat: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 14,
    fontWeight: 'bold',
    color: theme.colors.primary,
  },
  cellBlock: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fontFamily.body,
  },
  treatmentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  treatmentBadge: {
    backgroundColor: theme.colors.primary,
    width: 38,
    height: 38,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  treatmentBadgeText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    fontWeight: 'bold',
  },
  tagContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 10,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0E7FF',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 8,
  },
  tagText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.primary,
    fontWeight: '600',
  },
  tagRemove: {
    marginLeft: 6,
  },
  addTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  addTagBtn: {
    backgroundColor: theme.colors.primary,
    padding: 10,
    borderRadius: theme.borderRadius.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0E7FF',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.card,
    marginBottom: theme.spacing.lg,
  },
  summaryTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 14,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  summaryDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.primary,
    marginTop: 4,
    lineHeight: 18,
  },
  primaryButton: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.input,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  primaryButtonText: {
    fontFamily: theme.typography.fontFamily.body,
    color: theme.colors.card,
    fontSize: 15,
    fontWeight: 'bold',
    marginRight: theme.spacing.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  modalCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.lg,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
  },
  csvInput: {
    height: 120,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: theme.spacing.md,
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: theme.borderRadius.input,
    marginLeft: 10,
  },

  // Estilos do Modal de Ordem dos Blocos
  blockRowCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  blockRowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  blockRowTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: theme.colors.textPrimary,
    fontWeight: 'bold',
  },
  blockActionMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    gap: 4,
  },
  blockActionMiniText: {
    fontSize: 11,
    color: theme.colors.primary,
    fontWeight: '600',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  treatChip: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  treatChipText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 12,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  inlineEditorBox: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
  },
  inlineEditorLabel: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginBottom: 4,
  },
  inlineInput: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 13,
    color: theme.colors.textPrimary,
  },
  miniCancelBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  miniSaveBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 4,
  },

  // Estilos da Estratificação Multi-Nível
  presetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    gap: 6,
  },
  presetButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  levelCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  levelCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  levelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#DBEAFE',
  },
  levelBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E40AF',
  },
  levelNameInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    marginHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
    paddingVertical: 2,
  },
  levelHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  levelActionIconBtn: {
    padding: 4,
    borderRadius: 4,
  },
  levelTypeRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    padding: 3,
    marginBottom: 10,
  },
  levelTypeBtn: {
    flex: 1,
    paddingVertical: 5,
    alignItems: 'center',
    borderRadius: 6,
  },
  levelTypeBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  levelTypeBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  levelTypeBtnTextActive: {
    color: theme.colors.primary,
    fontWeight: '700',
  },
  addLevelMainButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 14,
    marginVertical: 12,
    gap: 8,
  },
  addLevelMainButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#166534',
  },
  presetCardItem: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    marginBottom: 10,
  },
  presetCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  presetCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  presetCardDesc: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 8,
  },
  presetChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  presetChip: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  presetChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  quickPresetTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: 8,
  },
  quickPresetTag: {
    backgroundColor: '#EEF2FF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  quickPresetTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.primary,
  },
});
