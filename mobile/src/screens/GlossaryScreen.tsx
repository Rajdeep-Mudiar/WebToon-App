import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api } from '../api/client';
import type { GlossaryEntry } from '../api/types';
import {
  CardSurface,
  EmptyState,
  PillChip,
  PrimaryButton,
  ScreenHeaderBar,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import { LocalImages } from '../theme/assets';
import { colors, radius, spacing } from '../theme/tokens';

const TERM_TYPES: Array<'character' | 'attack' | 'honorific' | 'term'> = [
  'character',
  'attack',
  'honorific',
  'term',
];

export const GlossaryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { showToast } = useToast();
  const comicId: string = route.params?.comicId;
  const comicTitle: string = route.params?.comicTitle || 'Comic Glossary';

  const [entries, setEntries] = useState<GlossaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [orig, setOrig] = useState('');
  const [trans, setTrans] = useState('');
  const [ttype, setTtype] = useState<'character' | 'attack' | 'honorific' | 'term'>('character');
  const [desc, setDesc] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.listGlossary(comicId);
      setEntries(res.entries);
    } finally {
      setLoading(false);
    }
  }, [comicId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async () => {
    if (!orig.trim() || !trans.trim()) {
      showToast('Enter both original and translated terms.', 'error');
      return;
    }
    try {
      await api.upsertGlossary(comicId, {
        original_term: orig.trim(),
        translated_term: trans.trim(),
        term_type: ttype,
        description: desc.trim(),
      });
      setModalOpen(false);
      setOrig('');
      setTrans('');
      setDesc('');
      showToast('Glossary updated! Stale cache invalidated automatically.', 'success');
      load();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save glossary entry.', 'error');
    }
  };

  const handleDelete = (entry: GlossaryEntry) => {
    Alert.alert('Delete Term', `Remove "${entry.original_term}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await api.deleteGlossary(comicId, entry.id);
          load();
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeaderBar
        title="Glossary & Memory"
        subtitle={comicTitle}
        onBack={() => navigation.goBack()}
        right={<PrimaryButton label="Add" icon="add" compact onPress={() => setModalOpen(true)} />}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.note}>
          <Ionicons name="sparkles" size={16} color={colors.primaryDeep} />
          <Text style={styles.noteText}>
            Entries are sent as constraints on every translation request so character names & honorifics stay consistent.
          </Text>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : entries.length === 0 ? (
          <EmptyState
            image={LocalImages.iconBookStack}
            title="No glossary terms yet"
            subtitle="Add character names, attacks, or honorifics to lock consistent comic translations."
            actionLabel="Add First Term"
            onAction={() => setModalOpen(true)}
          />
        ) : (
          entries.map((e) => (
            <CardSurface key={e.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <PillChip label={e.term_type} tone="sakura" />
                <TouchableOpacity onPress={() => handleDelete(e)}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </TouchableOpacity>
              </View>
              <Text style={styles.mapping}>
                {e.original_term}  →  <Text style={{ color: colors.primaryDeep }}>{e.translated_term}</Text>
              </Text>
              {e.description ? <Text style={styles.desc}>{e.description}</Text> : null}
            </CardSurface>
          ))
        )}
      </ScrollView>

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Add Glossary Entry</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
              {TERM_TYPES.map((t) => (
                <PillChip key={t} label={t} active={ttype === t} onPress={() => setTtype(t)} />
              ))}
            </View>
            <TextInput
              value={orig}
              onChangeText={setOrig}
              placeholder="Original term (e.g. 先輩)"
              placeholderTextColor={colors.inkSubtle}
              style={styles.input}
            />
            <TextInput
              value={trans}
              onChangeText={setTrans}
              placeholder="Preferred translation (e.g. senpai)"
              placeholderTextColor={colors.inkSubtle}
              style={styles.input}
            />
            <TextInput
              value={desc}
              onChangeText={setDesc}
              placeholder="Context note (optional)"
              placeholderTextColor={colors.inkSubtle}
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <PrimaryButton label="Cancel" variant="soft" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton label="Save Term" onPress={handleSave} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 40 },
  note: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.primarySoft,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: spacing.lg,
  },
  noteText: { flex: 1, fontSize: 12, color: colors.primaryDeep, fontWeight: '600', lineHeight: 17 },
  card: { marginBottom: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mapping: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 8 },
  desc: { fontSize: 12, color: colors.inkMuted, marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(35,30,58,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.xl },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: colors.ink, marginBottom: 12 },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
