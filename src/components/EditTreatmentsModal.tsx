import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import {
  TreatmentItem,
  getExperimentTreatments,
  updateExperimentTreatments,
} from '../utils/experimentManager';

interface EditTreatmentsModalProps {
  visible: boolean;
  experimentId: number | null;
  experimentName?: string | null;
  onClose: () => void;
  onSaved?: () => void;
}

export function EditTreatmentsModal({
  visible,
  experimentId,
  experimentName,
  onClose,
  onSaved,
}: EditTreatmentsModalProps) {
  const [treatments, setTreatments] = useState<TreatmentItem[]>([]);
  const [draftNames, setDraftNames] = useState<Record<number, string>>({});
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (visible && experimentId) {
      try {
        const list = getExperimentTreatments(experimentId);
        setTreatments(list);
        const initialDraft: Record<number, string> = {};
        list.forEach((t) => {
          initialDraft[t.treatment_number] = t.description;
        });
        setDraftNames(initialDraft);
        setSearchQuery('');
      } catch (e) {
        console.error('Erro ao carregar tratamentos para edição:', e);
      }
    }
  }, [visible, experimentId]);

  const handleSaveAll = () => {
    if (!experimentId) return;

    try {
      const updates = treatments.map((t) => ({
        treatment_number: t.treatment_number,
        description: (draftNames[t.treatment_number] ?? t.description).trim() || `Tratamento ${t.treatment_number}`,
      }));

      updateExperimentTreatments(experimentId, updates);
      onSaved?.();
      onClose();
      Alert.alert(
        'Tratamentos Atualizados!',
        'Os novos nomes dos tratamentos foram salvos e aplicados em todas as parcelas do croqui.'
      );
    } catch (err) {
      console.error('Erro ao salvar tratamentos:', err);
      Alert.alert('Erro', 'Não foi possível salvar os nomes dos tratamentos.');
    }
  };

  const filteredTreatments = treatments.filter((t) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const currentText = (draftNames[t.treatment_number] ?? t.description).toLowerCase();
    return (
      `t${t.treatment_number}`.includes(q) ||
      String(t.treatment_number).includes(q) ||
      currentText.includes(q)
    );
  });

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
              <Text style={styles.modalTitle}>Editar Nomes dos Tratamentos</Text>
              <Text style={styles.modalSubtitle} numberOfLines={1}>
                {experimentName || 'Ensaio Ativo'} • {treatments.length} tratamentos
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.helperText}>
            A alteração de um tratamento atualiza automaticamente todas as parcelas (blocos) correspondentes no croqui e nas exportações.
          </Text>

          {/* Filtro rápido quando há muitos tratamentos */}
          {treatments.length > 6 && (
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={theme.colors.textSecondary} />
              <TextInput
                style={styles.searchInput}
                placeholder="Filtrar por número (ex: T13) ou nome..."
                placeholderTextColor={theme.colors.textSecondary}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={16} color={theme.colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Lista Editável */}
          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
          >
            {filteredTreatments.map((t) => (
              <View key={`edit_t_${t.treatment_number}`} style={styles.treatmentRow}>
                <View style={styles.badgeCol}>
                  <View style={styles.treatmentBadge}>
                    <Text style={styles.treatmentBadgeText}>T{t.treatment_number}</Text>
                  </View>
                  <Text style={styles.plotCountText}>
                    {t.plot_count} {t.plot_count === 1 ? 'parc.' : 'parcs.'}
                  </Text>
                </View>

                <TextInput
                  style={styles.nameInput}
                  value={draftNames[t.treatment_number] ?? ''}
                  onChangeText={(text) =>
                    setDraftNames((prev) => ({
                      ...prev,
                      [t.treatment_number]: text,
                    }))
                  }
                  placeholder={`Tratamento ${t.treatment_number}`}
                  placeholderTextColor={theme.colors.textSecondary}
                  returnKeyType="done"
                />
              </View>
            ))}

            {filteredTreatments.length === 0 && (
              <Text style={styles.emptySearchText}>
                Nenhum tratamento encontrado para "{searchQuery}".
              </Text>
            )}
          </ScrollView>

          {/* Ações */}
          <View style={styles.actionsRow}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSaveAll}>
              <Ionicons name="checkmark-circle-outline" size={18} color="#FFF" style={{ marginRight: 6 }} />
              <Text style={styles.saveBtnText}>Salvar Nomes</Text>
            </TouchableOpacity>
          </View>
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
    padding: 16,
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
    marginBottom: 6,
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
  helperText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 10,
    lineHeight: 16,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  searchInput: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textPrimary,
    marginLeft: 6,
    paddingVertical: 2,
  },
  listScroll: {
    maxHeight: 380,
  },
  listContent: {
    paddingBottom: 8,
  },
  treatmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 10,
  },
  badgeCol: {
    width: 52,
    alignItems: 'center',
  },
  treatmentBadge: {
    backgroundColor: '#E0E7FF',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    minWidth: 46,
    alignItems: 'center',
  },
  treatmentBadgeText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 12,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  plotCountText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 9,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  nameInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    color: theme.colors.textPrimary,
  },
  emptySearchText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    paddingVertical: 20,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    gap: 10,
  },
  cancelBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  cancelBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: theme.colors.primary,
  },
  saveBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: '700',
    color: '#FFF',
  },
});
