import React from 'react';
import {
  ActivityIndicator,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, shadows, spacing } from '../theme/tokens';

export const CardSurface: React.FC<{
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
}> = ({ children, style }) => <View style={[styles.card, style]}>{children}</View>;

export const SectionHeader: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, actionLabel, onAction }) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionTitle}>{title}</Text>
    {actionLabel && onAction ? (
      <TouchableOpacity onPress={onAction} hitSlop={8}>
        <Text style={styles.sectionAction}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

export const PillChip: React.FC<{
  label: string;
  active?: boolean;
  onPress?: () => void;
  tone?: 'lavender' | 'sakura' | 'mint' | 'sky';
}> = ({ label, active, onPress, tone = 'lavender' }) => {
  const inactiveBg =
    tone === 'sakura'
      ? colors.sakuraSoft
      : tone === 'mint'
      ? colors.mintSoft
      : tone === 'sky'
      ? colors.skySoft
      : colors.primarySoft;
  const inactiveInk =
    tone === 'sakura'
      ? colors.sakuraDeep
      : tone === 'mint'
      ? colors.mintDeep
      : tone === 'sky'
      ? '#217FA6'
      : colors.primaryDeep;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.chip,
        { backgroundColor: active ? colors.primary : inactiveBg },
        active && shadows.soft,
      ]}
    >
      <Text style={[styles.chipText, { color: active ? colors.white : inactiveInk }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

export const PrimaryButton: React.FC<{
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: 'primary' | 'sakura' | 'soft' | 'outline';
  compact?: boolean;
  style?: ViewStyle;
}> = ({
  label,
  onPress,
  loading,
  disabled,
  icon,
  variant = 'primary',
  compact,
  style,
}) => {
  const bg =
    variant === 'sakura'
      ? colors.sakura
      : variant === 'soft'
      ? colors.primarySoft
      : variant === 'outline'
      ? colors.white
      : colors.primary;
  const ink =
    variant === 'soft' || variant === 'outline' ? colors.primaryDeep : colors.white;

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.btn,
        compact && styles.btnCompact,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? colors.primaryMuted : 'transparent',
          borderWidth: variant === 'outline' ? 1.5 : 0,
          opacity: disabled ? 0.5 : 1,
        },
        variant !== 'soft' && variant !== 'outline' && shadows.soft,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={ink} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={compact ? 15 : 18} color={ink} /> : null}
          <Text style={[styles.btnText, compact && styles.btnTextCompact, { color: ink }]}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

export const StatusBadge: React.FC<{
  status: string;
}> = ({ status }) => {
  const s = (status || 'unknown').toLowerCase();
  let bg: string = colors.surfaceMuted;
  let ink: string = colors.inkMuted;
  let label = status.replace(/_/g, ' ');

  if (s === 'active' || s === 'ongoing' || s === 'completed' || s === 'installed' || s === 'available') {
    bg = colors.mintSoft;
    ink = colors.mintDeep;
  } else if (s === 'rate_limited' || s === 'paused' || s === 'queued' || s === 'running' || s === 'downloading') {
    bg = colors.butterSoft;
    ink = '#A4710E';
  } else if (s === 'invalid' || s === 'forbidden' || s === 'daily_exhausted' || s === 'failed' || s === 'error') {
    bg = colors.dangerSoft;
    ink = colors.danger;
  } else if (s === 'disabled' || s === 'not_installed' || s === 'cancelled') {
    bg = colors.surfaceMuted;
    ink = colors.inkMuted;
  }

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: ink }]}>
        {label.charAt(0).toUpperCase() + label.slice(1)}
      </Text>
    </View>
  );
};

export const EmptyState: React.FC<{
  image: ImageSourcePropType;
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ image, title, subtitle, actionLabel, onAction }) => (
  <View style={styles.emptyWrap}>
    <Image source={image} style={styles.emptyImg} resizeMode="contain" />
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptySub}>{subtitle}</Text>
    {actionLabel && onAction ? (
      <PrimaryButton
        label={actionLabel}
        onPress={onAction}
        compact
        style={{ marginTop: spacing.md }}
      />
    ) : null}
  </View>
);

export const SkeletonCard: React.FC<{ height?: number; style?: ViewStyle }> = ({
  height = 96,
  style,
}) => <View style={[styles.skeleton, { height }, style]} />;

export const ScreenHeaderBar: React.FC<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}> = ({ title, subtitle, onBack, right }) => (
  <View style={styles.headerBar}>
    <View style={styles.headerLeft}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.8}>
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </TouchableOpacity>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.headerSub} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
    {right ? <View style={{ marginLeft: spacing.sm }}>{right}</View> : null}
  </View>
);

export const ProviderBadge: React.FC<{ provider: string }> = ({ provider }) => {
  const p = provider.toLowerCase();
  const map: Record<string, { label: string; bg: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
    gemini: { label: 'Gemini', bg: colors.primarySoft, color: colors.primaryDeep, icon: 'sparkles' },
    openrouter: { label: 'OpenRouter', bg: colors.sakuraSoft, color: colors.sakuraDeep, icon: 'git-network' },
    groq: { label: 'Groq', bg: colors.skySoft, color: '#1F7EA4', icon: 'flash' },
    local: { label: 'Local', bg: colors.mintSoft, color: colors.mintDeep, icon: 'hardware-chip' },
  };
  const info = map[p] || { label: provider, bg: colors.surfaceMuted, color: colors.inkMuted, icon: 'cube' };
  return (
    <View style={[styles.provBadge, { backgroundColor: info.bg }]}>
      <Ionicons name={info.icon} size={13} color={info.color} />
      <Text style={[styles.provBadgeText, { color: info.color }]}>{info.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  sectionAction: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    marginRight: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
  },
  btnCompact: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    gap: 6,
  },
  btnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  btnTextCompact: {
    fontSize: 13,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  emptyImg: {
    width: 118,
    height: 118,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  skeleton: {
    backgroundColor: '#ECE7FA',
    borderRadius: radius.lg,
    width: '100%',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
  },
  headerSub: {
    fontSize: 12,
    color: colors.inkMuted,
    marginTop: 1,
  },
  provBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  provBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
});
