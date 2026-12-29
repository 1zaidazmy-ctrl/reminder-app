import { Platform } from 'react-native'

/**
 * A single dark palette rather than a light/dark pair.
 *
 * This app is used at a glance — checking that tonight's reminder is queued —
 * so contrast and rhythm matter more than theme switching.
 */
export const colors = {
  bg: '#0B1220',
  surface: '#131C2E',
  surfaceRaised: '#1B2740',
  border: '#243350',
  borderSoft: '#1B2740',

  text: '#EAF0FA',
  textMuted: '#8FA0BF',
  textFaint: '#5F7093',

  accent: '#25D366',
  accentDim: '#1B9E4B',
  accentSoft: 'rgba(37, 211, 102, 0.12)',

  info: '#4C9AFF',
  infoSoft: 'rgba(76, 154, 255, 0.12)',
  warn: '#FFB020',
  warnSoft: 'rgba(255, 176, 32, 0.12)',
  danger: '#FF5C5C',
  dangerSoft: 'rgba(255, 92, 92, 0.12)',

  overlay: 'rgba(4, 8, 16, 0.75)',
} as const

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const

export const font = {
  mono: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' })!,
} as const

export const type = {
  title: { fontSize: 26, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.4 },
  heading: { fontSize: 19, fontWeight: '700' as const, color: colors.text, letterSpacing: -0.2 },
  subheading: { fontSize: 15, fontWeight: '600' as const, color: colors.text },
  body: { fontSize: 15, fontWeight: '400' as const, color: colors.text, lineHeight: 21 },
  small: { fontSize: 13, fontWeight: '400' as const, color: colors.textMuted, lineHeight: 18 },
  label: {
    fontSize: 11,
    fontWeight: '700' as const,
    color: colors.textMuted,
    letterSpacing: 0.9,
    textTransform: 'uppercase' as const,
  },
} as const

/** Status colour pairs used by pills across schedules, runs and sends. */
export const statusColor: Record<string, { fg: string; bg: string }> = {
  active: { fg: colors.accent, bg: colors.accentSoft },
  sent: { fg: colors.accent, bg: colors.accentSoft },
  done: { fg: colors.accent, bg: colors.accentSoft },
  paused: { fg: colors.textMuted, bg: 'rgba(143, 160, 191, 0.12)' },
  completed: { fg: colors.info, bg: colors.infoSoft },
  queued: { fg: colors.info, bg: colors.infoSoft },
  running: { fg: colors.info, bg: colors.infoSoft },
  partial: { fg: colors.warn, bg: colors.warnSoft },
  skipped: { fg: colors.warn, bg: colors.warnSoft },
  error: { fg: colors.danger, bg: colors.dangerSoft },
  failed: { fg: colors.danger, bg: colors.dangerSoft },
}
