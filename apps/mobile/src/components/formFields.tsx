import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Txt } from "./ui";
import { colors, fonts } from "@/lib/theme";
import { billingTexts } from "@/lib/billingForm";
import { language } from "@/lib/i18n";

/** Gruppe mit Überschrift. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 14 }}>
      <Txt variant="heading" accessibilityRole="header">{title}</Txt>
      {children}
    </View>
  );
}

/** Beschriftung, Meldung und Hinweis um ein Feld. */
export function FormField({ label, optional = false, hint, error, children, ref }: {
  label: string; optional?: boolean; hint?: string; error?: string; children: ReactNode; ref?: Ref<ComponentRef<typeof View>>;
}) {
  return (
    <View ref={ref} style={{ gap: 8 }}>
      {/* Der Vorlesetext steht schon am Feld */}
      <Txt variant="label" accessible={false}>
        {label}{optional && <Txt variant="label" color={colors.muted} style={{ fontFamily: fonts.regular }}> ({billingTexts(language).optional})</Txt>}
      </Txt>
      {children}
      <FieldError>{error}</FieldError>
      {hint && <Txt variant="small" color={colors.muted}>{hint}</Txt>}
    </View>
  );
}

export function FieldError({ children }: { children?: string }) {
  return children ? <Txt variant="small" color={colors.red}>{children}</Txt> : null;
}

/** Was VoiceOver und TalkBack am Feld vorlesen, samt Meldung. */
export const fieldLabel = (label: string, optional: boolean, error?: string) =>
  [label, optional && billingTexts(language).optional, error].filter(Boolean).join(", ");

export function FormInput({ label, optional = false, error, ref, ...props }: Omit<TextInputProps, "style"> & {
  label: string; optional?: boolean; error?: string; ref?: Ref<ComponentRef<typeof TextInput>>;
}) {
  return (
    <TextInput
      {...props}
      ref={ref}
      accessibilityLabel={fieldLabel(label, optional, error)}
      style={[styles.input, error && styles.invalid]}
      selectionColor={colors.accent}
      keyboardAppearance="dark"
    />
  );
}

/** Eine von mehreren Möglichkeiten, als Kachel. */
export function Choice({ label, description, checked, onSelect, disabled, invalid }: {
  label: string; description?: string; checked: boolean; onSelect: () => void; disabled?: boolean; invalid?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={description ? `${label}. ${description}` : label}
      disabled={disabled}
      onPress={onSelect}
      style={({ pressed }) => [styles.choice, invalid && styles.invalid, checked && styles.checked, pressed && { opacity: 0.75 }]}
    >
      <Ionicons name={checked ? "radio-button-on" : "radio-button-off"} size={22} color={checked ? colors.accent : colors.muted} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt style={{ fontFamily: fonts.semibold }}>{label}</Txt>
        {description && <Txt variant="small" color={colors.secondary}>{description}</Txt>}
      </View>
    </Pressable>
  );
}

export function Checkbox({ checked, onChange, disabled, error, children }: {
  checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; error?: string; children: string;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled }}
        accessibilityLabel={fieldLabel(children, false, error)}
        disabled={disabled}
        onPress={() => onChange(!checked)}
        style={({ pressed }) => [styles.checkbox, pressed && { opacity: 0.75 }]}
      >
        <Ionicons name={checked ? "checkbox" : "square-outline"} size={24} color={error ? colors.red : checked ? colors.accent : colors.muted} />
        <Txt style={{ flex: 1 }}>{children}</Txt>
      </Pressable>
      <FieldError>{error}</FieldError>
    </View>
  );
}

export const styles = StyleSheet.create({
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
  invalid: { borderColor: colors.red },
  checked: { borderColor: colors.accent, backgroundColor: colors.surface2 },
  choice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checkbox: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 44, paddingVertical: 10 },
});
