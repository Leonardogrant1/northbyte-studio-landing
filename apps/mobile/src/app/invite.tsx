import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useSignUp } from "@clerk/expo";
import { useConvex } from "convex/react";
import { api } from "@backend/api";
import { AuthScreen, Field, authErrorMessage } from "@/components/AuthScreen";
import { Button, Txt } from "@/components/ui";
import { colors } from "@/lib/theme";

const MIN_PASSWORD = 8;

/**
 * Einladung annehmen: Nur mit der E-Mail, an die ein Admin eine Einladung geschickt hat, geht es weiter.
 * Die Rolle vergibt danach das Root-Layout (ClaimInvite).
 */
export default function InviteScreen() {
  const router = useRouter();
  const convex = useConvex();
  const { signUp } = useSignUp();
  const [step, setStep] = useState<"email" | "details" | "code">("email");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const complete = firstName.trim() && lastName.trim() && password && confirm;

  const run = async (action: () => Promise<string | null>) => {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      setError(await action());
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  const submitEmail = () =>
    run(async () => {
      const invite = await convex.query(api.user_invites.queries.getOpenInviteByEmail, { email: email.trim() });
      if (!invite) return "Für diese E-Mail gibt es keine offene Einladung. Schon angenommen? Dann melde dich an.";
      setStep("details");
      return null;
    });

  const submitDetails = () =>
    run(async () => {
      if (password.length < MIN_PASSWORD) return `Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`;
      if (password !== confirm) return "Die Passwörter stimmen nicht überein.";
      const created = await signUp.password({
        emailAddress: email.trim().toLowerCase(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      if (created.error) return authErrorMessage(created.error);
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) return authErrorMessage(sent.error);
      setStep("code");
      return null;
    });

  const submitCode = () =>
    run(async () => {
      const verified = await signUp.verifications.verifyEmailCode({ code: code.trim() });
      if (verified.error) return authErrorMessage(verified.error);
      if (signUp.status !== "complete") return "Die Registrierung ist unvollständig. Bitte wende dich an einen Admin.";
      const finalized = await signUp.finalize();
      return finalized.error ? authErrorMessage(finalized.error) : null;
    });

  if (step === "code") {
    return (
      <AuthScreen>
        <View style={{ gap: 6 }}>
          <Txt variant="title">Code eingeben</Txt>
          <Txt color={colors.secondary}>Wir haben dir einen Code an {email.trim()} geschickt.</Txt>
        </View>
        <Field
          label="Code"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
        />
        {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}
        <Button title="Bestätigen" loading={loading} disabled={!code.trim()} onPress={() => void submitCode()} />
        <Button
          kind="secondary"
          title="Zurück"
          disabled={loading}
          onPress={() => {
            void signUp.reset();
            setStep("details");
            setCode("");
            setError(null);
          }}
        />
      </AuthScreen>
    );
  }

  if (step === "email") {
    return (
      <AuthScreen>
        <View style={{ gap: 6 }}>
          <Txt variant="title">Einladung annehmen</Txt>
          <Txt color={colors.secondary}>Gib die E-Mail-Adresse ein, an die wir deine Einladung geschickt haben.</Txt>
        </View>
        <Field
          label="E-Mail"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
        />
        {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}
        <Button title="Weiter" loading={loading} disabled={!email.trim()} onPress={() => void submitEmail()} />
        <Button kind="secondary" title="Zurück zur Anmeldung" disabled={loading} onPress={() => router.back()} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <View style={{ gap: 6 }}>
        <Txt variant="title">Willkommen!</Txt>
        <Txt color={colors.secondary}>Einladung für {email.trim()} gefunden. Leg jetzt dein Passwort fest.</Txt>
      </View>
      <Field label="Vorname" value={firstName} onChangeText={setFirstName} textContentType="givenName" autoComplete="given-name" />
      <Field label="Nachname" value={lastName} onChangeText={setLastName} textContentType="familyName" autoComplete="family-name" />
      <Field label="Passwort" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" autoComplete="new-password" />
      <Field label="Passwort bestätigen" value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" autoComplete="new-password" />
      {/* Clerk hängt hier bei Bedarf den Bot-Schutz ein */}
      <View nativeID="clerk-captcha" />
      {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}
      <Button title="Weiter" loading={loading} disabled={!complete} onPress={() => void submitDetails()} />
      <Button kind="secondary" title="Zurück" disabled={loading} onPress={() => { setError(null); setStep("email"); }} />
    </AuthScreen>
  );
}
