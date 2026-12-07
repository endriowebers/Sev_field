import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Dimensions,
  Modal,
  Share,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  CameraRef,
} from 'react-native-vision-camera';
import { theme } from '../theme';
import { db } from '../database';
import { useExperimentStore } from '../store/useExperimentStore';
import {
  analyzeLeafSeverity,
  DISEASE_PRESETS,
  DiseasePresetKey,
  HsvThresholds,
  LeafSeverityResult,
  SYNTHETIC_TEST_SCENARIOS,
  SyntheticScenario,
  generateSyntheticLeafBuffer,
  CellClass,
} from '../utils/leafSeverityAnalyzer';
import { syncExperimentPackageFiles } from '../utils/packageManager';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type ViewMode = 'split' | 'original' | 'mask';

interface RealCapturedBuffer {
  buffer: Uint8Array;
  width: number;
  height: number;
  pixelFormat: string;
  capturedAt: string;
}

export default function LeafAnalysisScreen({ navigation, route }: any) {
  const {
    currentExperimentId,
    currentExperimentName,
    hsvThresholds,
    setHsvThresholds,
  } = useExperimentStore();

  const [activeTab, setActiveTab] = useState<'bench' | 'experiment'>(
    route?.params?.initialTab === 'experiment' ? 'experiment' : 'bench'
  );

  // Câmera nativa para capturar folha real diretamente na bancada de calibração
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const benchCameraRef = useRef<CameraRef>(null);
  const [showLiveCameraModal, setShowLiveCameraModal] = useState(false);
  const [isCapturingBench, setIsCapturingBench] = useState(false);

  // Buffer de folha real capturada pelo usuário na bancada (se null, usa cenário sintético)
  const [realLeafBuffer, setRealLeafBuffer] = useState<RealCapturedBuffer | null>(null);

  // Estado da Bancada de Teste HSV
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    SYNTHETIC_TEST_SCENARIOS[2].id
  );
  const [boardTheme, setBoardTheme] = useState<'gray' | 'dark' | 'white'>('gray');
  const [selectedPresetKey, setSelectedPresetKey] = useState<DiseasePresetKey>(
    hsvThresholds?.presetKey || 'rust'
  );
  const [customThresholds, setCustomThresholds] = useState<HsvThresholds>(
    hsvThresholds || DISEASE_PRESETS.rust
  );
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [analysisResult, setAnalysisResult] = useState<LeafSeverityResult | null>(null);

  // Estado dos Resultados e Parcelas do Ensaio Ativo
  const [experimentCaptures, setExperimentCaptures] = useState<any[]>([]);
  const [experimentPlots, setExperimentPlots] = useState<any[]>([]);
  const [selectedPlotIdForSave, setSelectedPlotIdForSave] = useState<number | null>(null);

  const activeScenario: SyntheticScenario = useMemo(() => {
    return (
      SYNTHETIC_TEST_SCENARIOS.find((s) => s.id === selectedScenarioId) ||
      SYNTHETIC_TEST_SCENARIOS[2]
    );
  }, [selectedScenarioId]);

  // Recalcula a análise sempre que o buffer real, cenário sintético, fundo ou limiar HSV muda
  useEffect(() => {
    runBenchAnalysis();
  }, [realLeafBuffer, selectedScenarioId, boardTheme, customThresholds]);

  useEffect(() => {
    if (currentExperimentId) {
      loadExperimentData();
    }
  }, [activeTab, currentExperimentId]);

  const runBenchAnalysis = () => {
    if (realLeafBuffer) {
      const res = analyzeLeafSeverity(
        realLeafBuffer.buffer,
        realLeafBuffer.width,
        realLeafBuffer.height,
        realLeafBuffer.pixelFormat,
        customThresholds
      );
      setAnalysisResult(res);
      return;
    }

    const { buffer, width, height } = generateSyntheticLeafBuffer(
      activeScenario,
      boardTheme,
      270,
      360
    );
    const res = analyzeLeafSeverity(buffer, width, height, 'RGBA', customThresholds);
    setAnalysisResult(res);
  };

  // Captura um frame real da câmera nativa para calibrar e analisar a própria folha do usuário
  const handleCaptureRealLeafFromCamera = async () => {
    if (!benchCameraRef.current || isCapturingBench) return;
    setIsCapturingBench(true);

    try {
      const snapshot = await benchCameraRef.current.takeSnapshot();
      if (!snapshot) {
        Alert.alert('Aviso', 'Não foi possível capturar o frame da câmera.');
        return;
      }

      const snapW = snapshot.width || 1440;
      const snapH = snapshot.height || 2304;
      let targetW = 270;
      let targetH = 360;
      if (snapW <= snapH) {
        targetW = 270;
        targetH = Math.round(270 * (snapH / snapW));
      } else {
        targetH = 270;
        targetW = Math.round(270 * (snapW / snapH));
      }

      const resized = snapshot.resize(targetW, targetH);
      const raw = resized.toRawPixelData();
      const rawCopy = new Uint8Array(raw.buffer.slice(0));

      setRealLeafBuffer({
        buffer: rawCopy,
        width: raw.width,
        height: raw.height,
        pixelFormat: raw.pixelFormat,
        capturedAt: new Date().toLocaleTimeString(),
      });
      setShowLiveCameraModal(false);
    } catch (err) {
      console.error('Erro ao capturar folha real na bancada:', err);
      Alert.alert(
        'Erro na Captura',
        'Não foi possível obter os pixels da câmera. Verifique a permissão da câmera.'
      );
    } finally {
      setIsCapturingBench(false);
    }
  };

  const handleOpenLiveCamera = async () => {
    if (!hasPermission) {
      const granted = await requestPermission();
      if (!granted) {
        Alert.alert('Permissão Necessária', 'Autorize o uso da câmera para fotografar sua folha.');
        return;
      }
    }
    setShowLiveCameraModal(true);
  };

  const handleSelectPreset = (key: DiseasePresetKey) => {
    setSelectedPresetKey(key);
    const next = { ...DISEASE_PRESETS[key] };
    setCustomThresholds(next);
    setHsvThresholds(next);
  };

  const adjustThreshold = (
    field: 'healthyHueMin' | 'chlorosisHueMin' | 'minLeafSaturation',
    delta: number
  ) => {
    setSelectedPresetKey('custom');
    setCustomThresholds((prev) => {
      const nextVal = Math.max(2, Math.min(155, prev[field] + delta));
      const updated: HsvThresholds = {
        ...prev,
        presetKey: 'custom',
        name: 'Calibração Personalizada do Usuário',
        [field]: nextVal,
      };
      setHsvThresholds(updated);
      return updated;
    });
  };

  const loadExperimentData = () => {
    if (!currentExperimentId) return;
    try {
      const plots = db.getAllSync<any>(
        'SELECT id, position, block_number, treatment_number, treatment_name FROM plots WHERE experiment_id = ? ORDER BY position ASC',
        currentExperimentId
      );
      setExperimentPlots(plots);
      if (plots.length > 0 && !selectedPlotIdForSave) {
        setSelectedPlotIdForSave(plots[0].id);
      }

      const rows = db.getAllSync<any>(
        `SELECT 
          c.id,
          c.timestamp,
          c.level_value as estrato,
          c.sublevel_value as subamostra,
          c.leaf_surface as face_folha,
          c.strata_path,
          c.is_defoliated,
          c.metadata,
          p.position as parcela,
          p.block_number as bloco,
          p.treatment_number as tratamento_num,
          p.treatment_name as tratamento_desc
        FROM captures c
        JOIN plots p ON c.plot_id = p.id
        WHERE p.experiment_id = ?
        ORDER BY p.treatment_number ASC, p.block_number ASC, c.id DESC`,
        currentExperimentId
      );
      setExperimentCaptures(rows);
    } catch (err) {
      console.error('Erro ao carregar dados do ensaio:', err);
    }
  };

  // Salva a leitura (real ou bancada) na parcela escolhida do ensaio ativo
  const handleSaveToExperiment = () => {
    if (!currentExperimentId) {
      Alert.alert(
        'Nenhum Ensaio Ativo',
        'Crie ou selecione o seu experimento na tela inicial para registrar os dados.'
      );
      return;
    }
    if (!analysisResult) return;

    try {
      const targetPlot =
        experimentPlots.find((p) => p.id === selectedPlotIdForSave) || experimentPlots[0];

      if (!targetPlot) {
        Alert.alert('Aviso', 'O ensaio atual não possui parcelas cadastradas.');
        return;
      }

      const timestamp = new Date().toISOString();
      const sourceLabel = realLeafBuffer
        ? `Folha Real Câmera (${realLeafBuffer.capturedAt})`
        : `Simulação (${activeScenario.title.split('.')[1]?.trim() || 'Bancada'})`;

      const metadata = JSON.stringify({
        leveled: true,
        tilt_angle: 0,
        shutter_mode: 'manual',
        level_tolerance: 'optical',
        aruco_detected: analysisResult.arucoCount > 0,
        aruco_count: analysisResult.arucoCount,
        aruco_ids: analysisResult.arucoIds,
        optical_leveled: true,
        optical_tilt_degrees: 0,
        optical_score: 100,
        severity_pct: analysisResult.severityPct,
        healthy_pct: analysisResult.healthyPct,
        necrosis_pct: analysisResult.necrosisPct,
        chlorosis_pct: analysisResult.chlorosisPct,
        leaf_area_mm2: analysisResult.leafAreaMm2,
        leaf_area_cm2: analysisResult.leafAreaCm2,
        lesion_area_mm2: analysisResult.lesionAreaMm2,
        lesion_area_cm2: analysisResult.lesionAreaCm2,
        healthy_area_cm2: analysisResult.healthyAreaCm2,
        lesion_count_est: analysisResult.lesionCountEst,
        scale_mm_px: analysisResult.scaleMmPerPixel,
        disease_preset: customThresholds.name,
        is_real_camera_bench: !!realLeafBuffer,
      });

      db.runSync(
        `INSERT INTO captures (plot_id, file_path, timestamp, level_value, sublevel_value, leaf_surface, strata_path, strata_json, is_defoliated, metadata)
         VALUES (?, null, ?, ?, ?, ?, ?, ?, 0, ?)`,
        targetPlot.id,
        timestamp,
        'Médio',
        sourceLabel,
        'Adaxial',
        `Médio › ${sourceLabel} › Adaxial`,
        JSON.stringify({ Estrato: 'Médio', Amostra: sourceLabel }),
        metadata
      );

      db.runSync(
        "UPDATE plots SET status = 'partial' WHERE id = ? AND status = 'empty'",
        targetPlot.id
      );

      syncExperimentPackageFiles(currentExperimentId).catch(() => {});
      loadExperimentData();

      Alert.alert(
        'Amostra Salva no Ensaio! ✅',
        `Severidade: ${analysisResult.severityPct}% | Área Folha: ${analysisResult.leafAreaCm2} cm²\nRegistrada na Parcela #${targetPlot.position} (B${targetPlot.block_number} • T${targetPlot.treatment_number} - ${targetPlot.treatment_name}).`,
        [
          { text: 'Continuar Analisando', style: 'cancel' },
          {
            text: 'Ver Estatística do Ensaio',
            onPress: () => setActiveTab('experiment'),
          },
        ]
      );
    } catch (e) {
      console.error(e);
      Alert.alert('Erro', 'Não foi possível salvar a leitura no banco.');
    }
  };

  // Excluir uma leitura individual na aba de dados do ensaio
  const handleDeleteCapture = (captureId: number) => {
    Alert.alert(
      'Excluir Registro',
      'Deseja remover esta leitura de folha do ensaio?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => {
            try {
              db.runSync('DELETE FROM captures WHERE id = ?', captureId);
              if (currentExperimentId) {
                syncExperimentPackageFiles(currentExperimentId).catch(() => {});
              }
              loadExperimentData();
            } catch (e) {
              console.error(e);
            }
          },
        },
      ]
    );
  };

  // Estatísticas consolidadas por Tratamento (Média, Desvio Padrão e Controle de Abbott)
  const treatmentStats = useMemo(() => {
    const map: Record<
      number,
      {
        treatmentNum: number;
        treatmentName: string;
        severities: number[];
        defoliatedCount: number;
        sumLeafAreaCm2: number;
        sumLesionAreaCm2: number;
      }
    > = {};

    for (const c of experimentCaptures) {
      const tNum = c.tratamento_num || 1;
      if (!map[tNum]) {
        map[tNum] = {
          treatmentNum: tNum,
          treatmentName: c.tratamento_desc || `Tratamento ${tNum}`,
          severities: [],
          defoliatedCount: 0,
          sumLeafAreaCm2: 0,
          sumLesionAreaCm2: 0,
        };
      }

      if (c.is_defoliated === 1) {
        map[tNum].defoliatedCount++;
      } else {
        let meta: any = {};
        try {
          if (c.metadata) meta = JSON.parse(c.metadata);
        } catch {}

        const sev = typeof meta.severity_pct === 'number' ? meta.severity_pct : null;
        if (sev !== null) {
          map[tNum].severities.push(sev);
          map[tNum].sumLeafAreaCm2 += Number(meta.leaf_area_cm2 || 0);
          map[tNum].sumLesionAreaCm2 += Number(meta.lesion_area_cm2 || 0);
        }
      }
    }

    const rawList = Object.values(map).map((item) => {
      const n = item.severities.length;
      const sum = item.severities.reduce((acc, v) => acc + v, 0);
      const mean = n > 0 ? sum / n : 0;
      const variance =
        n > 1
          ? item.severities.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1)
          : 0;
      const sd = Math.sqrt(variance);

      return {
        ...item,
        count: n,
        avgSeverity: Number(mean.toFixed(2)),
        sdSeverity: Number(sd.toFixed(2)),
        avgLeafAreaCm2: n > 0 ? Number((item.sumLeafAreaCm2 / n).toFixed(2)) : 0,
        avgLesionAreaCm2: n > 0 ? Number((item.sumLesionAreaCm2 / n).toFixed(2)) : 0,
      };
    });

    // Maior severidade média (Testemunha) para cálculo de eficácia de controle (Abbott %)
    const maxSev = Math.max(0.01, ...rawList.map((r) => r.avgSeverity));

    return rawList
      .map((r) => ({
        ...r,
        abbottControlPct:
          maxSev > 0.5 && r.count > 0
            ? Math.max(0, Number((((maxSev - r.avgSeverity) / maxSev) * 100).toFixed(1)))
            : 0,
      }))
      .sort((a, b) => a.treatmentNum - b.treatmentNum);
  }, [experimentCaptures]);

  // Exporta resumo estatístico consolidado por tratamento em CSV
  const handleExportTreatmentStatsCsv = async () => {
    if (treatmentStats.length === 0) {
      Alert.alert('Aviso', 'Ainda não há dados analisados para exportar.');
      return;
    }

    const headers = [
      'Experimento',
      'Tratamento_Num',
      'Tratamento_Descricao',
      'N_Folhas_Avaliadas',
      'N_Desfolhas',
      'Severidade_Media_Pct',
      'Desvio_Padrao_Pct',
      'Eficacia_Controle_Abbott_Pct',
      'Area_Foliar_Media_cm2',
      'Area_Lesionada_Media_cm2',
    ];

    const lines = [headers.join(';')];
    treatmentStats.forEach((t) => {
      lines.push(
        [
          currentExperimentName || 'Ensaio',
          t.treatmentNum,
          `"${t.treatmentName}"`,
          t.count,
          t.defoliatedCount,
          t.avgSeverity,
          t.sdSeverity,
          t.abbottControlPct,
          t.avgLeafAreaCm2,
          t.avgLesionAreaCm2,
        ].join(';')
      );
    });

    try {
      await Share.share({
        message: lines.join('\n'),
        title: `Resumo_Severidade_${currentExperimentName || 'Ensaio'}.csv`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  const getSeverityBadgeStyle = (sev: number) => {
    if (sev < 2) return { bg: '#DCFCE7', text: '#166534', label: 'Sadia / Controle' };
    if (sev < 10) return { bg: '#FEF9C3', text: '#854D0E', label: 'Infecção Inicial' };
    if (sev < 25) return { bg: '#FFEDD5', text: '#9A3412', label: 'Moderada' };
    if (sev < 45) return { bg: '#FEE2E2', text: '#991B1B', label: 'Alta Pressão' };
    return { bg: '#7F1D1D', text: '#FFFFFF', label: 'Muito Severa' };
  };

  const getMaskCellColor = (cell: CellClass): string => {
    switch (cell) {
      case 1:
        return '#10B981'; // Verde Esmeralda = Tecido Sadio
      case 2:
        return '#FACC15'; // Amarelo = Halo Clorótico
      case 3:
        return '#EF4444'; // Vermelho = Necrose / Pústula
      case 4:
        return '#3B82F6'; // Azul = Marcador Fiducial ArUco Detectado
      default:
        return '#1E293B'; // Fundo da Prancheta Isolado
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>Visão Computacional HSV & Escala ArUco</Text>
          <Text style={styles.headerTitle}>Laboratório de Severidade Foliar</Text>
        </View>
        <TouchableOpacity
          style={styles.cameraHeaderBtn}
          onPress={handleOpenLiveCamera}
        >
          <Ionicons name="camera" size={18} color="#FFF" />
          <Text style={styles.cameraHeaderBtnText}>Minha Folha</Text>
        </TouchableOpacity>
      </View>

      {/* Abas de Navegação */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'bench' && styles.tabButtonActive]}
          onPress={() => setActiveTab('bench')}
        >
          <Ionicons
            name="analytics-outline"
            size={18}
            color={activeTab === 'bench' ? theme.colors.primary : theme.colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'bench' && styles.tabTextActive]}>
            Bancada & Calibração HSV
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'experiment' && styles.tabButtonActive]}
          onPress={() => setActiveTab('experiment')}
        >
          <Ionicons
            name="bar-chart-outline"
            size={18}
            color={activeTab === 'experiment' ? theme.colors.primary : theme.colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'experiment' && styles.tabTextActive]}>
            Meus Dados do Ensaio ({experimentCaptures.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        {activeTab === 'bench' ? (
          /* ================= ABA 1: BANCADA DE TESTE E CALIBRAÇÃO COM DADOS REAIS ================= */
          <View>
            {/* Botão Principal: Testar com a Própria Folha Real pela Câmera Nativa */}
            <TouchableOpacity
              style={styles.captureRealBanner}
              onPress={handleOpenLiveCamera}
              activeOpacity={0.85}
            >
              <View style={styles.captureRealIconBox}>
                <Ionicons name="camera" size={24} color="#FFF" />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.captureRealTitle}>
                  📷 Fotografar e Analisar Minha Folha Real Agora
                </Text>
                <Text style={styles.captureRealSub}>
                  Aponte para sua folha sobre a prancheta ArUco, calibre os limiares HSV nos seus
                  dados reais e salve no seu ensaio.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#FFF" />
            </TouchableOpacity>

            {/* Indicador de Fonte de Dados Ativa (Folha Real vs Simulação) */}
            {realLeafBuffer ? (
              <View style={styles.realActiveBanner}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <Ionicons name="checkmark-circle" size={20} color="#059669" />
                  <Text style={styles.realActiveText}>
                    Analisando sua Folha Real capturada às {realLeafBuffer.capturedAt}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.resetToSimBtn}
                  onPress={() => setRealLeafBuffer(null)}
                >
                  <Text style={styles.resetToSimText}>Voltar aos Padrões</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <Text style={styles.sectionTitle}>
                  Ou selecione um Padrão de Referência para Calibração:
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 14 }}
                >
                  {SYNTHETIC_TEST_SCENARIOS.map((sc) => {
                    const isSelected = sc.id === selectedScenarioId;
                    return (
                      <TouchableOpacity
                        key={sc.id}
                        style={[styles.scenarioChip, isSelected && styles.scenarioChipActive]}
                        onPress={() => {
                          setSelectedScenarioId(sc.id);
                          handleSelectPreset(sc.preset);
                        }}
                      >
                        <Text
                          style={[
                            styles.scenarioChipTitle,
                            isSelected && styles.scenarioChipTitleActive,
                          ]}
                        >
                          {sc.title}
                        </Text>
                        <Text
                          style={[
                            styles.scenarioChipSub,
                            isSelected && { color: '#E0E7FF' },
                          ]}
                        >
                          Esperado: {sc.expectedRange}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            )}

            {/* 2. Seletor de Cor da Prancheta e Modo de Visualização */}
            <View style={styles.controlsToolbar}>
              {!realLeafBuffer && (
                <View style={styles.toolbarGroup}>
                  <Text style={styles.toolbarLabel}>Fundo Prancheta:</Text>
                  <View style={styles.pillGroup}>
                    {(
                      [
                        { key: 'gray', label: 'Cinza 18%' },
                        { key: 'dark', label: 'Grafite' },
                        { key: 'white', label: 'Branco' },
                      ] as const
                    ).map((b) => (
                      <TouchableOpacity
                        key={b.key}
                        style={[
                          styles.miniPill,
                          boardTheme === b.key && styles.miniPillActive,
                        ]}
                        onPress={() => setBoardTheme(b.key)}
                      >
                        <Text
                          style={[
                            styles.miniPillText,
                            boardTheme === b.key && styles.miniPillTextActive,
                          ]}
                        >
                          {b.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.toolbarGroup}>
                <Text style={styles.toolbarLabel}>Modo de Visão:</Text>
                <View style={styles.pillGroup}>
                  {(
                    [
                      { key: 'split', label: 'Lado a Lado' },
                      { key: 'original', label: 'Original' },
                      { key: 'mask', label: 'Máscara HSV' },
                    ] as const
                  ).map((v) => (
                    <TouchableOpacity
                      key={v.key}
                      style={[
                        styles.miniPill,
                        viewMode === v.key && styles.miniPillActive,
                      ]}
                      onPress={() => setViewMode(v.key)}
                    >
                      <Text
                        style={[
                          styles.miniPillText,
                          viewMode === v.key && styles.miniPillTextActive,
                        ]}
                      >
                        {v.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>

            {/* 3. Visualizador Gráfico do Buffer + Máscara de Segmentação HSV */}
            {analysisResult && (
              <View style={styles.visualizerCard}>
                <View style={styles.visualizerHeader}>
                  <View style={styles.arucoStatusBadge}>
                    <Ionicons name="qr-code-outline" size={14} color="#10B981" />
                    <Text style={styles.arucoStatusText}>
                      ArUco Detectados: {analysisResult.arucoCount}/4
                      {analysisResult.arucoIds.length > 0
                        ? ` (IDs: ${analysisResult.arucoIds.join(', ')})`
                        : ' (Escala A4 Padrão)'}
                    </Text>
                  </View>
                  <Text style={styles.processingBadge}>
                    ⚡ {analysisResult.processingTimeMs} ms • {analysisResult.scaleMmPerPixel} mm/px
                  </Text>
                </View>

                <View style={styles.canvasesRow}>
                  {/* Canvas 1: Imagem Original na Prancheta A4 */}
                  {(viewMode === 'split' || viewMode === 'original') && (
                    <View style={styles.canvasWrapper}>
                      <Text style={styles.canvasCaption}>
                        {realLeafBuffer ? 'Sua Folha Real' : 'Prancheta A4 + Folha'}
                      </Text>
                      <View
                        style={[
                          styles.gridCanvas,
                          viewMode === 'original' && styles.gridCanvasLarge,
                        ]}
                      >
                        {analysisResult.originalColorGrid.map((row, rIdx) => (
                          <View key={`orig-r-${rIdx}`} style={styles.gridRow}>
                            {row.map((colorStr, cIdx) => (
                              <View
                                key={`orig-c-${cIdx}`}
                                style={[styles.gridCell, { backgroundColor: colorStr }]}
                              />
                            ))}
                          </View>
                        ))}
                      </View>
                    </View>
                  )}

                  {/* Canvas 2: Máscara de Segmentação HSV em Falsas Cores */}
                  {(viewMode === 'split' || viewMode === 'mask') && (
                    <View style={styles.canvasWrapper}>
                      <Text style={styles.canvasCaption}>Máscara Segmentada HSV</Text>
                      <View
                        style={[
                          styles.gridCanvas,
                          viewMode === 'mask' && styles.gridCanvasLarge,
                        ]}
                      >
                        {analysisResult.segmentationGrid.map((row, rIdx) => (
                          <View key={`mask-r-${rIdx}`} style={styles.gridRow}>
                            {row.map((cellClass, cIdx) => (
                              <View
                                key={`mask-c-${cIdx}`}
                                style={[
                                  styles.gridCell,
                                  { backgroundColor: getMaskCellColor(cellClass) },
                                ]}
                              />
                            ))}
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                </View>

                {/* Legenda Científica da Máscara de Falsas Cores */}
                <View style={styles.maskLegendRow}>
                  <View style={styles.legendChip}>
                    <View style={[styles.legendColorBox, { backgroundColor: '#10B981' }]} />
                    <Text style={styles.legendChipText}>Sadio ({analysisResult.healthyPct}%)</Text>
                  </View>
                  <View style={styles.legendChip}>
                    <View style={[styles.legendColorBox, { backgroundColor: '#FACC15' }]} />
                    <Text style={styles.legendChipText}>
                      Clorose ({analysisResult.chlorosisPct}%)
                    </Text>
                  </View>
                  <View style={styles.legendChip}>
                    <View style={[styles.legendColorBox, { backgroundColor: '#EF4444' }]} />
                    <Text style={styles.legendChipText}>
                      Necrose ({analysisResult.necrosisPct}%)
                    </Text>
                  </View>
                  <View style={styles.legendChip}>
                    <View style={[styles.legendColorBox, { backgroundColor: '#3B82F6' }]} />
                    <Text style={styles.legendChipText}>ArUco (Escala)</Text>
                  </View>
                </View>
              </View>
            )}

            {/* 4. Laudo Agronômico de Severidade e Biometria (mm² / cm²) */}
            {analysisResult && (
              <View style={styles.reportCard}>
                <View style={styles.reportTopRow}>
                  <View>
                    <Text style={styles.reportMainLabel}>SEVERIDADE TOTAL DA DOENÇA</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={styles.reportBigSeverity}>{analysisResult.severityPct}%</Text>
                      <Text style={styles.reportSubHealthy}>
                        ({analysisResult.healthyPct}% folha sadia)
                      </Text>
                    </View>
                  </View>

                  {(() => {
                    const badge = getSeverityBadgeStyle(analysisResult.severityPct);
                    return (
                      <View style={[styles.severityClassBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.severityClassText, { color: badge.text }]}>
                          {badge.label}
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                {/* Barra de Composição Foliar (Verde vs Clorose vs Necrose) */}
                <View style={styles.compositionBarTrack}>
                  <View
                    style={{
                      flex: Math.max(1, analysisResult.healthyPct),
                      backgroundColor: '#10B981',
                    }}
                  />
                  <View
                    style={{
                      flex: Math.max(0, analysisResult.chlorosisPct),
                      backgroundColor: '#FACC15',
                    }}
                  />
                  <View
                    style={{
                      flex: Math.max(0, analysisResult.necrosisPct),
                      backgroundColor: '#EF4444',
                    }}
                  />
                </View>

                {/* Grade de Métricas Calibradas por Homografia ArUco */}
                <View style={styles.metricsGrid}>
                  <View style={styles.metricBox}>
                    <Text style={styles.metricBoxLabel}>Área Total da Folha</Text>
                    <Text style={styles.metricBoxValue}>{analysisResult.leafAreaCm2} cm²</Text>
                    <Text style={styles.metricBoxSub}>{analysisResult.leafAreaMm2} mm²</Text>
                  </View>

                  <View style={styles.metricBox}>
                    <Text style={styles.metricBoxLabel}>Área Lesionada</Text>
                    <Text style={[styles.metricBoxValue, { color: '#DC2626' }]}>
                      {analysisResult.lesionAreaCm2} cm²
                    </Text>
                    <Text style={styles.metricBoxSub}>{analysisResult.lesionAreaMm2} mm²</Text>
                  </View>

                  <View style={styles.metricBox}>
                    <Text style={styles.metricBoxLabel}>Área Verde Sadia</Text>
                    <Text style={[styles.metricBoxValue, { color: '#059669' }]}>
                      {analysisResult.healthyAreaCm2} cm²
                    </Text>
                    <Text style={styles.metricBoxSub}>{analysisResult.healthyAreaMm2} mm²</Text>
                  </View>

                  <View style={styles.metricBox}>
                    <Text style={styles.metricBoxLabel}>Focos / Lesões</Text>
                    <Text style={styles.metricBoxValue}>{analysisResult.lesionCountEst}</Text>
                    <Text style={styles.metricBoxSub}>Regiões ativas</Text>
                  </View>
                </View>

                {/* Seletor de Parcela do Ensaio Ativo para Salvar */}
                {currentExperimentId && experimentPlots.length > 0 && (
                  <View style={{ marginBottom: 12 }}>
                    <Text style={styles.plotSelectLabel}>
                      Escolha a Parcela do Ensaio "{currentExperimentName}" para salvar:
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      {experimentPlots.map((p) => {
                        const active = p.id === selectedPlotIdForSave;
                        return (
                          <TouchableOpacity
                            key={`sel-p-${p.id}`}
                            style={[styles.plotMiniChip, active && styles.plotMiniChipActive]}
                            onPress={() => setSelectedPlotIdForSave(p.id)}
                          >
                            <Text
                              style={[
                                styles.plotMiniChipText,
                                active && styles.plotMiniChipTextActive,
                              ]}
                            >
                              #{p.position} (B{p.block_number}•T{p.treatment_number})
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}

                {/* Botão para Registrar no Ensaio Ativo */}
                <TouchableOpacity
                  style={styles.saveToExpBtn}
                  onPress={handleSaveToExperiment}
                >
                  <Ionicons name="save-outline" size={18} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={styles.saveToExpBtnText}>
                    Salvar Leitura na Parcela Selecionada
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 5. Calibração Fina de Limiares HSV em Tempo Real */}
            <View style={styles.hsvCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.hsvCardTitle}>
                  Calibração Espectral HSV (Ativa na Câmera)
                </Text>
                <View style={styles.syncedTag}>
                  <Ionicons name="sync" size={12} color="#059669" />
                  <Text style={styles.syncedTagText}>Sincronizado</Text>
                </View>
              </View>
              <Text style={styles.hsvCardDesc}>
                Qualquer ajuste feito abaixo já fica salvo automaticamente para todas as fotos que
                você tirar nas parcelas do seu ensaio:
              </Text>

              {/* Presets de Patossistemas */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 14 }}
              >
                {(['rust', 'target_spot', 'cercospora', 'powdery_mildew'] as DiseasePresetKey[]).map(
                  (key) => {
                    const p = DISEASE_PRESETS[key];
                    const active = selectedPresetKey === key;
                    return (
                      <TouchableOpacity
                        key={key}
                        style={[styles.presetPill, active && styles.presetPillActive]}
                        onPress={() => handleSelectPreset(key)}
                      >
                        <Text
                          style={[styles.presetPillText, active && styles.presetPillTextActive]}
                        >
                          {p.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  }
                )}
              </ScrollView>

              {/* Controle 1: Limiar Verde Sadio (healthyHueMin) */}
              <View style={styles.sliderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sliderTitle}>
                    Corte Clorose → Verde Sadio (Hue ≥ {customThresholds.healthyHueMin}°)
                  </Text>
                  <Text style={styles.sliderSub}>
                    Aumentar inclui mais amarelo-esverdeado como halo clorótico
                  </Text>
                </View>
                <View style={styles.stepperBox}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('healthyHueMin', -3)}
                  >
                    <Ionicons name="remove" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                  <Text style={styles.stepValue}>{customThresholds.healthyHueMin}°</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('healthyHueMin', 3)}
                  >
                    <Ionicons name="add" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Controle 2: Limiar Necrose -> Clorose (chlorosisHueMin) */}
              <View style={styles.sliderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sliderTitle}>
                    Corte Necrose → Halo Amarelo (Hue ≥ {customThresholds.chlorosisHueMin}°)
                  </Text>
                  <Text style={styles.sliderSub}>
                    Separa o centro marrom da pústula do halo clorótico ao redor
                  </Text>
                </View>
                <View style={styles.stepperBox}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('chlorosisHueMin', -3)}
                  >
                    <Ionicons name="remove" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                  <Text style={styles.stepValue}>{customThresholds.chlorosisHueMin}°</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('chlorosisHueMin', 3)}
                  >
                    <Ionicons name="add" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Controle 3: Saturação Mínima de Isolamento do Fundo */}
              <View style={styles.sliderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sliderTitle}>
                    Filtro de Fundo da Prancheta (Saturação ≥ {customThresholds.minLeafSaturation}%)
                  </Text>
                  <Text style={styles.sliderSub}>
                    Descarta o fundo neutro (Cinza 18%, Grafite ou Branco)
                  </Text>
                </View>
                <View style={styles.stepperBox}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('minLeafSaturation', -2)}
                  >
                    <Ionicons name="remove" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                  <Text style={styles.stepValue}>{customThresholds.minLeafSaturation}%</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => adjustThreshold('minLeafSaturation', 2)}
                  >
                    <Ionicons name="add" size={18} color={theme.colors.primary} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        ) : (
          /* ================= ABA 2: DADOS REAIS DO ENSAIO & ESTATÍSTICA ================= */
          <View>
            {!currentExperimentId ? (
              <View style={styles.emptyBox}>
                <Ionicons name="flask-outline" size={48} color={theme.colors.textSecondary} />
                <Text style={styles.emptyTitle}>Nenhum ensaio selecionado</Text>
                <Text style={styles.emptyDesc}>
                  Selecione ou crie seu experimento na tela inicial para visualizar o ranking de
                  severidade por tratamento.
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.expSummaryBanner}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.expBannerSub}>ENSAIO ATIVO</Text>
                    <Text style={styles.expBannerTitle}>{currentExperimentName}</Text>
                    <Text style={styles.expBannerMeta}>
                      {experimentCaptures.length} amostras registradas • Calibração:{' '}
                      {customThresholds.name}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.goCameraBtn}
                    onPress={() => navigation.navigate('PlotGrid')}
                  >
                    <Ionicons name="grid" size={16} color="#FFF" style={{ marginRight: 6 }} />
                    <Text style={styles.goCameraBtnText}>Abrir Croqui</Text>
                  </TouchableOpacity>
                </View>

                {/* Botão de Exportar Relatório Estatístico por Tratamento */}
                {treatmentStats.length > 0 && (
                  <TouchableOpacity
                    style={styles.exportStatsBtn}
                    onPress={handleExportTreatmentStatsCsv}
                  >
                    <Ionicons name="download-outline" size={18} color="#FFF" style={{ marginRight: 8 }} />
                    <Text style={styles.exportStatsBtnText}>
                      Exportar Tabela Estatística por Tratamento (CSV)
                    </Text>
                  </TouchableOpacity>
                )}

                {/* Ranking de Severidade Média por Tratamento */}
                <Text style={styles.sectionTitle}>
                  Estatística por Tratamento (Média ± DP e Controle de Abbott)
                </Text>
                {treatmentStats.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Ionicons name="leaf-outline" size={42} color={theme.colors.textSecondary} />
                    <Text style={styles.emptyTitle}>Sem leituras neste ensaio ainda</Text>
                    <Text style={styles.emptyDesc}>
                      Fotografe suas folhas nas parcelas do croqui ou capture sua folha real na aba
                      "Bancada & Calibração HSV" para popular os tratamentos.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.treatmentsListCard}>
                    {treatmentStats.map((t) => {
                      const badge = getSeverityBadgeStyle(t.avgSeverity);
                      return (
                        <View key={`trt-${t.treatmentNum}`} style={styles.treatmentRow}>
                          <View style={styles.treatmentHeaderRow}>
                            <Text style={styles.treatmentNameText}>
                              T{t.treatmentNum} — {t.treatmentName}
                            </Text>
                            <View
                              style={[
                                styles.miniSevBadge,
                                { backgroundColor: badge.bg },
                              ]}
                            >
                              <Text style={[styles.miniSevBadgeText, { color: badge.text }]}>
                                {t.avgSeverity}% ± {t.sdSeverity}%
                              </Text>
                            </View>
                          </View>

                          <View style={styles.trtBarTrack}>
                            <View
                              style={[
                                styles.trtBarFill,
                                {
                                  width: `${Math.max(3, Math.min(100, t.avgSeverity))}%`,
                                  backgroundColor:
                                    t.avgSeverity < 10
                                      ? '#10B981'
                                      : t.avgSeverity < 25
                                      ? '#F59E0B'
                                      : '#EF4444',
                                },
                              ]}
                            />
                          </View>

                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                            <Text style={styles.treatmentMetaText}>
                              n = {t.count} folhas • Folha: {t.avgLeafAreaCm2} cm² • Lesão:{' '}
                              {t.avgLesionAreaCm2} cm²
                            </Text>
                            {t.abbottControlPct > 0 && (
                              <Text style={styles.abbottText}>
                                🛡️ Controle: {t.abbottControlPct}%
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Histórico Individual das Amostras com Opção de Excluir */}
                {experimentCaptures.length > 0 && (
                  <>
                    <Text style={[styles.sectionTitle, { marginTop: 18 }]}>
                      Registros Individuais do Ensaio ({experimentCaptures.length})
                    </Text>
                    {experimentCaptures.slice(0, 30).map((item) => {
                      let meta: any = {};
                      try {
                        if (item.metadata) meta = JSON.parse(item.metadata);
                      } catch {}
                      const sev =
                        typeof meta.severity_pct === 'number' ? `${meta.severity_pct}%` : 'N/A';
                      const area = meta.leaf_area_cm2 ? `${meta.leaf_area_cm2} cm²` : '';

                      return (
                        <View key={`cap-${item.id}`} style={styles.captureItemCard}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.captureItemTitle}>
                              Parcela #{item.parcela} (B{item.bloco} • T{item.tratamento_num}) —{' '}
                              {item.tratamento_desc}
                            </Text>
                            <Text style={styles.captureItemSub}>
                              {item.strata_path || `${item.estrato} › ${item.subamostra}`}
                            </Text>
                            {meta.leaf_area_cm2 != null && (
                              <Text style={styles.captureItemTech}>
                                Área Folha: {area} • Lesão: {meta.lesion_area_cm2} cm² (Necrose:{' '}
                                {meta.necrosis_pct}% | Clorose: {meta.chlorosis_pct}%)
                              </Text>
                            )}
                          </View>

                          <View style={styles.captureRightBox}>
                            {item.is_defoliated === 1 ? (
                              <Text style={styles.defoliatedTag}>DESFOLHA</Text>
                            ) : (
                              <>
                                <Text style={styles.captureSevValue}>{sev}</Text>
                                <Text style={styles.captureSevLabel}>Severidade</Text>
                              </>
                            )}
                            <TouchableOpacity
                              style={{ marginTop: 6, padding: 4 }}
                              onPress={() => handleDeleteCapture(item.id)}
                            >
                              <Ionicons name="trash-outline" size={16} color="#EF4444" />
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Modal de Câmera ao Vivo para Fotografar Folha Real na Bancada */}
      <Modal
        visible={showLiveCameraModal}
        animationType="slide"
        onRequestClose={() => setShowLiveCameraModal(false)}
      >
        <View style={styles.cameraModalContainer}>
          {device && hasPermission ? (
            <Camera
              ref={benchCameraRef}
              style={StyleSheet.absoluteFill}
              device={device}
              isActive={showLiveCameraModal}
              implementationMode="compatible"
            />
          ) : (
            <View style={styles.cameraFallback}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={{ color: '#FFF', marginTop: 12 }}>Inicializando câmera nativa...</Text>
            </View>
          )}

          {/* Guia da Prancheta ArUco */}
          <View style={styles.cameraGuideFrame} pointerEvents="none">
            <Text style={styles.cameraGuideText}>
              ENQUADRE SUA FOLHA E OS MARCADORES ARUCO DA PRANCHETA
            </Text>
          </View>

          <SafeAreaView style={styles.cameraOverlayHud}>
            <View style={styles.cameraTopRow}>
              <TouchableOpacity
                style={styles.closeCameraModalBtn}
                onPress={() => setShowLiveCameraModal(false)}
              >
                <Ionicons name="close" size={24} color="#FFF" />
              </TouchableOpacity>
              <View style={styles.cameraTitlePill}>
                <Text style={styles.cameraTitlePillText}>
                  Capturar Folha Real para Calibração HSV
                </Text>
              </View>
              <View style={{ width: 42 }} />
            </View>

            <View style={styles.cameraBottomBar}>
              <TouchableOpacity
                style={styles.captureBenchShutterBtn}
                onPress={handleCaptureRealLeafFromCamera}
                disabled={isCapturingBench}
              >
                {isCapturingBench ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                ) : (
                  <>
                    <Ionicons name="analytics" size={22} color="#FFF" style={{ marginRight: 8 }} />
                    <Text style={styles.captureBenchShutterText}>
                      Analisar Este Frame Agora
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </SafeAreaView>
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
    padding: 6,
    marginRight: 8,
  },
  headerSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  headerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 15,
    color: theme.colors.primary,
  },
  cameraHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 5,
  },
  cameraHeaderBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: '#FFF',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    gap: 6,
  },
  tabButtonActive: {
    borderBottomColor: theme.colors.primary,
  },
  tabText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  tabTextActive: {
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  container: {
    padding: theme.spacing.md,
    paddingBottom: 40,
  },
  captureRealBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  captureRealIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  captureRealTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: '#FFF',
    fontWeight: 'bold',
  },
  captureRealSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#D1FAE5',
    marginTop: 2,
    lineHeight: 15,
  },
  realActiveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  realActiveText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#065F46',
    marginLeft: 6,
    flex: 1,
  },
  resetToSimBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  resetToSimText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: '#FFF',
  },
  sectionTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: theme.colors.textPrimary,
    marginBottom: 8,
  },
  scenarioChip: {
    backgroundColor: theme.colors.card,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginRight: 10,
    width: 215,
  },
  scenarioChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  scenarioChipTitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
    marginBottom: 2,
  },
  scenarioChipTitleActive: {
    color: '#FFFFFF',
  },
  scenarioChipSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  controlsToolbar: {
    backgroundColor: theme.colors.card,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 12,
    gap: 8,
  },
  toolbarGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  toolbarLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
  },
  pillGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  miniPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  miniPillActive: {
    backgroundColor: theme.colors.primary,
  },
  miniPillText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  miniPillTextActive: {
    color: '#FFFFFF',
  },
  visualizerCard: {
    backgroundColor: '#0F172A',
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
  },
  visualizerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    flexWrap: 'wrap',
    gap: 6,
  },
  arucoStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
  },
  arucoStatusText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#34D399',
    fontWeight: 'bold',
  },
  processingBadge: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: '#94A3B8',
  },
  canvasesRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    gap: 10,
  },
  canvasWrapper: {
    alignItems: 'center',
  },
  canvasCaption: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#CBD5E1',
    marginBottom: 6,
    fontWeight: '600',
  },
  gridCanvas: {
    width: Math.min(152, SCREEN_WIDTH * 0.41),
    height: Math.min(202, SCREEN_WIDTH * 0.54),
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#334155',
  },
  gridCanvasLarge: {
    width: Math.min(240, SCREEN_WIDTH * 0.68),
    height: Math.min(320, SCREEN_WIDTH * 0.9),
  },
  gridRow: {
    flex: 1,
    flexDirection: 'row',
  },
  gridCell: {
    flex: 1,
  },
  maskLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendColorBox: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  legendChipText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#E2E8F0',
  },
  reportCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 14,
  },
  reportTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  reportMainLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
    letterSpacing: 0.5,
  },
  reportBigSeverity: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 28,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  reportSubHealthy: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: '#059669',
    fontWeight: '600',
  },
  severityClassBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  severityClassText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
  },
  compositionBarTrack: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    marginBottom: 14,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },
  metricBox: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  metricBoxLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  metricBoxValue: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.textPrimary,
    marginTop: 2,
  },
  metricBoxSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: theme.colors.textSecondary,
  },
  plotSelectLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
    marginBottom: 6,
  },
  plotMiniChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  plotMiniChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  plotMiniChipText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  plotMiniChipTextActive: {
    color: '#FFF',
  },
  saveToExpBtn: {
    backgroundColor: theme.colors.success,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
  },
  saveToExpBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  hsvCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  hsvCardTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: theme.colors.primary,
    marginBottom: 4,
  },
  syncedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  syncedTagText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    fontWeight: 'bold',
    color: '#059669',
  },
  hsvCardDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 12,
    lineHeight: 16,
  },
  presetPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetPillActive: {
    backgroundColor: '#E0E7FF',
    borderColor: theme.colors.primary,
  },
  presetPillText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
  presetPillTextActive: {
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 10,
  },
  sliderTitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  sliderSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 2,
  },
  stepBtn: {
    width: 30,
    height: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepValue: {
    fontFamily: 'monospace',
    fontSize: 12,
    fontWeight: 'bold',
    color: theme.colors.primary,
    minWidth: 36,
    textAlign: 'center',
  },
  emptyBox: {
    backgroundColor: theme.colors.card,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 15,
    color: theme.colors.textPrimary,
    marginTop: 10,
    marginBottom: 4,
  },
  emptyDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  expSummaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.card,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 12,
  },
  expBannerSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
  },
  expBannerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
  },
  expBannerMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  goCameraBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  goCameraBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#FFF',
  },
  exportStatsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
    paddingVertical: 11,
    borderRadius: 10,
    marginBottom: 14,
  },
  exportStatsBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#FFF',
  },
  treatmentsListCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 14,
  },
  treatmentRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  treatmentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  treatmentNameText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  miniSevBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  miniSevBadgeText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 11,
    fontWeight: 'bold',
  },
  trtBarTrack: {
    height: 7,
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 4,
  },
  trtBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  treatmentMetaText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  abbottText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: '#059669',
  },
  captureItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.card,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 8,
  },
  captureItemTitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  captureItemSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  captureItemTech: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: '#059669',
    marginTop: 3,
    fontWeight: '600',
  },
  captureRightBox: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  captureSevValue: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  captureSevLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: theme.colors.textSecondary,
  },
  defoliatedTag: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    fontWeight: 'bold',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cameraModalContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  cameraFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraGuideFrame: {
    position: 'absolute',
    top: '15%',
    left: '8%',
    right: '8%',
    bottom: '22%',
    borderWidth: 2,
    borderColor: '#10B981',
    borderStyle: 'dashed',
    borderRadius: 12,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 16,
  },
  cameraGuideText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 11,
    color: '#6EE7B7',
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    textAlign: 'center',
  },
  cameraOverlayHud: {
    flex: 1,
    justifyContent: 'space-between',
    padding: 16,
  },
  cameraTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  closeCameraModalBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraTitlePill: {
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
  },
  cameraTitlePillText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#FFF',
  },
  cameraBottomBar: {
    alignItems: 'center',
    marginBottom: 20,
  },
  captureBenchShutterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 99,
    borderWidth: 2,
    borderColor: '#FFF',
  },
  captureBenchShutterText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#FFF',
  },
});
