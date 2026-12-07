import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { StratumLevel } from '../types/stratification';

interface Props {
  levels: StratumLevel[];
  plotLabel?: string;
  totalPlots?: number;
}

// Cores temáticas harmônicas para cada profundidade de estrato
const LEVEL_COLORS = [
  { bg: '#EFF6FF', border: '#93C5FD', text: '#1E40AF', badge: '#DBEAFE', icon: 'layers' },
  { bg: '#F0FDF4', border: '#86EFAC', text: '#166534', badge: '#DCFCE7', icon: 'leaf' },
  { bg: '#FEF3C7', border: '#FCD34D', text: '#92400E', badge: '#FDE68A', icon: 'bookmark' },
  { bg: '#F3E8FF', border: '#D8B4FE', text: '#6B21A8', badge: '#EDE9FE', icon: 'git-commit' },
  { bg: '#FFF1F2', border: '#FECDD3', text: '#9F1239', badge: '#FFE4E6', icon: 'ellipse' },
];

export const NestedStratificationDiagram: React.FC<Props> = ({
  levels,
  plotLabel = 'Parcela P01',
  totalPlots = 20,
}) => {
  const validLevels = levels.filter((lvl) => lvl.items && lvl.items.length > 0);

  // Calcula o total de fotos por parcela
  const photosPerPlot = validLevels.reduce((acc, lvl) => acc * Math.max(1, lvl.items.length), 1);
  const totalPhotosExperiment = photosPerPlot * totalPlots;

  // Renderiza recursivamente caixas dentro de caixas
  const renderLevelBoxes = (levelIdx: number, parentPath: string = ''): React.ReactNode => {
    if (levelIdx >= validLevels.length) return null;

    const currentLevel = validLevels[levelIdx];
    const colorStyle = LEVEL_COLORS[levelIdx % LEVEL_COLORS.length];
    const isLeaf = levelIdx === validLevels.length - 1;
    const isDeep = levelIdx >= 2;

    // Para evitar caixas minúsculas ilegíveis quando há muitos itens, limitamos a pré-visualização a 3 itens
    const maxPreview = isDeep ? 2 : 3;
    const previewItems = currentLevel.items.slice(0, maxPreview);
    const hiddenCount = currentLevel.items.length - previewItems.length;

    return (
      <View style={[styles.levelChildrenContainer, isDeep && styles.levelChildrenContainerDeep]}>
        {previewItems.map((item, itemIdx) => {
          const itemKey = `${levelIdx}_${itemIdx}_${item}`;
          return (
            <View
              key={itemKey}
              style={[
                styles.levelBox,
                {
                  backgroundColor: colorStyle.bg,
                  borderColor: colorStyle.border,
                },
                isLeaf && styles.leafBox,
                isDeep && styles.deepBox,
              ]}
            >
              {/* Cabeçalho da Caixinha */}
              <View style={styles.boxHeaderRow}>
                <View style={[styles.boxBadge, { backgroundColor: colorStyle.badge }]}>
                  <Text style={[styles.boxBadgeText, { color: colorStyle.text }]}>
                    N{levelIdx + 1}
                  </Text>
                </View>
                <Text
                  style={[styles.boxLabelText, { color: colorStyle.text }]}
                  numberOfLines={1}
                >
                  {item}
                </Text>
              </View>

              {/* Sub-estrato dentro deste estrato (recursão) */}
              {!isLeaf && (
                <View style={styles.nestedChildWrapper}>
                  {renderLevelBoxes(levelIdx + 1, `${parentPath} › ${item}`)}
                </View>
              )}
            </View>
          );
        })}

        {/* Indicador de mais itens se ultrapassar o limite de exibição */}
        {hiddenCount > 0 && (
          <View style={[styles.moreItemsChip, { borderColor: colorStyle.border }]}>
            <Text style={[styles.moreItemsText, { color: colorStyle.text }]}>
              + {hiddenCount} {currentLevel.name.toLowerCase()}...
            </Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Título e Fórmula de Multiplicação */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="git-network-outline" size={20} color={theme.colors.primary} />
          <Text style={styles.title}>Diagrama de Estratificação da Parcela</Text>
        </View>
        <Text style={styles.subtitle}>
          Visualização esquemática das caixinhas de amostragem aninhadas:
        </Text>
      </View>

      {/* Trilha dos Níveis */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.trailScroll}>
        <View style={styles.trailContainer}>
          <View style={styles.trailPillRoot}>
            <Ionicons name="grid" size={12} color="#FFF" />
            <Text style={styles.trailPillRootText}>Parcela</Text>
          </View>

          {validLevels.map((lvl, idx) => {
            const col = LEVEL_COLORS[idx % LEVEL_COLORS.length];
            return (
              <React.Fragment key={lvl.id || idx}>
                <Ionicons name="chevron-forward" size={14} color={theme.colors.textSecondary} />
                <View style={[styles.trailPill, { backgroundColor: col.badge, borderColor: col.border }]}>
                  <Text style={[styles.trailPillText, { color: col.text }]}>
                    N{idx + 1}: {lvl.name} ({lvl.items.length})
                  </Text>
                </View>
              </React.Fragment>
            );
          })}
        </View>
      </ScrollView>

      {/* Caixa Master da Parcela (Caixa Externa que contém todos os estratos) */}
      <View style={styles.masterPlotBox}>
        {/* Cabeçalho da Parcela */}
        <View style={styles.masterPlotHeader}>
          <View style={styles.masterPlotBadge}>
            <Ionicons name="leaf" size={14} color="#FFF" />
            <Text style={styles.masterPlotBadgeText}>{plotLabel}</Text>
          </View>
          <Text style={styles.masterPlotTag}>Unidade Amostral Primária</Text>
        </View>

        {/* Conteúdo Aninhado */}
        {validLevels.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="cube-outline" size={32} color={theme.colors.textSecondary} />
            <Text style={styles.emptyStateText}>
              Nenhum estrato definido. Adicione níveis abaixo para visualizar as caixas.
            </Text>
          </View>
        ) : (
          <View style={styles.nestedRoot}>
            {renderLevelBoxes(0)}
          </View>
        )}
      </View>

      {/* Rodapé com Cálculo Matemático de Amostragem */}
      <View style={styles.calcFooter}>
        <View style={styles.calcFormulaRow}>
          <Ionicons name="calculator-outline" size={18} color={theme.colors.primary} />
          <Text style={styles.calcFormulaText}>
            1 Parcela = {validLevels.map((l) => `${l.items.length} ${l.name}`).join(' × ')}
          </Text>
        </View>
        <View style={styles.calcBadgeRow}>
          <View style={styles.statBadge}>
            <Text style={styles.statBadgeVal}>{photosPerPlot}</Text>
            <Text style={styles.statBadgeLabel}>fotos / parcela</Text>
          </View>
          <Text style={styles.statMultiplier}>×</Text>
          <View style={styles.statBadge}>
            <Text style={styles.statBadgeVal}>{totalPlots}</Text>
            <Text style={styles.statBadgeLabel}>parcelas no croqui</Text>
          </View>
          <Text style={styles.statMultiplier}>=</Text>
          <View style={[styles.statBadge, styles.statBadgeTotal]}>
            <Text style={[styles.statBadgeVal, styles.statBadgeValTotal]}>
              {totalPhotosExperiment}
            </Text>
            <Text style={[styles.statBadgeLabel, styles.statBadgeLabelTotal]}>
              total no ensaio
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    marginVertical: theme.spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  header: {
    marginBottom: theme.spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    marginLeft: 8,
    fontFamily: theme.typography.fontFamily.body,
  },
  subtitle: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontFamily: theme.typography.fontFamily.body,
  },
  trailScroll: {
    marginVertical: 8,
  },
  trailContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trailPillRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    gap: 4,
  },
  trailPillRootText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '700',
  },
  trailPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  trailPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  masterPlotBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: theme.colors.primary,
    padding: 12,
    marginTop: 6,
    marginBottom: 12,
    borderStyle: 'dashed',
  },
  masterPlotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  masterPlotBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  masterPlotBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  masterPlotTag: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    fontStyle: 'italic',
  },
  nestedRoot: {
    width: '100%',
  },
  levelChildrenContainer: {
    width: '100%',
    gap: 8,
  },
  levelChildrenContainerDeep: {
    gap: 6,
  },
  levelBox: {
    borderRadius: 10,
    borderWidth: 1.5,
    padding: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  leafBox: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  deepBox: {
    padding: 6,
    borderRadius: 8,
  },
  boxHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 6,
  },
  boxBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  boxBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  boxLabelText: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  nestedChildWrapper: {
    marginTop: 6,
    paddingLeft: 6,
    borderLeftWidth: 2,
    borderLeftColor: 'rgba(0,0,0,0.06)',
  },
  moreItemsChip: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    backgroundColor: '#FFFFFF',
    marginTop: 4,
  },
  moreItemsText: {
    fontSize: 11,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyStateText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  calcFooter: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  calcFormulaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calcFormulaText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textPrimary,
    flex: 1,
  },
  calcBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statBadge: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    flex: 1,
  },
  statBadgeTotal: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
    flex: 1.2,
  },
  statBadgeVal: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  statBadgeValTotal: {
    color: '#FFFFFF',
  },
  statBadgeLabel: {
    fontSize: 9,
    color: theme.colors.textSecondary,
    textAlign: 'center',
  },
  statBadgeLabelTotal: {
    color: '#E0E7FF',
  },
  statMultiplier: {
    fontSize: 14,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
    marginHorizontal: 4,
  },
});
