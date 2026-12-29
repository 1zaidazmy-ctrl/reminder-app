import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type PressableProps,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputProps,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native'
import { colors, radius, space, statusColor, type as type_ } from '../theme'

/* ------------------------------------------------------------------ text */

export function Title({ children }: { children: ReactNode }) {
  return <Text style={type_.title}>{children}</Text>
}

export function Heading({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <Text style={[type_.heading, style as never]}>{children}</Text>
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={muted ? type_.small : type_.body}>{children}</Text>
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={type_.label}>{children}</Text>
}

export function Muted({ children, numberOfLines }: { children: ReactNode; numberOfLines?: number }) {
  return (
    <Text style={type_.small} numberOfLines={numberOfLines}>
      {children}
    </Text>
  )
}

/* ------------------------------------------------------------------ card */

export function Card({
  children,
  style,
  onPress,
}: {
  children: ReactNode
  style?: ViewStyle
  onPress?: () => void
}) {
  const content = <View style={[styles.card, style]}>{children}</View>
  if (!onPress) return content

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [pressed && styles.pressed]}>
      {content}
    </Pressable>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.sectionHeader}>
        <Label>{title}</Label>
        {action}
      </View>
      {children}
    </View>
  )
}

/* --------------------------------------------------------------- buttons */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
}: {
  title: string
  onPress?: () => void
  variant?: ButtonVariant
  icon?: keyof typeof Ionicons.glyphMap
  loading?: boolean
  disabled?: boolean
  style?: ViewStyle
}) {
  const isDisabled = disabled || loading
  const palette = BUTTON_STYLES[variant]

  return (
    <Pressable
      onPress={() => {
        if (isDisabled) return
        if (Platform.OS !== 'web') void Haptics.selectionAsync()
        onPress?.()
      }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.bg, borderColor: palette.border },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={17} color={palette.fg} /> : null}
          <Text style={[styles.buttonText, { color: palette.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  )
}

const BUTTON_STYLES: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.accent, fg: '#04140A', border: colors.accent },
  secondary: { bg: colors.surfaceRaised, fg: colors.text, border: colors.border },
  ghost: { bg: 'transparent', fg: colors.textMuted, border: 'transparent' },
  danger: { bg: colors.dangerSoft, fg: colors.danger, border: 'transparent' },
}

export function IconButton({
  icon,
  onPress,
  color = colors.textMuted,
  size = 20,
  ...rest
}: { icon: keyof typeof Ionicons.glyphMap; color?: string; size?: number } & PressableProps) {
  return (
    <Pressable
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      {...rest}
    >
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  )
}

/* ----------------------------------------------------------------- pills */

export function Pill({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string
  tone?: keyof typeof statusColor | 'neutral'
  icon?: keyof typeof Ionicons.glyphMap
}) {
  const palette =
    tone === 'neutral'
      ? { fg: colors.textMuted, bg: colors.surfaceRaised }
      : (statusColor[tone] ?? { fg: colors.textMuted, bg: colors.surfaceRaised })

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      {icon ? <Ionicons name={icon} size={11} color={palette.fg} /> : null}
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  )
}

/** Multi- or single-select chips; the workhorse of every picker in the app. */
export function Chip({
  label,
  selected,
  onPress,
  compact,
}: {
  label: string
  selected?: boolean
  onPress?: () => void
  compact?: boolean
}) {
  return (
    <Pressable
      onPress={() => {
        if (Platform.OS !== 'web') void Haptics.selectionAsync()
        onPress?.()
      }}
      style={({ pressed }) => [
        styles.chip,
        compact && styles.chipCompact,
        selected && styles.chipSelected,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  )
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              if (Platform.OS !== 'web') void Haptics.selectionAsync()
              onChange(option.value)
            }}
            style={[styles.segment, active && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/* ----------------------------------------------------------------- input */

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label?: string
  hint?: string
  error?: string | null
  children: ReactNode
}) {
  return (
    <View style={{ gap: space.xs }}>
      {label ? <Label>{label}</Label> : null}
      {children}
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  )
}

export function Input({ style, ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={colors.textFaint}
      style={[styles.input, props.multiline && styles.inputMultiline, style]}
      {...props}
    />
  )
}

/* --------------------------------------------------------------- states */

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={26} color={colors.textMuted} />
      </View>
      <Text style={type_.subheading}>{title}</Text>
      <Text style={[type_.small, { textAlign: 'center' }]}>{message}</Text>
      {action}
    </View>
  )
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={colors.accent} />
      {label ? <Text style={type_.small}>{label}</Text> : null}
    </View>
  )
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.errorNote}>
      <Ionicons name="alert-circle" size={18} color={colors.danger} />
      <View style={{ flex: 1, gap: space.sm }}>
        <Text style={[type_.small, { color: colors.danger }]}>{message}</Text>
        {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : null}
      </View>
    </View>
  )
}

export function Banner({
  tone,
  icon,
  children,
}: {
  tone: 'info' | 'warn' | 'danger' | 'accent'
  icon: keyof typeof Ionicons.glyphMap
  children: ReactNode
}) {
  const palette = {
    info: { fg: colors.info, bg: colors.infoSoft },
    warn: { fg: colors.warn, bg: colors.warnSoft },
    danger: { fg: colors.danger, bg: colors.dangerSoft },
    accent: { fg: colors.accent, bg: colors.accentSoft },
  }[tone]

  return (
    <View style={[styles.banner, { backgroundColor: palette.bg }]}>
      <Ionicons name={icon} size={16} color={palette.fg} />
      <View style={{ flex: 1 }}>
        <Text style={[type_.small, { color: palette.fg }]}>{children}</Text>
      </View>
    </View>
  )
}

/** Horizontal rule used inside cards. */
export function Divider() {
  return <View style={styles.divider} />
}

export function Row({
  children,
  gap = space.sm,
  align = 'center',
  wrap,
  style,
}: {
  children: ReactNode
  gap?: number
  align?: ViewStyle['alignItems']
  wrap?: boolean
  style?: ViewStyle
}) {
  return (
    <View
      style={[
        { flexDirection: 'row', alignItems: align, gap },
        wrap && { flexWrap: 'wrap' },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function ChipScroller({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }}
    >
      {children}
    </ScrollView>
  )
}

/* ---------------------------------------------------------------- styles */

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    padding: space.lg,
    gap: space.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pressed: { opacity: 0.68 },
  disabled: { opacity: 0.4 },

  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: 13,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    minHeight: 48,
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  iconButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },

  chip: {
    paddingHorizontal: space.md,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  chipCompact: { paddingHorizontal: 11, paddingVertical: 7 },
  chipSelected: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  chipTextSelected: { color: colors.accent },

  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  segmentActive: { backgroundColor: colors.accent },
  segmentText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  segmentTextActive: { color: '#04140A' },

  input: {
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 13,
    fontSize: 15,
    color: colors.text,
    minHeight: 48,
  },
  inputMultiline: { minHeight: 120, textAlignVertical: 'top', paddingTop: space.md },
  hintText: { fontSize: 12, color: colors.textFaint, lineHeight: 17 },
  errorText: { fontSize: 12, color: colors.danger, lineHeight: 17 },

  empty: {
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xxl,
    paddingHorizontal: space.lg,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centered: { alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md },

  errorNote: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.dangerSoft,
  },
  banner: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
    padding: space.md,
    borderRadius: radius.md,
  },
  divider: { height: 1, backgroundColor: colors.borderSoft },
})
