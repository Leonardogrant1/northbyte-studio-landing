import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useSignUp } from "@clerk/expo";
import { useConvex } from "convex/react";
import { api } from "@backend/api";
import { AuthScreen, Field, authErrorMessage } from "@/components/AuthScreen";
import { Button, Txt } from "@/components/ui";
import { colors } from "@/lib/theme";
import { t } from "@/lib/i18n";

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
      if (!invite) return t("Für diese E-Mail gibt es keine offene Einladung. Schon angenommen? Dann melde dich an.", "There is no open invitation for this email. Already accepted it? Then sign in.");
      setStep("details");
      return null;
    });

  const submitDetails = () =>
    run(async () => {
      if (password.length < MIN_PASSWORD) return t(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`, `The password needs at least ${MIN_PASSWORD} characters.`);
      if (password !== confirm) return t("Die Passwörter stimmen nicht überein.", "The passwords don't match.");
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
      if (signUp.status !== "complete") return t("Die Registrierung ist unvollständig. Bitte wende dich an einen Admin.", "Your registration is incomplete. Please contact an admin.");
      const finalized = await signUp.finalize();
      return finalized.error ? authErrorMessage(finalized.error) : null;
    });

  if (step === "code") {
    return (
      <AuthScreen>
        <View style={{ gap: 6 }}>
          <Txt variant="title">{t("Code eingeben", "Enter code")}</Txt>
          <Txt color={colors.secondary}>{t(`Wir haben dir einen Code an ${email.trim()} geschickt.`, `We sent a code to ${email.trim()}.`)}</Txt>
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
        <Button title={t("Bestätigen", "Confirm")} loading={loading} disabled={!code.trim()} onPress={() => void submitCode()} />
        <Button
          kind="secondary"
          title={t("Zurück", "Back")}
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
          <Txt variant="title">{t("Einladung annehmen", "Accept invitation")}</Txt>
          <Txt color={colors.secondary}>{t("Gib die E-Mail-Adresse ein, an die wir deine Einladung geschickt haben.", "Enter the email address we sent your invitation to.")}</Txt>
        </View>
        <Field
          label={t("E-Mail", "Email")}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
        />
        {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}
        <Button title={t("Weiter", "Continue")} loading={loading} disabled={!email.trim()} onPress={() => void submitEmail()} />
        <Button kind="secondary" title={t("Zurück zur Anmeldung", "Back to sign-in")} disabled={loading} onPress={() => router.back()} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen>
      <View style={{ gap: 6 }}>
        <Txt variant="title">{t("Willkommen!", "Welcome!")}</Txt>
        <Txt color={colors.secondary}>{t(`Einladung für ${email.trim()} gefunden. Leg jetzt dein Passwort fest.`, `We found the invitation for ${email.trim()}. Now set your password.`)}</Txt>
      </View>
      <Field label={t("Vorname", "First name")} value={firstName} onChangeText={setFirstName} textContentType="givenName" autoComplete="given-name" />
      <Field label={t("Nachname", "Last name")} value={lastName} onChangeText={setLastName} textContentType="familyName" autoComplete="family-name" />
      <Field label={t("Passwort", "Password")} value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" autoComplete="new-password" />
      <Field label={t("Passwort bestätigen", "Confirm password")} value={confirm} onChangeText={setConfirm} secureTextEntry textContentType="newPassword" autoComplete="new-password" />
      {/* Clerk hängt hier bei Bedarf den Bot-Schutz ein */}
      <View nativeID="clerk-captcha" />
      {error && <Txt color={colors.red} accessibilityLiveRegion="polite">{error}</Txt>}
      <Button title={t("Weiter", "Continue")} loading={loading} disabled={!complete} onPress={() => void submitDetails()} />
      <Button kind="secondary" title={t("Zurück", "Back")} disabled={loading} onPress={() => { setError(null); setStep("email"); }} />
    </AuthScreen>
  );
}
