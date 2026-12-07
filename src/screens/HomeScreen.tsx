import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { useExperimentStore } from '../store/useExperimentStore';
import { db } from '../database';
import {
  ensureBuiltInCroquisSeeded,
  importBundleText,
  readJsonTextFromPickedFile,
} from '../utils/experimentManager';
import { BUILTIN_CROQUIS } from '../data/builtinCroquis';
import { EditTreatmentsModal } from '../components/EditTreatmentsModal';
import { ResetEvaluationModal } from '../components/ResetEvaluationModal';

interface ExperimentItem {
  id: number;
  name: string;
  evaluator: string;
  date: string;
  crop: string;
  target: string;
  completed_plots?: number;
  total_plots?: number;
}

export default function HomeScreen({ navigation }: any) {
  const isFocused = useIsFocused();
  const { currentExperimentId, currentExperimentName, startExperiment } = useExperimentStore();
  const [experiments, setExperiments] = useState<ExperimentItem[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showEditTreatmentsModal, setShowEditTreatmentsModal] = useState(false);
  const [showResetEvalModal, setShowResetEvalModal] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importCustomName, setImportCustomName] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (isFocused) {
      ensureBuiltInCroquisSeeded();
      loadExperiments();
    }
  }, [currentExperimentId, isFocused]);

  const loadExperiments = () => {
    try {
      const list = db.getAllSync<ExperimentItem>(
        `SELECT 
           e.id, e.name, e.evaluator, e.date, e.crop, e.target,
           (SELECT COUNT(*) FROM plots p WHERE p.experiment_id = e.id AND p.status = 'completed') as completed_plots,
           (SELECT COUNT(*) FROM plots p WHERE p.experiment_id = e.id) as total_plots
         FROM experiments e
         ORDER BY e.id DESC`
      );
      setExperiments(list);

      if (!currentExperimentId && list.length > 0) {
        startExperiment(list[0].id, list[0].name);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const finalizeImportResult = (rawText: string) => {
    const result = importBundleText(rawText, currentExperimentId, importCustomName.trim() || undefined);

    if (result.kind === 'sync') {
      setShowImportModal(false);
      setImportJsonText('');
      setImportCustomName('');
      loadExperiments();
      Alert.alert(
        'Sincronização Concluída!',
        `Foram mescladas ${result.insertedCount} avaliações de "${result.evaluator}" em "${result.experimentName}".\n\nO croqui e o status das parcelas foram atualizados.`
      );
      return;
    }

    startExperiment(result.experimentId, result.experimentName);
    setShowImportModal(false);
    setImportJsonText('');
    setImportCustomName('');
    loadExperiments();
    Alert.alert(
      'Croqui Importado!',
      `"${result.experimentName}" foi importado zerado com ${result.plotsCount} parcelas, pronto para avaliação.`
    );
  };

  const handlePickImportFile = async () => {
    setIsImporting(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'application/zip', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) {
        return;
      }

      const file = res.assets[0];
      const jsonText = await readJsonTextFromPickedFile(file.uri, file.name || '');
      finalizeImportResult(jsonText);
    } catch (err: any) {
      console.error('Erro ao importar arquivo:', err);
      Alert.alert(
        'Erro na Importação',
        err?.message || 'Não foi possível ler o arquivo selecionado (.json ou .zip).'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportSharedText = () => {
    if (!importJsonText.trim()) {
      Alert.alert('Aviso', 'Selecione um arquivo .json/.zip acima ou cole o código JSON completo.');
      return;
    }

    setIsImporting(true);
    try {
      finalizeImportResult(importJsonText);
    } catch (err: any) {
      Alert.alert('Erro na Importação', err?.message || 'Falha ao importar JSON de configuração.');
    } finally {
      setIsImporting(false);
    }
  };

  const activeExp = experiments.find((e) => e.id === currentExperimentId);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>Avaliação Visual a Campo</Text>
            <Text style={styles.appName}>SevField</Text>
          </View>
          <TouchableOpacity
            style={styles.settingsButton}
            onPress={() => setShowImportModal(true)}
            accessibilityLabel="Importar Croqui ou Avaliações"
          >
            <Ionicons name="download-outline" size={22} color={theme.colors.primary} />
          </TouchableOpacity>
        </View>

        {/* Status Card do Experimento Ativo */}
        <View style={styles.statusCard}>
          <View style={styles.statusHeader}>
            <Ionicons name="leaf-outline" size={24} color={theme.colors.success} />
            <Text style={styles.statusTitle}>Ensaio Selecionado</Text>
          </View>

          {currentExperimentId ? (
            <>
              <Text style={styles.statusSubtitle}>
                {currentExperimentName}
                {activeExp?.evaluator ? ` • ${activeExp.evaluator}` : ''}
                {activeExp?.total_plots
                  ? ` • ${activeExp.completed_plots ?? 0}/${activeExp.total_plots} parcelas`
                  : ''}
              </Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.primaryButton, { flex: 1, marginRight: 8 }]}
                  onPress={() => navigation.navigate('PlotGrid')}
                >
                  <Text style={styles.primaryButtonText}>Abrir Croqui</Text>
                  <Ionicons name="grid-outline" size={18} color={theme.colors.card} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryButton, { backgroundColor: '#334155' }]}
                  onPress={() => navigation.navigate('NewExperiment')}
                  accessibilityLabel="Novo Experimento"
                >
                  <Ionicons name="add" size={22} color="#FFF" />
                </TouchableOpacity>
              </View>

              <View style={styles.secondaryQuickRow}>
                <TouchableOpacity
                  style={styles.secondaryQuickBtn}
                  onPress={() => setShowEditTreatmentsModal(true)}
                >
                  <Ionicons name="create-outline" size={16} color={theme.colors.primary} />
                  <Text style={styles.secondaryQuickText}>Editar Tratamentos</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.secondaryQuickBtn, styles.secondaryQuickBtnReset]}
                  onPress={() => setShowResetEvalModal(true)}
                >
                  <Ionicons name="refresh-circle-outline" size={17} color="#059669" />
                  <Text style={[styles.secondaryQuickText, { color: '#065F46' }]}>
                    Nova Av. / Zerar
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.statusSubtitle}>Nenhum experimento configurado.</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.primaryButton, { flex: 1, marginRight: 8 }]}
                  onPress={() => navigation.navigate('NewExperiment')}
                >
                  <Text style={styles.primaryButtonText}>Novo Experimento</Text>
                  <Ionicons name="add-circle-outline" size={20} color={theme.colors.card} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryButton, { backgroundColor: '#059669' }]}
                  onPress={() => setShowImportModal(true)}
                >
                  <Ionicons name="download-outline" size={20} color="#FFF" />
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>

        {/* Lista de Ensaios Existentes para Alternar */}
        {experiments.length > 1 && (
          <View style={styles.experimentsBox}>
            <Text style={styles.sectionSubtitle}>Ensaios Cadastrados ({experiments.length})</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {experiments.map((exp) => (
                <TouchableOpacity
                  key={exp.id}
                  style={[
                    styles.expChip,
                    exp.id === currentExperimentId && styles.expChipActive,
                  ]}
                  onPress={() => startExperiment(exp.id, exp.name)}
                >
                  <Text
                    style={[
                      styles.expChipText,
                      exp.id === currentExperimentId && styles.expChipTextActive,
                    ]}
                  >
                    {exp.name}
                    {typeof exp.total_plots === 'number' && exp.total_plots > 0
                      ? ` (${exp.completed_plots ?? 0}/${exp.total_plots})`
                      : ''}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Ações Rápidas (100% focadas em Coleta Visual de Severidade) */}
        <Text style={styles.sectionTitle}>Ações Rápidas</Text>
        <View style={styles.grid}>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => navigation.navigate('PlotGrid')}
          >
            <View style={[styles.iconContainer, { backgroundColor: '#0B1F6A' }]}>
              <Ionicons name="grid-outline" size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.actionTitle}>Avaliar Parcelas</Text>
            <Text style={styles.actionDesc}>Croqui & Severidade (%)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => navigation.navigate('Export')}
          >
            <View style={[styles.iconContainer, { backgroundColor: '#047857' }]}>
              <Ionicons name="cloud-upload-outline" size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.actionTitle}>Exportar Dados</Text>
            <Text style={styles.actionDesc}>ZIP, CSV & Croqui JSON</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => setShowImportModal(true)}
          >
            <View style={[styles.iconContainer, { backgroundColor: '#B45309' }]}>
              <Ionicons name="folder-open-outline" size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.actionTitle}>Importar Ensaio</Text>
            <Text style={styles.actionDesc}>Arquivo .JSON ou .ZIP</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => navigation.navigate('NewExperiment')}
          >
            <View style={[styles.iconContainer, { backgroundColor: '#6D28D9' }]}>
              <Ionicons name="add-circle-outline" size={28} color="#FFFFFF" />
            </View>
            <Text style={styles.actionTitle}>Novo Ensaio</Text>
            <Text style={styles.actionDesc}>Croqui DBC ou DIC</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal: Importar Ensaio ou Sincronização (.json, .zip ou texto) */}
      <Modal
        visible={showImportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowImportModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Importar Croqui ou Equipe</Text>
              <TouchableOpacity onPress={() => setShowImportModal(false)}>
                <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.helperText}>
              Os croquis oficiais já vêm embutidos offline abaixo. Você também pode importar arquivos{' '}
              <Text style={{ fontWeight: '800' }}>.ZIP</Text> ou{' '}
              <Text style={{ fontWeight: '800' }}>.JSON</Text> (ou tocar direto no arquivo no WhatsApp → Abrir com SevField).
            </Text>

            <Text style={styles.inputFieldLabel}>Croquis Pré-carregados (100% Offline):</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              {BUILTIN_CROQUIS.map((item) => (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.secondaryQuickBtn, styles.secondaryQuickBtnReset, { paddingVertical: 10 }]}
                  onPress={() => {
                    try {
                      finalizeImportResult(JSON.stringify(item.data));
                    } catch (err: any) {
                      Alert.alert('Erro', err?.message || 'Falha ao carregar croqui embutido.');
                    }
                  }}
                >
                  <Text style={[styles.secondaryQuickText, { color: '#047857', fontWeight: '800' }]}>
                    + {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.inputFieldLabel}>Nome opcional ao importar croqui:</Text>
            <TextInput
              style={styles.singleInput}
              placeholder="Deixe vazio para manter o nome original"
              placeholderTextColor={theme.colors.textSecondary}
              value={importCustomName}
              onChangeText={setImportCustomName}
            />

            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: '#059669', marginBottom: 14 }]}
              onPress={handlePickImportFile}
              disabled={isImporting}
            >
              {isImporting ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <Ionicons name="document-attach-outline" size={20} color="#FFF" style={{ marginRight: 8 }} />
                  <Text style={styles.primaryButtonText}>Selecionar Arquivo (.JSON ou .ZIP)</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={styles.dividerLabel}>— ou cole o texto JSON completo abaixo —</Text>

            <TextInput
              style={styles.jsonInput}
              multiline
              numberOfLines={5}
              placeholder="Cole o JSON completo aqui..."
              placeholderTextColor={theme.colors.textSecondary}
              value={importJsonText}
              onChangeText={setImportJsonText}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: '#E2E8F0' }]}
                onPress={() => setShowImportModal(false)}
                disabled={isImporting}
              >
                <Text style={{ fontWeight: 'bold', color: theme.colors.textPrimary }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: theme.colors.primary }]}
                onPress={handleImportSharedText}
                disabled={isImporting}
              >
                <Text style={{ fontWeight: 'bold', color: '#FFF' }}>Importar Texto</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Editar Nomes dos Tratamentos */}
      <EditTreatmentsModal
        visible={showEditTreatmentsModal}
        experimentId={currentExperimentId}
        experimentName={currentExperimentName}
        onClose={() => setShowEditTreatmentsModal(false)}
        onSaved={loadExperiments}
      />

      {/* Modal: Nova Avaliação / Zerar Avaliação */}
      <ResetEvaluationModal
        visible={showResetEvalModal}
        experimentId={currentExperimentId}
        experimentName={currentExperimentName}
        onClose={() => setShowResetEvalModal(false)}
        onCompleted={(targetExpId, targetExpName) => {
          startExperiment(targetExpId, targetExpName);
          loadExperiments();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  container: {
    padding: theme.spacing.lg,
    paddingTop: theme.spacing.xl,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
    marginTop: 10,
  },
  greeting: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  appName: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 32,
    color: theme.colors.primary,
  },
  settingsButton: {
    padding: 10,
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.input,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  statusCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  statusTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 17,
    color: theme.colors.textPrimary,
    marginLeft: 8,
  },
  statusSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.md,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  secondaryQuickRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  secondaryQuickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#0B1F6A',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 8,
    gap: 5,
  },
  secondaryQuickBtnReset: {
    backgroundColor: '#DCFCE7',
    borderColor: '#047857',
  },
  secondaryQuickText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  primaryButton: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.input,
  },
  primaryButtonText: {
    fontFamily: theme.typography.fontFamily.body,
    color: theme.colors.card,
    fontSize: 14,
    fontWeight: 'bold',
    marginRight: 6,
  },
  experimentsBox: {
    marginBottom: theme.spacing.md,
  },
  sectionSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 6,
    fontWeight: '600',
  },
  expChip: {
    backgroundColor: theme.colors.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginRight: 8,
  },
  expChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  expChipText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  expChipTextActive: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  sectionTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.sm,
    marginTop: 6,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  actionCard: {
    backgroundColor: theme.colors.card,
    width: '48%',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 12,
  },
  iconContainer: {
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  actionTitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 15,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
    marginBottom: 2,
    textAlign: 'center',
  },
  actionDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.65)',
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
    marginBottom: 8,
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
  },
  helperText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 12,
    lineHeight: 17,
  },
  inputFieldLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    marginBottom: 4,
  },
  singleInput: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: theme.borderRadius.input,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textPrimary,
    marginBottom: 12,
  },
  dividerLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginBottom: 8,
  },
  jsonInput: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.input,
    padding: 10,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textPrimary,
    height: 100,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 14,
  },
  modalBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: theme.borderRadius.input,
    marginLeft: 10,
  },
});
