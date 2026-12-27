import { useState } from "react";
import { Alert, View } from "react-native";
import { useRouter } from "expo-router";
import { useSignIn } from "@clerk/expo";
import { AuthScreen, Field, authErrorMessage } from "@/components/AuthScreen";
import { Button, Txt } from "@/components/ui";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

const MIN_PASSWORD = 8;

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { signIn } = useSignIn();
  const [step, setStep] = useState<"email" | "code" | "password">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Führt die Schritte nacheinander aus und stoppt beim ersten Fehler. */
  const run = async (...steps: (() => Promise<{ error: unknown }>)[]) => {
    if (loading) return false;
    setError(null);
    setLoading(true);
    try {
      for (const next of steps) {
        const result = await next();
        if (result.error) {
          setError(authErrorMessage(result.error));
          return false;
        }
      }
      return true;
    } catch (cause) {
      setError(authErrorMessage(cause));
      return false;
    } finally {
      setLoading(false);
    }
  };

  const sendCode = async () => {
    const sent = await run(
      () => signIn.create({ identifier: email.trim() }),
      () => signIn.resetPasswordEmailCode.sendCode(),
    );
    if (sent) setStep("code");
  };

  const verifyCode = async () => {
    if (await run(() => signIn.resetPasswordEmailCode.verifyCode({ code: code.trim() }))) setStep("password");
  };

  const savePassword = async () => {
    if (password.length < MIN_PASSWORD) return setError(t(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`, `The password needs at least ${MIN_PASSWORD} characters.`));
    const saved = await run(() => signIn.resetPasswordEmailCode.submitPassword({ password, signOutOfOtherSessions: true }));
    if (!saved) return;
    // Danach wechselt das Root-Layout von selbst in die App
    if (signIn.status === "complete") return void (await run(() => signIn.finalize()));
    // Mit zweitem Faktor geht es über die normale Anmeldung weiter
    void signIn.reset();
    Alert.alert(t("Passwort geändert", "Password changed"), t("Melde dich jetzt mit deinem neuen Passwort an.", "Now sign in with your new password."));
    router.back();
  };

  return (
    <AuthScreen>
      <View style={{ gap: 6 }}>
        <Txt variant="title">
          {step === "email" ? t("Passwort vergessen", "Forgot password") : step === "code" ? t("Code eingeben", "Enter code") : t("Neues Passwort", "New password")}
        </Txt>
        <Txt color={colors.secondary}>
          {step === "email"
            ? t("Wir schicken dir einen Code per E-Mail.", "We'll email you a code.")
            : step === "code"
              ? t(`Wir haben dir einen Code an ${email.trim()} geschickt.`, `We sent a code to ${email.trim()}.`)
              : t("Auf anderen Geräten wirst du dabei abgemeldet.", "You'll be signed out on your other devices.")}
        </Txt>
      </View>

      {step === "email" && (
        <Field
          key="email"
          label={t("E-Mail", "Email")}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
        />
      )}
      {step === "code" && (
        <Field
          key="code"
          label="Code"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
        />
      )}
      {step === "password" && (
        <Field
          key="password"
          label={t("Neues Passwort", "New password")}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          textContentType="newPassword"
          autoComplete="new-password"
          autoFocus
        />
      )}

      {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}

      {step === "email" && <Button title={t("Code senden", "Send code")} loading={loading} disabled={!email.trim()} onPress={() => void sendCode()} />}
      {step === "code" && <Button title={t("Bestätigen", "Confirm")} loading={loading} disabled={!code.trim()} onPress={() => void verifyCode()} />}
      {step === "password" && <Button title={t("Speichern", "Save")} loading={loading} disabled={!password} onPress={() => void savePassword()} />}
      <Button
        kind="secondary"
        title={t("Zurück zur Anmeldung", "Back to sign-in")}
        disabled={loading}
        onPress={() => {
          void signIn.reset();
          router.back();
        }}
      />
    </AuthScreen>
  );
}
