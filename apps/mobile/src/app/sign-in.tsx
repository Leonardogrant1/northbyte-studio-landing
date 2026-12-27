import { useRef, useState, type ComponentRef } from "react";
import { View, type TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useSignIn } from "@clerk/expo";
import { AuthScreen, Field, TextLink, authErrorMessage } from "@/components/AuthScreen";
import { Button, Txt } from "@/components/ui";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

type Step = "password" | "totp" | "email_code";

export default function SignInScreen() {
  const { signIn, fetchStatus } = useSignIn();
  const router = useRouter();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const loading = fetchStatus === "fetching";

  const finish = async () => {
    // Danach wechselt das Root-Layout von selbst in die App
    const { error: finalizeError } = await signIn.finalize();
    if (finalizeError) setError(authErrorMessage(finalizeError));
  };

  const submitPassword = async () => {
    if (!email.trim() || !password || loading) return;
    setError(null);
    const { error: signInError } = await signIn.password({ identifier: email.trim(), password });
    if (signInError) return setError(authErrorMessage(signInError));
    if (signIn.status === "complete") return finish();

    const factors = signIn.supportedSecondFactors?.map((f) => f.strategy) ?? [];
    if (signIn.status === "needs_second_factor" && factors.includes("totp")) return setStep("totp");
    if (factors.includes("email_code")) {
      const { error: sendError } = await signIn.mfa.sendEmailCode();
      if (sendError) return setError(authErrorMessage(sendError));
      return setStep("email_code");
    }
    setError(t("Diese Anmeldung geht nur im Web. Bitte wende dich an einen Admin.", "This sign-in only works on the web. Please contact an admin."));
  };

  const submitCode = async () => {
    if (!code.trim() || loading) return;
    setError(null);
    const args = { code: code.trim() };
    const { error: codeError } =
      step === "totp" ? await signIn.mfa.verifyTOTP(args) : await signIn.mfa.verifyEmailCode(args);
    if (codeError) return setError(authErrorMessage(codeError));
    if (signIn.status === "complete") await finish();
  };

  const restart = () => {
    void signIn.reset();
    setStep("password");
    setCode("");
    setError(null);
  };

  return (
    <AuthScreen>
        <View style={{ gap: 6 }}>
          <Txt variant="title">{step === "password" ? t("Anmelden", "Sign in") : t("Code eingeben", "Enter code")}</Txt>
          <Txt color={colors.secondary}>
            {step === "password"
              ? t("Mit der E-Mail-Adresse, an die deine Einladung ging.", "Use the email address your invitation was sent to.")
              : step === "totp"
                ? t("Den Code findest du in deiner Authenticator-App.", "You'll find the code in your authenticator app.")
                : t(`Wir haben dir einen Code an ${email.trim()} geschickt.`, `We sent a code to ${email.trim()}.`)}
          </Txt>
        </View>

        {step === "password" ? (
          <>
            <Field
              label={t("E-Mail", "Email")}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="username"
              autoComplete="email"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Field
              label={t("Passwort", "Password")}
              ref={passwordRef}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              textContentType="password"
              autoComplete="current-password"
              returnKeyType="go"
              onSubmitEditing={() => void submitPassword()}
            />
          </>
        ) : (
          <Field
            label="Code"
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            autoFocus
          />
        )}

        {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}

        {step === "password" ? (
          <Button title={t("Anmelden", "Sign in")} loading={loading} disabled={!email.trim() || !password} onPress={() => void submitPassword()} />
        ) : (
          <>
            <Button title={t("Bestätigen", "Confirm")} loading={loading} disabled={!code.trim()} onPress={() => void submitCode()} />
            <Button kind="secondary" title={t("Zurück", "Back")} onPress={restart} />
          </>
        )}
        {step === "password" && (
          <View style={{ gap: 4 }}>
            <TextLink title={t("Passwort vergessen?", "Forgot password?")} onPress={() => router.push("/forgot-password")} />
            <TextLink title={t("Einladung annehmen", "Accept invitation")} onPress={() => router.push("/invite")} />
          </View>
        )}
    </AuthScreen>
  );
}
