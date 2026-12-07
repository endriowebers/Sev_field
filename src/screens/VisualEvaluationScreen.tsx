import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { theme } from '../theme';
import { db } from '../database';
import { useExperimentStore } from '../store/useExperimentStore';
import { HierarchicalTask } from '../types/stratification';
import { syncExperimentPackageFiles } from '../utils/packageManager';
import { getTasksForExperiment, updateSingleTreatmentName } from '../utils/experimentManager';

interface PlotInfo {
  id: number;
  position: number;
  block_number: number;
  treatment_number: number;
  treatment_name: string;
  grid_row: number;
  grid_col: number;
  status?: string;
}

interface CaptureRecord {
  id: number;
  plot_id: number;
  strata_path: string;
  strata_json: string;
  severity_value: number | null;
  is_defoliated: number;
  timestamp: string;
}

const QUICK_SEVERITY_PRESETS = [0, 1, 2, 5, 10, 20, 50];

export default function VisualEvaluationScreen({ navigation }: any) {
  const isFocused = useIsFocused();
  const {
    currentExperimentId,
    currentExperimentName,
    activePlotInfo,
    setActivePlot,
  } = useExperimentStore();

  const [tasks, setTasks] = useState<HierarchicalTask[]>([]);
  const [currentTaskIndex, setCurrentTaskIndex] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [captures, setCaptures] = useState<Map<string, CaptureRecord>>(new Map());
  const [allPlots, setAllPlots] = useState<PlotInfo[]>([]);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [showEditTreatmentModal, setShowEditTreatmentModal] = useState(false);
  const [treatmentNameDraft, setTreatmentNameDraft] = useState('');

  const inputRef = useRef<TextInput>(null);

  // Carrega lista de todas as parcelas do experimento para navegação rápida entre parcelas
  useEffect(() => {
    if (!currentExperimentId) return;
    try {
      const pList = db.getAllSync<PlotInfo>(
        'SELECT * FROM plots WHERE experiment_id = ? ORDER BY position ASC',
        currentExperimentId
      );
      setAllPlots(pList);
    } catch (e) {
      console.error('Erro ao listar parcelas:', e);
    }
  }, [currentExperimentId, isFocused]);

  // Carrega estratificação e tarefas hierárquicas
  useEffect(() => {
    if (!currentExperimentId || !activePlotInfo) return;

    try {
      const generatedTasks = getTasksForExperiment(currentExperimentId);
      setTasks(generatedTasks);
      loadPlotCaptures(activePlotInfo.id, generatedTasks);
    } catch (err) {
      console.error('Erro ao inicializar avaliação visual:', err);
    }
  }, [currentExperimentId, activePlotInfo?.id, isFocused]);

  const loadPlotCaptures = (plotId: number, taskList: HierarchicalTask[]) => {
    try {
      const existingCaptures = db.getAllSync<CaptureRecord>(
        'SELECT * FROM captures WHERE plot_id = ?',
        plotId
      );

      const capMap = new Map<string, CaptureRecord>();
      existingCaptures.forEach((c) => {
        if (c.strata_path) {
          capMap.set(c.strata_path, c);
        }
      });
      setCaptures(capMap);

      let nextIdx = 0;
      for (let i = 0; i < taskList.length; i++) {
        if (!capMap.has(taskList[i].strataPath)) {
          nextIdx = i;
          break;
        }
        if (i === taskList.length - 1) {
          nextIdx = taskList.length - 1;
        }
      }

      setCurrentTaskIndex(nextIdx);

      const curTask = taskList[nextIdx];
      if (curTask && capMap.has(curTask.strataPath)) {
        const rec = capMap.get(curTask.strataPath);
        if (rec && rec.is_defoliated === 0 && rec.severity_value !== null) {
          setInputValue(String(rec.severity_value));
        } else {
          setInputValue('');
        }
      } else {
        setInputValue('');
      }

      setTimeout(() => {
        inputRef.current?.focus();
      }, 200);
    } catch (e) {
      console.error('Erro ao carregar capturas da parcela:', e);
    }
  };

  const currentTask = tasks[currentTaskIndex];

  const plotStats = useMemo(() => {
    const total = tasks.length;
    let evaluatedCount = 0;
    let defoliatedCount = 0;
    let sumSeverity = 0;
    let validSeverityCount = 0;

    tasks.forEach((t) => {
      const rec = captures.get(t.strataPath);
      if (rec) {
        evaluatedCount++;
        if (rec.is_defoliated === 1) {
          defoliatedCount++;
        } else if (rec.severity_value !== null && !isNaN(rec.severity_value)) {
          sumSeverity += rec.severity_value;
          validSeverityCount++;
        }
      }
    });

    const averageSeverity =
      validSeverityCount > 0 ? (sumSeverity / validSeverityCount).toFixed(2) : null;
    const progressPct = total > 0 ? Math.round((evaluatedCount / total) * 100) : 0;
    const isCompleted = total > 0 && evaluatedCount === total;

    return {
      total,
      evaluatedCount,
      defoliatedCount,
      validSeverityCount,
      averageSeverity,
      progressPct,
      isCompleted,
    };
  }, [tasks, captures]);

  const handleInputChange = (text: string) => {
    const filtered = text.replace(/[^0-9.,;]/g, '');
    setInputValue(filtered);
  };

  const handleSaveSeverity = (isDefoliatedOption: boolean = false, overrideValue?: number) => {
    if (!activePlotInfo || !currentTask) return;

    let sevVal: number | null = null;

    if (!isDefoliatedOption) {
      let rawText = overrideValue !== undefined ? String(overrideValue) : inputValue.trim();
      rawText = rawText.replace(/[,;]/g, '.');
      if (rawText.startsWith('.')) {
        rawText = '0' + rawText;
      }
      const parts = rawText.split('.');
      if (parts.length > 2) {
        rawText = parts[0] + '.' + parts.slice(1).join('');
      }

      if (rawText === '') {
        Alert.alert('Valor Obrigatório', 'Digite a porcentagem de severidade (de 0 a 100) ou selecione Desfolha.');
        return;
      }

      const parsed = parseFloat(rawText);
      if (isNaN(parsed) || parsed < 0 || parsed > 100) {
        Alert.alert('Valor Inválido', 'A severidade deve ser um número entre 0% e 100%.');
        return;
      }
      sevVal = parsed;
    }

    try {
      const isDefol = isDefoliatedOption ? 1 : 0;
      const timestamp = new Date().toISOString();
      const strataPath =
        currentTask.strataPath ||
        (Array.isArray(currentTask.path) ? currentTask.path.join(' › ') : String(currentTask.path));
      const strataJson = JSON.stringify(currentTask.pathMap || {});

      let savedId = 0;

      db.withTransactionSync(() => {
        const existing = db.getFirstSync<{ id: number }>(
          'SELECT id FROM captures WHERE plot_id = ? AND strata_path = ?',
          activePlotInfo.id,
          strataPath
        );

        if (existing) {
          db.runSync(
            `UPDATE captures 
             SET severity_value = ?, is_defoliated = ?, evaluation_type = 'visual', timestamp = ?,
                 level_value = ?, sublevel_value = ?, leaf_surface = ?, strata_json = ?
             WHERE id = ?`,
            sevVal,
            isDefol,
            timestamp,
            currentTask.levelValue || 'Geral',
            currentTask.sublevelValue || 'Amostra',
            currentTask.surfaceValue || null,
            strataJson,
            existing.id
          );
          savedId = existing.id;
        } else {
          const ins = db.runSync(
            `INSERT INTO captures (
               plot_id, strata_path, strata_json, severity_value, is_defoliated,
               evaluation_type, timestamp, level_value, sublevel_value, leaf_surface
             ) VALUES (?, ?, ?, ?, ?, 'visual', ?, ?, ?, ?)`,
            activePlotInfo.id,
            strataPath,
            strataJson,
            sevVal,
            isDefol,
            timestamp,
            currentTask.levelValue || 'Geral',
            currentTask.sublevelValue || 'Amostra',
            currentTask.surfaceValue || null
          );
          savedId = ins.lastInsertRowId;
        }
      });

      if (currentExperimentId) {
        syncExperimentPackageFiles(currentExperimentId).catch((syncErr) =>
          console.warn('Erro na sincronização em segundo plano do pacote:', syncErr)
        );
      }

      const updatedMap = new Map(captures);
      updatedMap.set(strataPath, {
        id: savedId,
        plot_id: activePlotInfo.id,
        strata_path: strataPath,
        strata_json: strataJson,
        severity_value: sevVal,
        is_defoliated: isDefol,
        timestamp,
      });
      setCaptures(updatedMap);

      const isAllDone = tasks.every((t) => updatedMap.has(t.strataPath));
      const newStatus = isAllDone ? 'completed' : 'partial';
      db.runSync('UPDATE plots SET status = ? WHERE id = ?', newStatus, activePlotInfo.id);

      if (currentTaskIndex < tasks.length - 1) {
        const nextIdx = currentTaskIndex + 1;
        setCurrentTaskIndex(nextIdx);

        const nextTask = tasks[nextIdx];
        if (updatedMap.has(nextTask.strataPath)) {
          const rec = updatedMap.get(nextTask.strataPath);
          setInputValue(
            rec && rec.is_defoliated === 0 && rec.severity_value !== null
              ? String(rec.severity_value)
              : ''
          );
        } else {
          setInputValue('');
        }
        requestAnimationFrame(() => {
          inputRef.current?.focus();
        });
      } else {
        setInputValue('');
        if (isAllDone) {
          setShowCompletionModal(true);
        }
      }
    } catch (e) {
      console.error('Erro ao salvar severidade:', e);
      Alert.alert('Erro ao Salvar', 'Não foi possível gravar a nota no banco de dados.');
    }
  };

  const handleSelectTaskFromTable = (index: number) => {
    setCurrentTaskIndex(index);
    const targetTask = tasks[index];
    const rec = captures.get(targetTask.strataPath);
    if (rec && rec.is_defoliated === 0 && rec.severity_value !== null) {
      setInputValue(String(rec.severity_value));
    } else {
      setInputValue('');
    }
    inputRef.current?.focus();
  };

  const currentPlotIndexInList = allPlots.findIndex((p) => p.id === activePlotInfo?.id);

  const handleNavigatePlot = (direction: 'prev' | 'next') => {
    if (currentPlotIndexInList === -1) return;
    const targetIndex = direction === 'next' ? currentPlotIndexInList + 1 : currentPlotIndexInList - 1;
    if (targetIndex >= 0 && targetIndex < allPlots.length) {
      const nextPlot = allPlots[targetIndex];
      setActivePlot({
        id: nextPlot.id,
        position: nextPlot.position,
        block_number: nextPlot.block_number,
        treatment_number: nextPlot.treatment_number,
        treatment_name: nextPlot.treatment_name,
        grid_row: nextPlot.grid_row,
        grid_col: nextPlot.grid_col,
      });
      setShowCompletionModal(false);
    }
  };

  const handleOpenEditTreatment = () => {
    if (!activePlotInfo) return;
    setTreatmentNameDraft(activePlotInfo.treatment_name || '');
    setShowEditTreatmentModal(true);
  };

  const handleSaveTreatmentName = () => {
    if (!currentExperimentId || !activePlotInfo) return;
    try {
      const savedName = updateSingleTreatmentName(
        currentExperimentId,
        activePlotInfo.treatment_number,
        treatmentNameDraft
      );

      setActivePlot({
        ...activePlotInfo,
        treatment_name: savedName,
      });

      setAllPlots((prev) =>
        prev.map((p) =>
          p.treatment_number === activePlotInfo.treatment_number
            ? { ...p, treatment_name: savedName }
            : p
        )
      );

      setShowEditTreatmentModal(false);
      Alert.alert(
        'Tratamento Atualizado!',
        `T${activePlotInfo.treatment_number} agora se chama "${savedName}" em todas as parcelas do ensaio.`
      );
    } catch (err) {
      console.error('Erro ao atualizar nome do tratamento:', err);
      Alert.alert('Erro', 'Não foi possível salvar o novo nome do tratamento.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* TOP HEADER (Alto Contraste Solar) */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.navigate('PlotGrid')}
            style={styles.headerIconBtn}
            accessibilityLabel="Voltar ao Croqui"
          >
            <Ionicons name="grid-outline" size={22} color="#FFFFFF" />
          </TouchableOpacity>

          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {currentExperimentName || 'Ensaio'}
            </Text>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Bloco {activePlotInfo?.block_number} • Parcela #{activePlotInfo?.position}
            </Text>
          </View>

          <TouchableOpacity
            onPress={handleOpenEditTreatment}
            style={styles.headerEditBtn}
            accessibilityLabel="Editar nome do tratamento"
          >
            <Ionicons name="pencil" size={16} color="#FFFFFF" />
            <Text style={styles.headerEditBtnText}>Editar T{activePlotInfo?.treatment_number}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {/* BANNER DESTACADO DO TRATAMENTO (SEMPRE VISÍVEL E SEM CORTES NO CAMPO) */}
          <TouchableOpacity
            style={styles.treatmentBanner}
            onPress={handleOpenEditTreatment}
            activeOpacity={0.8}
            accessibilityLabel="Tratamento desta parcela"
          >
            <View style={styles.treatmentBannerTop}>
              <View style={styles.treatmentCodePill}>
                <Text style={styles.treatmentCodeText}>
                  T{activePlotInfo?.treatment_number}
                </Text>
              </View>
              <Text style={styles.treatmentBannerMeta}>
                BLOCO {activePlotInfo?.block_number}  •  PARCELA #{activePlotInfo?.position}
              </Text>
            </View>
            <Text style={styles.treatmentBannerName}>
              {activePlotInfo?.treatment_name || `Tratamento ${activePlotInfo?.treatment_number}`}
            </Text>
          </TouchableOpacity>

          {/* BARRA DE PROGRESSO DA PARCELA */}
          <View style={styles.progressContainer}>
            <View style={styles.progressRow}>
              <Text style={styles.progressText}>
                Amostra {currentTaskIndex + 1} de {tasks.length} ({plotStats.progressPct}% concluído)
              </Text>
              {plotStats.averageSeverity && (
                <Text style={styles.avgBadgeText}>
                  Média:{' '}
                  <Text style={{ color: theme.colors.primary, fontWeight: '800' }}>
                    {plotStats.averageSeverity}%
                  </Text>
                </Text>
              )}
            </View>
            <View style={styles.progressBarTrack}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    width:
                      plotStats.progressPct === 0
                        ? '0%'
                        : `${Math.max(4, plotStats.progressPct)}%`,
                  },
                ]}
              />
            </View>
          </View>

          {/* CARD DO ESTRATO ATUAL (Alto contraste escuro para sol forte) */}
          {currentTask ? (
            <View style={styles.stratumCard}>
              <View style={styles.stratumBadge}>
                <Ionicons name="leaf" size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
                <Text style={styles.stratumBadgeText}>AMOSTRA ATUAL</Text>
              </View>

              <Text style={styles.stratumPathText}>
                {currentTask.strataPath ||
                  (Array.isArray(currentTask.path) ? currentTask.path.join(' › ') : '')}
              </Text>

              {/* CAMPO PRINCIPAL DE DIGITAÇÃO NUMÉRICA */}
              <View style={styles.inputSection}>
                <Text style={styles.inputLabel}>Severidade Observada (%):</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    ref={inputRef}
                    style={styles.numericInput}
                    value={inputValue}
                    onChangeText={handleInputChange}
                    keyboardType="decimal-pad"
                    placeholder="0.0"
                    placeholderTextColor="#93C5FD"
                    maxLength={6}
                    selectTextOnFocus
                    autoFocus={true}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => handleSaveSeverity(false)}
                  />
                  <Text style={styles.percentSymbol}>%</Text>
                </View>

                {/* ATALHOS RÁPIDOS DE SEVERIDADE */}
                <View style={styles.presetsRow}>
                  {QUICK_SEVERITY_PRESETS.map((val) => (
                    <TouchableOpacity
                      key={`preset_${val}`}
                      style={[
                        styles.presetPill,
                        inputValue === String(val) && styles.presetPillActive,
                      ]}
                      onPress={() => {
                        setInputValue(String(val));
                        handleSaveSeverity(false, val);
                      }}
                    >
                      <Text
                        style={[
                          styles.presetPillText,
                          inputValue === String(val) && styles.presetPillTextActive,
                        ]}
                      >
                        {val}%
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* BOTÕES DE AÇÃO: CONFIRMAR OU DESFOLHA */}
                <View style={styles.actionButtonsRow}>
                  <TouchableOpacity
                    style={styles.defoliatedBtn}
                    onPress={() => handleSaveSeverity(true)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="close-circle" size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={styles.defoliatedBtnText}>Desfolha</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.confirmBtn}
                    onPress={() => handleSaveSeverity(false)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.confirmBtnText}>
                      {currentTaskIndex === tasks.length - 1 ? 'Concluir Parcela' : 'Confirmar ➔'}
                    </Text>
                    <Ionicons name="arrow-forward-circle" size={20} color="#FFF" style={{ marginLeft: 6 }} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={{ color: theme.colors.textSecondary, textAlign: 'center' }}>
                Nenhuma amostra configurada para este ensaio.
              </Text>
            </View>
          )}

          {/* TABELA DE AMOSTRAS DA PARCELA (AUDITORIA EM TEMPO REAL — ALTO CONTRASTE CLARO) */}
          <View style={styles.tableCard}>
            <View style={styles.tableHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="list" size={18} color={theme.colors.primary} style={{ marginRight: 6 }} />
                <Text style={styles.tableTitle}>Amostras da Parcela #{activePlotInfo?.position}</Text>
              </View>
              <Text style={styles.tableCountBadge}>
                {plotStats.evaluatedCount} / {tasks.length}
              </Text>
            </View>

            {tasks.map((t, idx) => {
              const rec = captures.get(t.strataPath);
              const isCurrent = idx === currentTaskIndex;
              const hasRecorded = !!rec;

              let sevLabel = 'Pendente';
              let sevColor = '#000000';
              let badgeBg = '#FFFFFF';
              let badgeBorder = '#0F172A';

              if (hasRecorded) {
                if (rec.is_defoliated === 1) {
                  sevLabel = 'Desfolha';
                  sevColor = '#FFFFFF';
                  badgeBg = '#B91C1C';
                  badgeBorder = '#B91C1C';
                } else if (rec.severity_value !== null) {
                  sevLabel = `${rec.severity_value.toFixed(1)}%`;
                  sevColor = '#FFFFFF';
                  badgeBg = '#047857';
                  badgeBorder = '#047857';
                }
              }

              return (
                <TouchableOpacity
                  key={`task_row_${idx}`}
                  style={[
                    styles.tableRow,
                    idx % 2 === 1 && styles.tableRowAlt,
                    isCurrent && styles.tableRowCurrent,
                  ]}
                  onPress={() => handleSelectTaskFromTable(idx)}
                  activeOpacity={0.7}
                >
                  <View style={styles.tableIndexCol}>
                    <Text
                      style={[
                        styles.tableIndexText,
                        isCurrent && { color: theme.colors.primary, fontWeight: '800' },
                      ]}
                    >
                      {idx + 1}
                    </Text>
                  </View>

                  <View style={styles.tableStrataCol}>
                    <Text
                      style={[
                        styles.tableStrataText,
                        isCurrent && { color: theme.colors.primary, fontWeight: '800' },
                      ]}
                      numberOfLines={1}
                    >
                      {t.strataPath || t.label}
                    </Text>
                  </View>

                  <View style={[styles.tableValueCol, { backgroundColor: badgeBg, borderWidth: 1.5, borderColor: badgeBorder }]}>
                    <Text style={[styles.tableValueText, { color: sevColor }]}>
                      {sevLabel}
                    </Text>
                  </View>

                  <View style={styles.tableActionCol}>
                    <Ionicons
                      name={isCurrent ? 'radio-button-on' : 'pencil-outline'}
                      size={16}
                      color={isCurrent ? theme.colors.primary : theme.colors.textSecondary}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* NAVEGAÇÃO ENTRE PARCELAS */}
          <View style={styles.plotNavRow}>
            <TouchableOpacity
              style={[
                styles.plotNavBtn,
                currentPlotIndexInList <= 0 && styles.plotNavBtnDisabled,
              ]}
              onPress={() => handleNavigatePlot('prev')}
              disabled={currentPlotIndexInList <= 0}
            >
              <Ionicons name="chevron-back" size={18} color="#FFF" style={{ marginRight: 4 }} />
              <Text style={styles.plotNavBtnText}>Parcela Anterior</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.plotNavBtn,
                currentPlotIndexInList >= allPlots.length - 1 && styles.plotNavBtnDisabled,
              ]}
              onPress={() => handleNavigatePlot('next')}
              disabled={currentPlotIndexInList >= allPlots.length - 1}
            >
              <Text style={styles.plotNavBtnText}>Próxima Parcela</Text>
              <Ionicons name="chevron-forward" size={18} color="#FFF" style={{ marginLeft: 4 }} />
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* MODAL DE CONCLUSÃO DA PARCELA (ALTO CONTRASTE CLARO) */}
        <Modal
          visible={showCompletionModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowCompletionModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalIconBox}>
                <Ionicons name="checkmark-circle" size={54} color={theme.colors.success} />
              </View>

              <Text style={styles.modalTitle}>Parcela #{activePlotInfo?.position} Concluída!</Text>
              <Text style={styles.modalSubtitle}>
                Tratamento: T{activePlotInfo?.treatment_number} ({activePlotInfo?.treatment_name})
              </Text>

              <View style={styles.summaryStatsBox}>
                <View style={styles.summaryItem}>
                  <Text style={styles.summaryLabel}>Média de Severidade</Text>
                  <Text style={styles.summaryVal}>{plotStats.averageSeverity || '0.0'}%</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryItem}>
                  <Text style={styles.summaryLabel}>Amostras Avaliadas</Text>
                  <Text style={styles.summaryVal}>
                    {plotStats.validSeverityCount} / {tasks.length}
                  </Text>
                </View>
              </View>

              {plotStats.defoliatedCount > 0 && (
                <Text style={styles.defoliatedWarningText}>
                  ⚠️ {plotStats.defoliatedCount} amostra(s) registrada(s) como desfolha.
                </Text>
              )}

              <View style={styles.modalActionButtons}>
                {currentPlotIndexInList < allPlots.length - 1 ? (
                  <TouchableOpacity
                    style={styles.modalPrimaryBtn}
                    onPress={() => handleNavigatePlot('next')}
                  >
                    <Text style={styles.modalPrimaryBtnText}>Avançar para Próxima Parcela ➔</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={styles.modalPrimaryBtn}
                    onPress={() => {
                      setShowCompletionModal(false);
                      navigation.navigate('PlotGrid');
                    }}
                  >
                    <Text style={styles.modalPrimaryBtnText}>Ensaio Completo! Voltar ao Croqui</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.modalSecondaryBtn}
                  onPress={() => {
                    setShowCompletionModal(false);
                    navigation.navigate('PlotGrid');
                  }}
                >
                  <Text style={styles.modalSecondaryBtnText}>Ver Croqui Geral</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* MODAL DE EDIÇÃO RÁPIDA DO NOME DO TRATAMENTO */}
        <Modal
          visible={showEditTreatmentModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowEditTreatmentModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.editTreatmentCard}>
              <Text style={styles.editTreatmentTitle}>
                Editar Tratamento T{activePlotInfo?.treatment_number}
              </Text>
              <Text style={styles.editTreatmentDesc}>
                O novo nome será atualizado automaticamente em todos os blocos deste ensaio.
              </Text>
              <TextInput
                style={styles.editTreatmentInput}
                value={treatmentNameDraft}
                onChangeText={setTreatmentNameDraft}
                placeholder={`Tratamento ${activePlotInfo?.treatment_number ?? ''}`}
                placeholderTextColor={theme.colors.textSecondary}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={handleSaveTreatmentName}
              />
              <View style={styles.editTreatmentActions}>
                <TouchableOpacity
                  style={styles.editTreatmentCancelBtn}
                  onPress={() => setShowEditTreatmentModal(false)}
                >
                  <Text style={styles.editTreatmentCancelText}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.editTreatmentSaveBtn}
                  onPress={handleSaveTreatmentName}
                >
                  <Text style={styles.editTreatmentSaveText}>Salvar</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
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
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 2,
    borderBottomColor: '#0F172A',
  },
  headerIconBtn: {
    padding: 9,
    borderRadius: 10,
    backgroundColor: theme.colors.primary,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 15,
    color: '#000000',
    fontWeight: '900',
  },
  headerEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    marginLeft: 8,
  },
  headerEditBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  treatmentBanner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 2.5,
    borderColor: theme.colors.primary,
    overflow: 'hidden',
    marginBottom: 12,
    elevation: 3,
  },
  treatmentBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 10,
  },
  treatmentCodePill: {
    backgroundColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  treatmentCodeText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '900',
  },
  treatmentBannerMeta: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  treatmentBannerName: {
    color: '#000000',
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 26,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40,
  },
  progressContainer: {
    marginBottom: 12,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  progressText: {
    fontSize: 13,
    color: '#000000',
    fontWeight: '800',
  },
  avgBadgeText: {
    fontSize: 13,
    color: '#000000',
    fontWeight: '800',
  },
  progressBarTrack: {
    height: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#0F172A',
    borderRadius: 5,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.success,
    borderRadius: 4,
  },
  stratumCard: {
    backgroundColor: '#000000',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#000000',
    elevation: 4,
  },
  emptyCard: {
    backgroundColor: theme.colors.card,
    borderRadius: 14,
    padding: 20,
    borderWidth: 2,
    borderColor: theme.colors.border,
    marginBottom: 16,
  },
  stratumBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#047857',
    paddingVertical: 4,
    paddingHorizontal: 11,
    borderRadius: 10,
    marginBottom: 8,
  },
  stratumBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  stratumPathText: {
    fontSize: 21,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 28,
    marginBottom: 12,
  },
  inputSection: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#60A5FA',
  },
  inputLabel: {
    fontSize: 14,
    color: '#FFFFFF',
    fontWeight: '800',
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
    borderRadius: 12,
    borderWidth: 2.5,
    borderColor: '#38BDF8',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  numericInput: {
    fontSize: 40,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    minWidth: 130,
    paddingVertical: 8,
  },
  percentSymbol: {
    fontSize: 28,
    fontWeight: '900',
    color: '#38BDF8',
    marginLeft: 6,
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 6,
  },
  presetPill: {
    backgroundColor: '#1E293B',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    minWidth: '12%',
    alignItems: 'center',
  },
  presetPillActive: {
    backgroundColor: '#047857',
    borderColor: '#FACC15',
  },
  presetPillText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  presetPillTextActive: {
    color: '#FFFFFF',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  defoliatedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#B91C1C',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  defoliatedBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  confirmBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#047857',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 14,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
  },
  tableCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 2,
    borderColor: '#0F172A',
    marginBottom: 18,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    marginBottom: 8,
    borderBottomWidth: 2,
    borderBottomColor: '#0F172A',
  },
  tableTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#000000',
  },
  tableCountBadge: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  tableRowAlt: {
    backgroundColor: '#F1F5F9',
  },
  tableRowCurrent: {
    backgroundColor: '#DBEAFE',
    borderColor: theme.colors.primary,
    borderWidth: 2,
  },
  tableIndexCol: {
    width: 28,
  },
  tableIndexText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#000000',
  },
  tableStrataCol: {
    flex: 1,
    paddingRight: 8,
  },
  tableStrataText: {
    fontSize: 14,
    color: '#000000',
    fontWeight: '700',
  },
  tableValueCol: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    minWidth: 68,
    alignItems: 'center',
  },
  tableValueText: {
    fontSize: 12,
    fontWeight: '800',
  },
  tableActionCol: {
    width: 24,
    alignItems: 'flex-end',
    marginLeft: 6,
  },
  plotNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  plotNavBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#000000',
  },
  plotNavBtnDisabled: {
    backgroundColor: '#E2E8F0',
    borderColor: '#475569',
    opacity: 0.75,
  },
  plotNavBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 22,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  modalIconBox: {
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.primary,
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  summaryStatsBox: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    width: '100%',
    justifyContent: 'space-around',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  summaryItem: {
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontWeight: '600',
    marginBottom: 4,
  },
  summaryVal: {
    fontSize: 20,
    fontWeight: '800',
    color: '#059669',
  },
  summaryDivider: {
    width: 1,
    backgroundColor: theme.colors.border,
  },
  defoliatedWarningText: {
    fontSize: 12,
    color: '#D97706',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 14,
  },
  modalActionButtons: {
    width: '100%',
    gap: 10,
  },
  modalPrimaryBtn: {
    backgroundColor: theme.colors.primary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  modalSecondaryBtn: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  modalSecondaryBtnText: {
    color: theme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  editTreatmentCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  editTreatmentTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.primary,
    marginBottom: 4,
  },
  editTreatmentDesc: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 14,
    lineHeight: 17,
  },
  editTreatmentInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: theme.colors.textPrimary,
    marginBottom: 16,
  },
  editTreatmentActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  editTreatmentCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  editTreatmentCancelText: {
    color: theme.colors.textPrimary,
    fontWeight: '700',
    fontSize: 13,
  },
  editTreatmentSaveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: theme.colors.primary,
  },
  editTreatmentSaveText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
