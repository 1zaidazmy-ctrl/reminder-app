import type { ReactNode } from 'react'
import { RefreshControl, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, space } from '../theme'
import { Muted, Title } from './ui'

/**
 * Standard screen frame: safe-area padding, pull-to-refresh, and a header
 * block that scrolls with the content rather than sitting in a nav bar.
 */
export function Screen({
  title,
  subtitle,
  action,
  children,
  onRefresh,
  refreshing,
  scroll = true,
  contentStyle,
}: {
  title?: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
  onRefresh?: () => void
  refreshing?: boolean
  scroll?: boolean
  contentStyle?: ViewStyle
}) {
  const insets = useSafeAreaInsets()

  const header = title ? (
    <View style={styles.header}>
      <View style={{ flex: 1, gap: 2 }}>
        <Title>{title}</Title>
        {subtitle ? <Muted>{subtitle}</Muted> : null}
      </View>
      {action}
    </View>
  ) : null

  const padding: ViewStyle = {
    paddingTop: title ? insets.top + space.md : space.lg,
    paddingBottom: insets.bottom + space.xxl,
    paddingHorizontal: space.lg,
  }

  if (!scroll) {
    return (
      <View style={[styles.root, padding, contentStyle]}>
        {header}
        {children}
      </View>
    )
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[padding, styles.content, contentStyle]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
          />
        ) : undefined
      }
    >
      {header}
      {children}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { gap: space.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    marginBottom: space.xs,
  },
})
