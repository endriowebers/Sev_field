import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Dimensions,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { shareGabaritoHtml, shareManualHtml } from '../utils/docsTemplates';

const { width } = Dimensions.get('window');

interface ThemeOption {
  key: string;
  name: string;
  sub: string;
  bg: string;
  ruler: string;
  label: string;
  cross: string;
}

const FIELD_THEMES: ThemeOption[] = [
  {
    key: 'gray',
    name: 'Cinza 18% Neutro',
    sub: 'Recomendado Campo: Anti-reflexo e camufla terra vermelha',
    bg: '#6B7280',
    ruler: '#FFFFFF',
    label: '#FFFFFF',
    cross: 'rgba(255,255,255,0.45)',
  },
  {
    key: 'dark',
    name: 'Grafite Escuro',
    sub: 'Alto contraste para folhas sadias e lesões amarelas',
    bg: '#1E293B',
    ruler: '#E2E8F0',
    label: '#E2E8F0',
    cross: 'rgba(255,255,255,0.35)',
  },
  {
    key: 'blue',
    name: 'Azul Cromático',
    sub: 'Separação espectral ideal para thresholding HSV / Lab',
    bg: '#1D4ED8',
    ruler: '#FFFFFF',
    label: '#FFFFFF',
    cross: 'rgba(255,255,255,0.45)',
  },
  {
    key: 'white',
    name: 'Branco Técnico',
    sub: 'Padrão laboratorial para bancada limpa',
    bg: '#FFFFFF',
    ruler: '#0F172A',
    label: '#0F172A',
    cross: 'rgba(15,23,42,0.35)',
  },
];

// Matrizes 4x4 internas dos marcadores DICT_4X4_50 (IDs 0, 1, 2, 3)
const ARUCO_0_GRID = [
  [0, 1, 0, 1, 1, 0],
  [0, 0, 1, 0, 1, 0],
  [0, 0, 0, 1, 1, 0],
  [0, 0, 0, 1, 0, 0],
];

const ARUCO_1_GRID = [
  [0, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 0],
  [0, 1, 0, 0, 1, 0],
  [0, 1, 0, 1, 0, 0],
];

const ARUCO_2_GRID = [
  [0, 0, 0, 1, 1, 0],
  [0, 0, 0, 1, 1, 0],
  [0, 0, 0, 1, 0, 0],
  [0, 1, 1, 0, 1, 0],
];

const ARUCO_3_GRID = [
  [0, 1, 0, 0, 1, 0],
  [0, 1, 0, 1, 0, 0],
  [0, 0, 1, 0, 1, 0],
  [0, 0, 0, 1, 1, 0],
];

