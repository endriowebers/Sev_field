import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import * as Sharing from 'expo-sharing';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { db } from '../database';
import { useExperimentStore } from '../store/useExperimentStore';
import {
  buildCroquiBundle,
  buildTeamSyncBundle,
  fetchStructuredCaptures,
  generateDataOnlyZipPackage,
  sanitizeName,
  shareCsvFile,
  shareJsonAsZipFile,
} from '../utils/packageManager';

interface ExportSummary {
  experimentName: string;
  evaluator: string;
  totalPlots: number;
  completedPlots: number;
  totalEvaluations: number;
  defoliationCount: number;
}

export default function ExportScreen({ navigation }: any) {
  const isFocused = useIsFocused();
  const { currentExperimentId, currentExperimentName } = useExperimentStore();
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusText, setExportStatusText] = useState('');
  const [summary, setSummary] = useState<ExportSummary | null>(null);

  useEffect(() => {
    if (!currentExperimentId || !isFocused) return;

    try {
      const exp = db.getFirstSync<any>(
        'SELECT name, evaluator FROM experiments WHERE id = ?',
        currentExperimentId
      );

      const totalPlots =
        db.getFirstSync<{ count: number }>(
          'SELECT count(*) as count FROM plots WHERE experiment_id = ?',
          currentExperimentId
        )?.count || 0;

      const completedPlots =
        db.getFirstSync<{ count: number }>(
          "SELECT count(*) as count FROM plots WHERE experiment_id = ? AND status = 'completed'",
          currentExperimentId
        )?.count || 0;

      const totalEvaluations =
        db.getFirstSync<{ count: number }>(
          'SELECT count(*) as count FROM captures c JOIN plots p ON c.plot_id = p.id WHERE p.experiment_id = ?',
          currentExperimentId
        )?.count || 0;

      const defoliationCount =
        db.getFirstSync<{ count: number }>(
          'SELECT count(*) as count FROM captures c JOIN plots p ON c.plot_id = p.id WHERE p.experiment_id = ? AND c.is_defoliated = 1',
          currentExperimentId
        )?.count || 0;

      setSummary({
        experimentName: exp?.name || currentExperimentName || 'Ensaio',
        evaluator: exp?.evaluator || 'N/A',
        totalPlots,
        completedPlots,
        totalEvaluations,
        defoliationCount,
      });
    } catch (err) {
      console.error(err);
    }
  }, [currentExperimentId, currentExperimentName, isFocused]);

  // 1. Pacote ZIP de dados (~15 KB: metadata.csv 33 cols + croqui_ensaio.json + LEIA_ME)
  const handleExportDataOnlyZip = async () => {
    if (!currentExperimentId) {
      Alert.alert('Aviso', 'Nenhum experimento ativo para exportar.');
      return;
    }

    const rows = fetchStructuredCaptures(currentExperimentId);
    if (rows.length === 0) {
      Alert.alert('Aviso', 'Nenhuma avaliação registrada neste ensaio ainda.');
      return;
    }

    setIsExporting(true);
    setExportProgress(0.1);
    setExportStatusText('Gerando pacote de dados de severidade...');

    try {
      const zipPath = await generateDataOnlyZipPackage(currentExperimentId, (ratio, status) => {
        setExportProgress(ratio);
        setExportStatusText(status);
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(zipPath, {
          mimeType: 'application/zip',
          dialogTitle: 'Exportar Dados de Severidade (.ZIP)',
          UTI: 'public.zip-archive',
        });
      } else {
        Alert.alert('Pacote Gerado!', `Salvo em: ${zipPath}`);
      }
    } catch (err) {
      console.error('Falha ao gerar pacote de dados:', err);
      Alert.alert('Erro', 'Falha ao empacotar dados de severidade.');
    } finally {
      setIsExporting(false);
      setExportProgress(0);
      setExportStatusText('');
    }
  };

  // 2. Compartilhar arquivo .CSV oficial (33 colunas, anexo real)
  const handleExportCsvOnly = async () => {
    if (!currentExperimentId) {
      Alert.alert('Aviso', 'Nenhum experimento ativo para exportar.');
      return;
    }

    const rows = fetchStructuredCaptures(currentExperimentId);
    if (rows.length === 0) {
      Alert.alert('Aviso', 'Nenhuma avaliação registrada neste ensaio.');
      return;
    }

    setIsExporting(true);
    setExportProgress(0.5);
    setExportStatusText('Gerando arquivo metadata.csv...');

    try {
      await shareCsvFile(currentExperimentId);
    } catch (e) {
      console.error(e);
      Alert.alert('Erro', 'Falha ao gerar arquivo CSV.');
    } finally {
      setIsExporting(false);
      setExportProgress(0);
      setExportStatusText('');
    }
  };

  // 3. Compartilhar Croqui como .ZIP ultraleve (~2 KB, 100% compatível com WhatsApp Android e iOS)
  const handleShareExperimentConfig = async () => {
    if (!currentExperimentId) {
      Alert.alert('Aviso', 'Nenhum experimento ativo para compartilhar.');
      return;
    }

    try {
      const bundle = buildCroquiBundle(currentExperimentId);
      const safeName = sanitizeName(bundle.experiment?.name || currentExperimentName || 'Ensaio');
      const fileName = `Croqui_${safeName}.zip`;
      await shareJsonAsZipFile(
        fileName,
        'croqui_ensaio.json',
        bundle,
        `Compartilhar Croqui (${fileName})`
      );
    } catch (e) {
      console.error(e);
      Alert.alert('Erro', 'Não foi possível gerar o arquivo .zip do croqui.');
    }
  };

  // 4. Compartilhar Avaliações para Mesclagem com Colega como .ZIP ultraleve (~2 KB, aceito no WhatsApp)
  const handleShareTeamEvaluations = async () => {
    if (!currentExperimentId) {
      Alert.alert('Aviso', 'Nenhum experimento ativo para sincronizar.');
      return;
    }

    try {
      const syncBundle = buildTeamSyncBundle(currentExperimentId);
      if (syncBundle.totalCaptures === 0) {
        Alert.alert('Aviso', 'Nenhuma avaliação realizada ainda para sincronizar com a equipe.');
        return;
      }

      const safeExp = sanitizeName(syncBundle.experimentName || currentExperimentName || 'Ensaio');
      const safeEval = sanitizeName(syncBundle.evaluator || 'Avaliador');
      const fileName = `Avaliacoes_${safeExp}_${safeEval}.zip`;
      await shareJsonAsZipFile(
        fileName,
        'avaliacoes_equipe.json',
        syncBundle,
        `Sincronizar Avaliações (${fileName})`
      );
    } catch (e) {
      console.error(e);
      Alert.alert('Erro', 'Falha ao gerar o arquivo .zip de sincronização.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.primary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Exportar e Compartilhar</Text>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        <Ionicons name="cloud-upload-outline" size={56} color={theme.colors.primary} style={styles.icon} />
        <Text style={styles.title}>Exportar Dados de Severidade</Text>
        <Text style={styles.desc}>
          Todos os arquivos são compartilhados como anexos reais (.ZIP, .JSON ou .CSV), compatíveis com Android, iOS (PWA), R e Excel.
        </Text>

        {/* Card de Resumo Estatístico */}
        {summary && (
          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>{summary.experimentName}</Text>
            <Text style={styles.summaryEvaluator}>Avaliador: {summary.evaluator}</Text>

            <View style={styles.metricRow}>
              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>
                  {summary.completedPlots}/{summary.totalPlots}
                </Text>
                <Text style={styles.metricLabel}>Parcelas Concluídas</Text>
              </View>

              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>{summary.totalEvaluations}</Text>
                <Text style={styles.metricLabel}>Avaliações Salvas</Text>
              </View>

              <View style={styles.metricItem}>
                <Text style={[styles.metricValue, { color: '#D97706' }]}>
                  {summary.defoliationCount}
                </Text>
                <Text style={styles.metricLabel}>Desfolhas</Text>
              </View>
            </View>
          </View>
        )}

        {/* Pasta Local Persistente */}
        <View style={styles.localPackageBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Ionicons name="folder-open" size={20} color={theme.colors.primary} style={{ marginRight: 8 }} />
            <Text style={styles.localPackageTitle}>Arquivos Gerados Automaticamente</Text>
          </View>
          <Text style={styles.localPackagePath}>
            {`packages/${sanitizeName(summary?.experimentName || 'Ensaio')}_ID${currentExperimentId || 0}/`}
          </Text>
          <Text style={styles.localPackageDesc}>
            • <Text style={{ fontWeight: '700' }}>metadata.csv</Text>: Tabela completa de severidade (33 colunas){'\n'}
            • <Text style={{ fontWeight: '700' }}>croqui_ensaio.json</Text>: Estrutura completa do croqui para equipe
          </Text>
        </View>

        {/* Exportação Principal */}
        {isExporting ? (
          <View style={styles.exportingContainer}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.exportingText}>
              {exportStatusText || 'Empacotando arquivos...'}
            </Text>
            <View style={styles.progressBarBackground}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.max(5, Math.min(100, Math.round(exportProgress * 100)))}%` },
                ]}
              />
            </View>
            <Text style={styles.progressPercentText}>{Math.round(exportProgress * 100)}%</Text>
          </View>
        ) : (
          <View style={{ width: '100%', marginBottom: 14 }}>
            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: '#059669' }]}
              onPress={handleExportDataOnlyZip}
              activeOpacity={0.8}
            >
              <Ionicons name="archive-outline" size={24} color="#FFF" style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.primaryButtonText}>Exportar Dados de Severidade (.ZIP)</Text>
                <Text style={{ color: '#D1FAE5', fontSize: 11, marginTop: 2 }}>
                  Recomendado: CSV + Croqui JSON (~15 KB) para WhatsApp, Drive ou PC
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* Ações Secundárias (todas como arquivos reais compatíveis com WhatsApp) */}
        <View style={styles.secondaryActions}>
          <TouchableOpacity style={styles.secondaryBtn} onPress={handleShareExperimentConfig}>
            <Ionicons name="share-social-outline" size={18} color={theme.colors.primary} />
            <Text style={styles.secondaryBtnText}>Compartilhar Croqui do Ensaio (.ZIP p/ WhatsApp)</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryBtn} onPress={handleShareTeamEvaluations}>
            <Ionicons name="sync-outline" size={18} color={theme.colors.success} />
            <Text style={styles.secondaryBtnText}>Sincronizar Avaliações com Colega (.ZIP p/ WhatsApp)</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryBtn} onPress={handleExportCsvOnly}>
            <Ionicons name="document-text-outline" size={18} color={theme.colors.primary} />
            <Text style={styles.secondaryBtnText}>Compartilhar apenas Tabela (.CSV)</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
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
    padding: theme.spacing.md,
    borderBottomWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  backButton: {
    padding: theme.spacing.sm,
    marginRight: theme.spacing.sm,
  },
  headerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: theme.colors.primary,
  },
  container: {
    padding: theme.spacing.lg,
    alignItems: 'center',
  },
  icon: {
    marginTop: 6,
    marginBottom: theme.spacing.sm,
  },
  title: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 19,
    color: theme.colors.textPrimary,
    marginBottom: 6,
    textAlign: 'center',
  },
  desc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
  },
  summaryCard: {
    width: '100%',
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 14,
  },
  summaryTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  summaryEvaluator: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 2,
    marginBottom: 14,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    paddingTop: 12,
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricValue: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  metricLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 10,
    color: theme.colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  primaryButton: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.input,
    width: '100%',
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
  },
  exportingContainer: {
    alignItems: 'center',
    marginVertical: 20,
    width: '100%',
  },
  exportingText: {
    fontFamily: theme.typography.fontFamily.body,
    color: theme.colors.primary,
    marginTop: theme.spacing.md,
    fontWeight: 'bold',
    fontSize: 13,
  },
  secondaryActions: {
    width: '100%',
    gap: 10,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 13,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.input,
    gap: 8,
  },
  secondaryBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  localPackageBox: {
    width: '100%',
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    borderWidth: 2,
    borderColor: theme.colors.border,
    marginBottom: 16,
  },
  localPackageTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 13,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  localPackagePath: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: theme.colors.textPrimary,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 4,
    marginTop: 6,
    marginBottom: 8,
  },
  localPackageDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    lineHeight: 18,
  },
  progressBarBackground: {
    width: '85%',
    height: 8,
    backgroundColor: theme.colors.border,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: 10,
    marginBottom: 4,
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
    borderRadius: 4,
  },
  progressPercentText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
});
