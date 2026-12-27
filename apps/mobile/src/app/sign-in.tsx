import { useRef, useState, type ComponentRef } from "react";
import { View, type TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useSignIn } from "@clerk/expo";
import { AuthScreen, Field, TextLink, authErrorMessage } from "@/components/AuthScreen";
import { Button, Txt } from "@/components/ui";
import { colors } from "@/lib/theme";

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
    setError("Diese Anmeldung geht nur im Web. Bitte wende dich an einen Admin.");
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
          <Txt variant="title">{step === "password" ? "Anmelden" : "Code eingeben"}</Txt>
          <Txt color={colors.secondary}>
            {step === "password"
              ? "Mit der E-Mail-Adresse, an die deine Einladung ging."
              : step === "totp"
                ? "Den Code findest du in deiner Authenticator-App."
                : `Wir haben dir einen Code an ${email.trim()} geschickt.`}
          </Txt>
        </View>

        {step === "password" ? (
          <>
            <Field
              label="E-Mail"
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
              label="Passwort"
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
          <Button title="Anmelden" loading={loading} disabled={!email.trim() || !password} onPress={() => void submitPassword()} />
        ) : (
          <>
            <Button title="Bestätigen" loading={loading} disabled={!code.trim()} onPress={() => void submitCode()} />
            <Button kind="secondary" title="Zurück" onPress={restart} />
          </>
        )}
        {step === "password" && (
          <View style={{ gap: 4 }}>
            <TextLink title="Passwort vergessen?" onPress={() => router.push("/forgot-password")} />
            <TextLink title="Einladung annehmen" onPress={() => router.push("/invite")} />
          </View>
        )}
    </AuthScreen>
  );
}
