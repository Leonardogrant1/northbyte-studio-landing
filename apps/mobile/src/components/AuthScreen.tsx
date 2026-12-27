import type { ComponentRef, ReactNode, Ref } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Txt } from "./ui";
import { colors, fonts } from "@/lib/theme";

const MESSAGES: Record<string, string> = {
  form_identifier_not_found: "E-Mail oder Passwort ist falsch.",
  form_password_incorrect: "E-Mail oder Passwort ist falsch.",
  form_password_or_identifier_incorrect: "E-Mail oder Passwort ist falsch.",
  form_param_format_invalid: "Diese E-Mail-Adresse ist ungültig.",
  form_code_incorrect: "Der Code ist falsch.",
  verification_expired: "Der Code ist abgelaufen. Bitte fang nochmal an.",
  form_identifier_exists: "Für diese E-Mail gibt es schon einen Account. Melde dich damit an.",
  form_password_length_too_short: "Das Passwort ist zu kurz.",
  too_many_requests: "Zu viele Versuche. Bitte warte kurz.",
  user_locked: "Dein Account ist vorübergehend gesperrt. Bitte versuch es später nochmal.",
  form_password_pwned: "Dieses Passwort ist aus einem Datenleck bekannt. Bitte nimm ein anderes.",
};

/** Clerk-Fehler auf Deutsch. */
export function authErrorMessage(error: unknown) {
  const e = error as { code?: string; errors?: { code?: string }[] };
  return MESSAGES[e.errors?.[0]?.code ?? e.code ?? ""] ?? "Das hat nicht geklappt. Bitte versuch es nochmal.";
}

/** Rahmen für Anmelden und Registrieren, mit Logo. */
export function AuthScreen({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Image source={require("../../assets/logo.png")} style={styles.logo} accessibilityIgnoresInvertColors alt="NorthByte Studio" />
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return (
    <View style={{ gap: 8 }}>
      <Txt variant="label">{label}</Txt>
      <TextInput {...props} accessibilityLabel={label} style={styles.input} selectionColor={colors.accent} />
    </View>
  );
}

export function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
    >
      <Txt variant="label" color={colors.accent}>{title}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, gap: 20 },
  logo: { width: 177, height: 56, marginBottom: 12 },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 16,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