export default function TemplateManualScreen({ navigation, route }: any) {
  const initialTab = route?.params?.initialTab === 'manual' ? 'manual' : 'template';
  const [activeTab, setActiveTab] = useState<'template' | 'manual'>(initialTab);
  const [selectedThemeKey, setSelectedThemeKey] = useState<string>('gray');
  const [isSharing, setIsSharing] = useState<boolean>(false);

  const activeTheme = FIELD_THEMES.find((t) => t.key === selectedThemeKey) || FIELD_THEMES[0];

  const handleShareGabarito = async () => {
    setIsSharing(true);
    await shareGabaritoHtml(selectedThemeKey);
    setIsSharing(false);
  };

  const handleShareManual = async () => {
    setIsSharing(true);
    await shareManualHtml();
    setIsSharing(false);
  };

  const renderArucoBox = (label: string, id: number, grid: number[][]) => {
    return (
      <View style={styles.arucoOuter}>
        <View style={styles.arucoQuietZone}>
          <View style={styles.arucoBorder}>
            {grid.map((row, rIdx) => (
              <View key={`r-${rIdx}`} style={styles.arucoRow}>
                {row.map((cell, cIdx) => (
                  <View
                    key={`c-${cIdx}`}
                    style={[
                      styles.arucoCell,
                      { backgroundColor: cell === 1 ? '#FFFFFF' : '#000000' },
                    ]}
                  />
                ))}
              </View>
            ))}
          </View>
        </View>
        <Text style={[styles.arucoLabel, { color: activeTheme.label }]}>
          {label} [ID {id}]
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header Superior */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color={theme.colors.primary} />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>Prancheta & Manual</Text>
          <Text style={styles.headerSubtitle}>Gabarito ArUco e Protocolo de Campo</Text>
        </View>
        <TouchableOpacity
          style={styles.headerActionBtn}
          onPress={activeTab === 'template' ? handleShareGabarito : handleShareManual}
          disabled={isSharing}
        >
          <Ionicons name="share-outline" size={22} color={theme.colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Switcher de Abas */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'template' && styles.tabBtnActive]}
          onPress={() => setActiveTab('template')}
        >
          <Ionicons
            name="shapes-outline"
            size={18}
            color={activeTab === 'template' ? theme.colors.primary : theme.colors.textSecondary}
          />
          <Text
            style={[styles.tabBtnText, activeTab === 'template' && styles.tabBtnTextActive]}
          >
            Gabarito da Prancha
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'manual' && styles.tabBtnActive]}
          onPress={() => setActiveTab('manual')}
        >
          <Ionicons
            name="book-outline"
            size={18}
            color={activeTab === 'manual' ? theme.colors.primary : theme.colors.textSecondary}
          />
          <Text
            style={[styles.tabBtnText, activeTab === 'manual' && styles.tabBtnTextActive]}
          >
            Manual & Protocolo
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'template' ? (
          /* ================= ABA 1: GABARITO DA PRANCHA ================= */
          <View>
            {/* Banner de Ação Rápida */}
            <View style={styles.actionBanner}>
              <View style={styles.bannerIconBox}>
                <Ionicons name="print-outline" size={26} color="#FFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerTitle}>Imprimir ou Baixar Gabarito A4</Text>
                <Text style={styles.bannerDesc}>
                  Abra no navegador para imprimir em escala 1:1 ou salvar em PNG (300 DPI).
                </Text>
              </View>
            </View>

            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[styles.btnPrimary, { flex: 1, marginRight: 8 }]}
                onPress={handleShareGabarito}
                disabled={isSharing}
              >
                <Ionicons name="open-outline" size={18} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={styles.btnPrimaryText}>Abrir no Navegador / Imprimir</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.btnSecondary, { paddingHorizontal: 16 }]}
                onPress={handleShareGabarito}
                disabled={isSharing}
              >
                <Ionicons name="share-social-outline" size={18} color={theme.colors.primary} />
              </TouchableOpacity>
            </View>

            {/* Seletor de Cores de Campo */}
            <Text style={styles.sectionHeading}>Cor do Fundo de Amostragem</Text>
            <Text style={styles.sectionSub}>
              Selecione o fundo ideal. No campo, o cinza e o grafite evitam manchas de terra vermelha e reflexos.
            </Text>

            <View style={styles.themesList}>
              {FIELD_THEMES.map((item) => {
                const isSelected = item.key === selectedThemeKey;
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[
                      styles.themeCard,
                      isSelected && styles.themeCardActive,
                    ]}
                    onPress={() => setSelectedThemeKey(item.key)}
                  >
                    <View style={[styles.colorSample, { backgroundColor: item.bg }]} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={[styles.themeName, isSelected && { color: theme.colors.primary }]}>
                          {item.name}
                        </Text>
                        {item.key === 'gray' && (
                          <View style={styles.badgeField}>
                            <Text style={styles.badgeFieldText}>Campo ★</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.themeSub}>{item.sub}</Text>
                    </View>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={22} color={theme.colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Pré-visualização Interativa da Prancheta em Proporção A4 */}
            <Text style={styles.sectionHeading}>Pré-visualização do Gabarito (Escala A4)</Text>
            <View
              style={[
                styles.boardPreview,
                { backgroundColor: activeTheme.bg },
              ]}
            >
              {/* Borda perimetral de alinhamento */}
              <View style={[styles.boardBorder, { borderColor: activeTheme.cross }]} />

              {/* Top ID */}
              <Text style={[styles.boardHeaderId, { color: activeTheme.label }]}>
                SEVFIELD • CALIBRAÇÃO ORTOGONAL A4
              </Text>

              {/* 4 Marcadores ArUco com Quiet Zone */}
              <View style={[styles.cornerPosition, { top: 12, left: 12 }]}>
                {renderArucoBox('#1', 0, ARUCO_0_GRID)}
              </View>

              <View style={[styles.cornerPosition, { top: 12, right: 12 }]}>
                {renderArucoBox('#2', 1, ARUCO_1_GRID)}
              </View>

              <View style={[styles.cornerPosition, { bottom: 36, left: 12 }]}>
                {renderArucoBox('#3', 2, ARUCO_2_GRID)}
              </View>

              <View style={[styles.cornerPosition, { bottom: 36, right: 12 }]}>
                {renderArucoBox('#4', 3, ARUCO_3_GRID)}
              </View>

              {/* Mira central discreta (1px - sem gradil) */}
              <View style={styles.centerCrossContainer}>
                <View style={[styles.crossLineH, { backgroundColor: activeTheme.cross }]} />
                <View style={[styles.crossLineV, { backgroundColor: activeTheme.cross }]} />
              </View>

              {/* Régua Métrica de 100mm no Rodapé */}
              <View style={styles.boardRulerContainer}>
                <View style={[styles.boardRulerBar, { borderColor: activeTheme.ruler }]}>
                  <View style={[styles.rulerTickMajor, { backgroundColor: activeTheme.ruler }]} />
                  <View style={[styles.rulerTickMinor, { backgroundColor: activeTheme.ruler }]} />
                  <View style={[styles.rulerTickMajor, { backgroundColor: activeTheme.ruler }]} />
                  <View style={[styles.rulerTickMinor, { backgroundColor: activeTheme.ruler }]} />
                  <View style={[styles.rulerTickMajor, { backgroundColor: activeTheme.ruler }]} />
                </View>
                <Text style={[styles.boardRulerText, { color: activeTheme.label }]}>
                  ESCALA MÉTRICA 100 mm (10 cm)
                </Text>
              </View>
            </View>

            {/* Especificações Técnicas */}
            <View style={styles.specsCard}>
              <Text style={styles.specsTitle}>Especificações Técnicas da Prancheta</Text>
              <View style={styles.specItem}>
                <Ionicons name="qr-code-outline" size={18} color={theme.colors.primary} />
                <Text style={styles.specText}>
                  <Text style={{ fontWeight: 'bold' }}>Dicionário ArUco: </Text>
                  DICT_4X4_50 (IDs 0, 1, 2, 3 nos cantos).
                </Text>
              </View>
              <View style={styles.specItem}>
                <Ionicons name="scan-outline" size={18} color={theme.colors.primary} />
                <Text style={styles.specText}>
                  <Text style={{ fontWeight: 'bold' }}>Área Útil Limpa: </Text>
                  Gradil quadriculado 100% eliminado para evitar falsos positivos na segmentação.
                </Text>
              </View>
              <View style={styles.specItem}>
                <Ionicons name="expand-outline" size={18} color={theme.colors.primary} />
                <Text style={styles.specText}>
                  <Text style={{ fontWeight: 'bold' }}>Calibração Real: </Text>
                  Régua de 100 mm para cálculo exato de mm²/pixel na folha.
                </Text>
              </View>
            </View>
          </View>
        ) : (
          /* ================= ABA 2: MANUAL & PROTOCOLO ================= */
          <View>
            {/* Banner de Abertura do Manual Completo */}
            <View style={[styles.actionBanner, { backgroundColor: '#1E293B' }]}>
              <View style={[styles.bannerIconBox, { backgroundColor: theme.colors.primary }]}>
                <Ionicons name="book" size={26} color="#FFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerTitle}>Manual Técnico de Campo</Text>
                <Text style={styles.bannerDesc}>
                  Acesse o documento formatado completo com fotos explicativas no navegador.
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.btnPrimary, { marginBottom: 20 }]}
              onPress={handleShareManual}
              disabled={isSharing}
            >
              <Ionicons name="document-text-outline" size={18} color="#FFF" style={{ marginRight: 6 }} />
              <Text style={styles.btnPrimaryText}>Abrir Manual Técnico Completo (HTML)</Text>
            </TouchableOpacity>

            {/* Pilares do Protocolo de Campo */}
            <Text style={styles.sectionHeading}>Modos de Coleta e Protocolo</Text>

            {/* Novo Modo: Avaliação Visual Direta */}
            <View style={[styles.protocolCard, { borderColor: theme.colors.primary, borderWidth: 1.5 }]}>
              <View style={styles.protocolHeader}>
                <View style={[styles.stepBadge, { backgroundColor: '#059669' }]}>
                  <Text style={styles.stepBadgeText}>⚡</Text>
                </View>
                <Text style={[styles.protocolTitle, { color: '#059669' }]}>Modo Ágil: Avaliação Visual Direta (%)</Text>
              </View>
              <Text style={styles.protocolBody}>
                Toque em qualquer parcela do croqui para abrir a tela de digitação rápida. O teclado numérico abre automaticamente
                para inserir a severidade observada (0% a 100%). Utilize as pílulas de atalho (0%, 1%, 2%, 5%, 10%, 20%, 50%),
                botão de desfolha e auditoria em tabela em tempo real com cálculo da média da parcela.
              </Text>
            </View>

            {/* Pilar 1 */}
            <View style={styles.protocolCard}>
              <View style={styles.protocolHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>1</Text>
                </View>
                <Text style={styles.protocolTitle}>Amostragem In Situ (Modo Câmera ArUco)</Text>
              </View>
              <Text style={styles.protocolBody}>
                Caso deseje fotografar folhas para fenotipagem digital, clique no atalho [📷 Foto]. Deslize a prancheta
                suavemente por trás da folha viva na planta sem destacar o limbo. Mantenha os 4 marcadores ArUco livres de dedos.
              </Text>
            </View>

            {/* Pilar 2 */}
            <View style={styles.protocolCard}>
              <View style={styles.protocolHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>2</Text>
                </View>
                <Text style={styles.protocolTitle}>Nivelamento Ortogonal Triplo</Text>
              </View>
              <Text style={styles.protocolBody}>
                O aplicativo calcula o alinhamento via acelerômetro, giroscópio e homografia dos 4 marcadores ArUco.
                Posicione o tablet paralelo à prancheta até que a mira central fique verde.
                Isso garante erro de perspectiva angular inferior a 0.5% na quantificação de lesões.
              </Text>
            </View>

            {/* Pilar 3 */}
            <View style={styles.protocolCard}>
              <View style={styles.protocolHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>3</Text>
                </View>
                <Text style={styles.protocolTitle}>Enquadramento dos 4 Marcadores</Text>
              </View>
              <Text style={styles.protocolBody}>
                A foto só é liberada para captura quando todos os 4 marcadores ArUco (IDs 0, 1, 2 e 3)
                estão dentro do campo de visão da câmera e o nível está aprovado. Isso impede que fotos
                inadequadas ou fora de foco sejam salvas no banco.
              </Text>
            </View>

            {/* Pilar 4 */}
            <View style={styles.protocolCard}>
              <View style={styles.protocolHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>4</Text>
                </View>
                <Text style={styles.protocolTitle}>Trabalho Colaborativo em Equipe</Text>
              </View>
              <Text style={styles.protocolBody}>
                Múltiplos avaliadores podem avaliar o mesmo ensaio dividindo blocos entre tablets.
                Ao final do dia, utilize a opção "Sincronizar Avaliações com Colega (JSON)" na tela de
                Exportar para consolidar todas as fotos e notas de defoliação em um único dispositivo.
              </Text>
            </View>

            {/* Pilar 5 */}
            <View style={styles.protocolCard}>
              <View style={styles.protocolHeader}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepBadgeText}>5</Text>
                </View>
                <Text style={styles.protocolTitle}>Manutenção da Prancheta no Campo</Text>
              </View>
              <Text style={styles.protocolBody}>
                Utilize o fundo Cinza 18% ou Grafite Escuro plastificado ou em acrílico fosco.
                Eles camuflam a terra vermelha (latossolo) e pólen que mancham o papel branco comum.
                Passe um pano úmido caso ocorra acúmulo excessivo de poeira sobre os marcadores pretos e brancos.
              </Text>
            </View>
          </View>
        )}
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
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  backButton: {
    padding: 6,
    borderRadius: theme.borderRadius.input,
    backgroundColor: theme.colors.background,
  },
  headerTitleContainer: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: theme.colors.textPrimary,
  },
  headerSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
  },
  headerActionBtn: {
    padding: 8,
    borderRadius: theme.borderRadius.input,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    padding: 6,
    marginHorizontal: theme.spacing.lg,
    marginTop: 12,
    marginBottom: 6,
    borderRadius: 12,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 9,
  },
  tabBtnActive: {
    backgroundColor: '#FFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  tabBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textSecondary,
    fontWeight: '600',
    marginLeft: 6,
  },
  tabBtnTextActive: {
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  scrollContent: {
    padding: theme.spacing.lg,
    paddingBottom: 40,
  },
  actionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    padding: 16,
    borderRadius: theme.borderRadius.card,
    marginBottom: 12,
  },
  bannerIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  bannerTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 15,
    color: '#FFF',
    marginBottom: 2,
  },
  bannerDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: 'rgba(255,255,255,0.85)',
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  btnPrimary: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: theme.borderRadius.input,
  },
  btnPrimaryText: {
    fontFamily: theme.typography.fontFamily.body,
    color: '#FFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  btnSecondary: {
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionHeading: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.textPrimary,
    marginTop: 6,
    marginBottom: 4,
  },
  sectionSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 12,
  },
  themesList: {
    marginBottom: 20,
  },
  themeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.card,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    marginBottom: 8,
  },
  themeCardActive: {
    borderColor: theme.colors.primary,
    backgroundColor: '#F0FDF4',
  },
  colorSample: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.15)',
    marginRight: 12,
  },
  themeName: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
  },
  themeSub: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  badgeField: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  badgeFieldText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: theme.colors.primary,
  },
  boardPreview: {
    width: '100%',
    height: 380,
    borderRadius: 14,
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.15)',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  boardBorder: {
    position: 'absolute',
    top: 8,
    bottom: 8,
    left: 8,
    right: 8,
    borderWidth: 1,
    borderRadius: 4,
  },
  boardHeaderId: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 10,
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  cornerPosition: {
    position: 'absolute',
  },
  arucoOuter: {
    alignItems: 'center',
  },
  arucoQuietZone: {
    backgroundColor: '#FFFFFF',
    padding: 3,
    borderRadius: 2,
    borderWidth: 0.5,
    borderColor: '#000',
  },
  arucoBorder: {
    backgroundColor: '#000000',
    padding: 1.5,
  },
  arucoRow: {
    flexDirection: 'row',
  },
  arucoCell: {
    width: 6,
    height: 6,
  },
  arucoLabel: {
    fontFamily: 'monospace',
    fontSize: 8,
    fontWeight: 'bold',
    marginTop: 2,
  },
  centerCrossContainer: {
    position: 'absolute',
    top: '46%',
    left: '50%',
    width: 30,
    height: 30,
    marginLeft: -15,
    marginTop: -15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  crossLineH: {
    position: 'absolute',
    width: 26,
    height: 1,
  },
  crossLineV: {
    position: 'absolute',
    width: 1,
    height: 26,
  },
  boardRulerContainer: {
    position: 'absolute',
    bottom: 8,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  boardRulerBar: {
    width: 180,
    height: 8,
    borderBottomWidth: 1.5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  rulerTickMajor: {
    width: 1.5,
    height: 8,
  },
  rulerTickMinor: {
    width: 1,
    height: 5,
  },
  boardRulerText: {
    fontFamily: 'monospace',
    fontSize: 8,
    fontWeight: 'bold',
    marginTop: 3,
    letterSpacing: 0.5,
  },
  specsCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  specsTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 14,
    color: theme.colors.textPrimary,
    marginBottom: 10,
  },
  specItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  specText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginLeft: 8,
    flex: 1,
    lineHeight: 18,
  },
  protocolCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.borderRadius.card,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 12,
  },
  protocolHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  stepBadgeText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
  protocolTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 14,
    color: theme.colors.textPrimary,
    flex: 1,
  },
  protocolBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    lineHeight: 18,
  },
});
