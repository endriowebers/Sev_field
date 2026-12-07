import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import {
  ExperimentEvaluationStats,
  cloneExperimentForNewEvaluation,
  getExperimentEvaluationStats,
  resetExperimentEvaluations,
  suggestNextEvaluationName,
} from '../utils/experimentManager';

interface ResetEvaluationModalProps {
  visible: boolean;
  experimentId: number | null;
  experimentName?: string | null;
  onClose: () => void;
  onCompleted: (targetExpId: number, targetExpName: string, mode: 'clone' | 'reset') => void;
}

export function ResetEvaluationModal({
  visible,
  experimentId,
  experimentName,
  onClose,
  onCompleted,
}: ResetEvaluationModalProps) {
  const [mode, setMode] = useState<'clone' | 'reset'>('clone');
  const [stats, setStats] = useState<ExperimentEvaluationStats | null>(null);
  const [newEvalName, setNewEvalName] = useState('');
  const [newEvaluator, setNewEvaluator] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (visible && experimentId) {
      const s = getExperimentEvaluationStats(experimentId);
      setStats(s);
      setMode('clone');
      setNewEvalName(suggestNextEvaluationName(s?.name || experimentName || 'Ensaio'));
      setNewEvaluator(s?.evaluator || '');
    }
  }, [visible, experimentId, experimentName]);

  const handleCloneNewEvaluation = async () => {
    if (!experimentId) return;
    if (!newEvalName.trim()) {
      Alert.alert('Nome Obrigatório', 'Informe um nome para a nova avaliação (ex: Soja_ex2 - Av. 2).');
      return;
    }

    setIsProcessing(true);
    try {
      const created = await cloneExperimentForNewEvaluation(experimentId, {
        newName: newEvalName.trim(),
        evaluator: newEvaluator.trim(),
      });
      onCompleted(created.id, created.name, 'clone');
      onClose();
      Alert.alert(
        'Nova Avaliação Criada!',
        `"${created.name}" foi criada zerada com exatamente o mesmo croqui (${stats?.totalPlots || 0} parcelas e ${stats?.treatmentCount || 0} tratamentos).\n\nA avaliação anterior continua salva no histórico do app.`
      );
    } catch (err) {
      console.error('Erro ao clonar avaliação:', err);
      Alert.alert('Erro', 'Não foi possível criar a nova avaliação.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmResetCurrent = () => {
    if (!experimentId) return;

    Alert.alert(
      'Zerar Avaliação Atual?',
      `Tem certeza que deseja apagar as ${stats?.totalCaptures ?? 0} notas/registros de "${stats?.name || experimentName}"?\n\nTodas as ${stats?.totalPlots ?? 0} parcelas voltarão para Pendente (0%), mantendo o croqui e os tratamentos intactos.\n\nEsta ação não pode ser desfeita.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sim, Zerar Tudo',
          style: 'destructive',
          onPress: async () => {
            setIsProcessing(true);
            try {
              await resetExperimentEvaluations(experimentId);
              const expName = stats?.name || experimentName || 'Ensaio';
              onCompleted(experimentId, expName, 'reset');
              onClose();
              Alert.alert(
                'Avaliação Zerada!',
                `Todas as parcelas de "${expName}" foram zeradas e estão prontas para uma nova avaliação com o mesmo croqui.`
              );
            } catch (err) {
              console.error('Erro ao zerar avaliação:', err);
              Alert.alert('Erro', 'Não foi possível zerar os registros da avaliação.');
            } finally {
              setIsProcessing(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.modalCard}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Nova Avaliação / Zerar</Text>
              <Text style={styles.modalSubtitle} numberOfLines={1}>
                Base: {stats?.name || experimentName || 'Ensaio Ativo'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} disabled={isProcessing}>
              <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* Resumo da Estrutura */}
            {stats && (
              <View style={styles.statsBar}>
                <View style={styles.statItem}>
                  <Text style={styles.statVal}>{stats.totalPlots}</Text>
                  <Text style={styles.statLbl}>Parcelas</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={styles.statVal}>{stats.treatmentCount}</Text>
                  <Text style={styles.statLbl}>Tratamentos</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={[styles.statVal, { color: theme.colors.success }]}>
                    {stats.completedPlots}/{stats.totalPlots}
                  </Text>
                  <Text style={styles.statLbl}>Concluídas</Text>
                </View>
              </View>
            )}

            {/* Seletor de Modo */}
            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'clone' && styles.modeTabActive]}
                onPress={() => setMode('clone')}
                disabled={isProcessing}
              >
                <Ionicons
                  name="copy-outline"
                  size={16}
                  color={mode === 'clone' ? '#FFF' : theme.colors.textSecondary}
                />
                <Text style={[styles.modeTabText, mode === 'clone' && styles.modeTabTextActive]}>
                  Nova Avaliação
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modeTab, mode === 'reset' && styles.modeTabDangerActive]}
                onPress={() => setMode('reset')}
                disabled={isProcessing}
              >
                <Ionicons
                  name="refresh-outline"
                  size={16}
                  color={mode === 'reset' ? '#FFF' : theme.colors.textSecondary}
                />
                <Text style={[styles.modeTabText, mode === 'reset' && styles.modeTabTextActive]}>
                  Zerar Atual
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'clone' ? (
              <View>
                <View style={styles.infoBox}>
                  <Ionicons name="shield-checkmark-outline" size={20} color="#059669" style={{ marginRight: 8, marginTop: 2 }} />
                  <Text style={styles.infoBoxText}>
                    <Text style={{ fontWeight: '700' }}>Recomendado:</Text> Clona exatamente o mesmo croqui (blocos, parcelas, tratamentos e estratificação) já zerado para uma nova rodada, mantendo a avaliação anterior preservada no app.
                  </Text>
                </View>

                <Text style={styles.inputLabel}>Nome da Nova Avaliação</Text>
                <TextInput
                  style={styles.textInput}
                  value={newEvalName}
                  onChangeText={setNewEvalName}
                  placeholder="Ex: Soja_ex2 - Av. 2"
                  placeholderTextColor={theme.colors.textSecondary}
                />

                <Text style={styles.inputLabel}>Avaliador</Text>
                <TextInput
                  style={styles.textInput}
                  value={newEvaluator}
                  onChangeText={setNewEvaluator}
                  placeholder="Nome do avaliador"
                  placeholderTextColor={theme.colors.textSecondary}
                />

                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: '#059669' }]}
                  onPress={handleCloneNewEvaluation}
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <>
                      <Ionicons name="add-circle-outline" size={20} color="#FFF" style={{ marginRight: 8 }} />
                      <Text style={styles.actionBtnText}>Criar Nova Avaliação Zerada</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View>
                <View style={styles.warningBox}>
                  <Ionicons name="warning-outline" size={22} color="#DC2626" style={{ marginRight: 8, marginTop: 2 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.warningTitle}>Zerar Dados Deste Ensaio</Text>
                    <Text style={styles.warningText}>
                      Apaga permanentemente os{' '}
                      <Text style={{ fontWeight: '700' }}>{stats?.totalCaptures ?? 0} registros</Text> de avaliação já coletados e volta todas as{' '}
                      <Text style={{ fontWeight: '700' }}>{stats?.totalPlots ?? 0} parcelas</Text> para Pendente (0%).{'\n\n'}
                      O croqui, os nomes dos tratamentos e a estratificação continuam idênticos.{'\n\n'}
                      Certifique-se de já ter exportado os dados da avaliação anterior antes de zerar!
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: '#DC2626' }]}
                  onPress={handleConfirmResetCurrent}
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <ActivityIndicator color="#FFF" />
                  ) : (
                    <>
                      <Ionicons name="trash-outline" size={19} color="#FFF" style={{ marginRight: 8 }} />
                      <Text style={styles.actionBtnText}>Zerar Avaliação Atual</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity style={styles.cancelLink} onPress={onClose} disabled={isProcessing}>
              <Text style={styles.cancelLinkText}>Cancelar</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: 18,
    maxHeight: '88%',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  modalSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    marginLeft: 8,
  },
  statsBar: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 10,
    marginBottom: 14,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statVal: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 15,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  statLbl: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    backgroundColor: theme.colors.border,
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
    gap: 6,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 9,
    gap: 6,
  },
  modeTabActive: {
    backgroundColor: '#059669',
  },
  modeTabDangerActive: {
    backgroundColor: '#DC2626',
  },
  modeTabText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  modeTabTextActive: {
    color: '#FFF',
  },
  infoBox: {
    flexDirection: 'row',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  infoBoxText: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: '#065F46',
    lineHeight: 17,
  },
  warningBox: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  warningTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: '#991B1B',
    fontWeight: 'bold',
    marginBottom: 4,
  },
  warningText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 17,
  },
  inputLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    marginBottom: 5,
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    color: theme.colors.textPrimary,
    marginBottom: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 4,
  },
  actionBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    fontWeight: 'bold',
    color: '#FFF',
  },
  cancelLink: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 4,
  },
  cancelLinkText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },
});
