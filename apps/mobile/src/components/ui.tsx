import type { ComponentRef, ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type ScrollViewProps,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts } from "@/lib/theme";

type Variant = "hero" | "title" | "heading" | "body" | "label" | "small";

export function Txt({
  variant = "body",
  color,
  style,
  ...props
}: TextProps & { variant?: Variant; color?: string }) {
  return <Text {...props} style={[styles.text, styles[variant], color ? { color } : null, style]} />;
}

/** Scrollbarer Bildschirm mit Seitenrand, unter dem Header. */
export function Screen({
  children,
  refreshing = false,
  onRefresh,
  ...props
}: Pick<ScrollViewProps, "automaticallyAdjustKeyboardInsets"> & {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  ref?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      {...props}
      style={styles.screen}
      contentContainerStyle={[
        styles.screenContent,
        { paddingTop: 8, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title,
  loading = false,
  kind = "primary",
  disabled,
  ...props
}: Omit<PressableProps, "style" | "children"> & {
  title: string;
  loading?: boolean;
  kind?: "primary" | "secondary" | "danger";
}) {
  const textColor = kind === "primary" ? colors.background : kind === "danger" ? colors.red : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || loading, busy: loading }}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        kind === "primary" ? styles.buttonPrimary : styles.buttonSecondary,
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.75 },
      ]}
      {...props}
    >
      {loading ? <ActivityIndicator color={textColor} /> : <Txt style={styles.buttonText} color={textColor}>{title}</Txt>}
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist" accessibilityLabel={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, active && { backgroundColor: colors.accent }]}
          >
            <Txt variant="small" numberOfLines={1} style={{ fontFamily: fonts.semibold }} color={active ? colors.background : colors.secondary}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Status({ label, color }: { label: string; color: string }) {
  return (
    <View style={styles.status}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Txt variant="small" color={colors.secondary}>{label}</Txt>
    </View>
  );
}

export function Row({
  title,
  titleVariant = "body",
  subtitle,
  left,
  right,
  onPress,
  last = false,
}: {
  title: string;
  titleVariant?: Variant;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [styles.row, !last && styles.rowBorder, pressed && { backgroundColor: colors.surface2 }]}
    >
      {left}
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Txt
          variant={titleVariant}
          style={titleVariant === "body" && { fontFamily: fonts.semibold }}
          numberOfLines={titleVariant === "hero" ? 1 : 2}
          adjustsFontSizeToFit={titleVariant === "hero"}
        >
          {title}
        </Txt>
        {subtitle ? <Txt variant="small" color={colors.muted}>{subtitle}</Txt> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Card style={styles.stat}>
      <Txt variant="small" color={colors.secondary} numberOfLines={1}>{label}</Txt>
      <Txt variant="heading" color={color} numberOfLines={1} adjustsFontSizeToFit>{value}</Txt>
    </Card>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

export function Empty({ children }: { children: string }) {
  return <Txt color={colors.muted} style={{ textAlign: "center", paddingVertical: 32 }}>{children}</Txt>;
}

const styles = StyleSheet.create({
  text: { color: colors.text, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22 },
  hero: { fontFamily: fonts.bold, fontSize: 44, lineHeight: 52, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  title: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  heading: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
  body: {},
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, color: colors.secondary },
  small: { fontSize: 13, lineHeight: 18 },
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { paddingHorizontal: 20, gap: 20 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  button: { minHeight: 50, borderRadius: 14, borderCurve: "continuous", alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  buttonText: { fontFamily: fonts.semibold },
  segmented: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 4 },
  segment: { flex: 1, minHeight: 38, paddingHorizontal: 4, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, minHeight: 56 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  stat: { flexGrow: 1, flexBasis: "46%", padding: 16, gap: 6 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background, padding: 24 },
});
