/**
 * Design tokens derived directly from the project's `images/` reference set:
 * Soft lavender-periwinkle primary (image copy 18), sakura pink accents (image copy 12/13/17/19),
 * baby-blue robot sky & mint cat hues (image copy 2/6), clean white cards with soft plum-tinted shadows.
 */

export const colors = {
  primary: '#7467EE',
  primaryDeep: '#584AD4',
  primarySoft: '#EAE5FF',
  primaryMuted: '#C9BFFA',

  sakura: '#F878B0',
  sakuraDeep: '#E05692',
  sakuraSoft: '#FFE8F2',

  sky: '#5EC4EE',
  skySoft: '#E5F6FD',

  mint: '#5EC4A5',
  mintDeep: '#329678',
  mintSoft: '#E1F7EF',

  butter: '#F6C24C',
  butterSoft: '#FFF5DA',

  danger: '#E55A76',
  dangerSoft: '#FFE8EC',

  bg: '#F8F6FF',
  surface: '#FFFFFF',
  surfaceMuted: '#F1EEFA',
  surfaceGlass: 'rgba(255, 255, 255, 0.92)',
  border: '#E5DEF6',
  divider: '#EFEBF9',

  ink: '#231E3A',
  inkSecondary: '#544C70',
  inkMuted: '#787092',
  inkSubtle: '#A098B8',
  white: '#FFFFFF',
} as const;

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const shadows = {
  card: {
    shadowColor: '#5B4EC9',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  soft: {
    shadowColor: '#5B4EC9',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#4B3EB5',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 7,
  },
} as const;
