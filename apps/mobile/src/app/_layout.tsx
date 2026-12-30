import { useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { ClerkProvider, useAuth, useUser } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { Figtree_400Regular, Figtree_600SemiBold, Figtree_700Bold, useFonts } from "@expo-google-fonts/figtree";
import { ConvexReactClient, useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import * as Notifications from "expo-notifications";
import { Stack, useRouter, type Href } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { api } from "@backend/api";
import { AppPicker } from "@/components/AppPicker";
import { Button, Loading, Txt } from "@/components/ui";
import { Waiting } from "@/components/Waiting";
import { AffiliateDataProvider } from "@/lib/affiliateData";
import { isAdminPaymentsUrl, isPaymentsUrl } from "@/lib/paymentsUrl";
import { PushProvider } from "@/lib/pushProblem";
import { SessionProvider, type CurrentUser } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { useAuthWithRetry } from "@/lib/useAuthWithRetry";
import { t } from "@/lib/i18n";

const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL;
const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
if (!convexUrl || !publishableKey) {
  throw new Error("EXPO_PUBLIC_CONVEX_URL oder EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY fehlt (.env.local bzw. eas.json)");
}
const convex = new ConvexReactClient(convexUrl, { unsavedChangesWarning: false });

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Figtree_400Regular, Figtree_600SemiBold, Figtree_700Bold });
  const ready = fontsLoaded || fontError !== null;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;

  return (
    <ClerkProvider publishableKey={publishableKey!} tokenCache={tokenCache}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuthWithRetry}>
        <StatusBar style="light" />
        <RootNavigator />
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

function RootNavigator() {
  const { isLoaded, isSignedIn } = useAuth();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const user = useQuery(api.users.queries.getCurrentUser, isAuthenticated ? {} : "skip");

  if (!isLoaded || isLoading || (isAuthenticated && user === undefined)) return <Waiting />;
  if (isSignedIn && !isAuthenticated) {
    return <Connecting />;
  }
  if (isSignedIn && !user) {
    return <ClaimInvite />;
  }
  if (!user) return <Navigator user={null} />;
  return (
    <SessionProvider key={user._id} user={user}>
      <PushProvider>
        <AffiliateDataProvider>
          <Navigator user={user} />
          <OpenFromNotification user={user} />
        </AffiliateDataProvider>
      </PushProvider>
    </SessionProvider>
  );
}

function Navigator({ user }: { user: CurrentUser | null }) {
  const isAdmin = user?.type === "admin";
  const start = user ? "(menu)" : "sign-in";
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.accent,
        headerTitleStyle: { color: colors.text, fontFamily: fonts.semibold },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={user === null} redirectTo={start}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="invite" options={{ headerShown: false }} />
        <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={user !== null} redirectTo={start}>
        <Stack.Screen name="(menu)" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={isAdmin || user?.type === "support"} redirectTo={start}>
        <Stack.Screen name="ticket/[id]" options={{ title: "Ticket" }} />
      </Stack.Protected>
      <Stack.Protected guard={user?.type === "affiliate"} redirectTo={start}>
        <Stack.Screen name="payout/[id]" options={{ title: t("Dokument", "Document") }} />
        <Stack.Screen name="billing" options={{ title: t("Abrechnungsdaten", "Billing details") }} />
      </Stack.Protected>
      <Stack.Protected guard={isAdmin} redirectTo={start}>
        <Stack.Screen
          name="affiliate/[id]"
          options={{
            title: "Affiliate",
            headerRight: () => <AppPicker />,
            // iOS 26 legt sonst eine zweite Glas-Hülle um die Auswahl; auf Android gilt headerRight
            unstable_headerRightItems: () => [{ type: "custom", element: <AppPicker edgeInset={0} />, hidesSharedBackground: true }],
          }}
        />
        <Stack.Screen name="payment/[id]" options={{ title: t("Abrechnung", "Statement") }} />
        <Stack.Screen name="bug/[id]" options={{ title: "Bug" }} />
        <Stack.Screen name="feature/[id]" options={{ title: t("Feature-Wunsch", "Feature request") }} />
      </Stack.Protected>
    </Stack>
  );
}

/** Angetippter Push öffnet den passenden Bildschirm, auch beim Kaltstart. */
function OpenFromNotification({ user }: { user: CurrentUser }) {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = response.notification.request.content.data?.url;
    Notifications.clearLastNotificationResponse();
    if (typeof url !== "string") return;
    if (/^\/(ticket|bug|feature)\/[a-z0-9]+$/i.test(url)) router.push(url as Href);
    else if (url === "/" || url === "/affiliates") router.navigate(url);
    else if (isAdminPaymentsUrl(url)) router.navigate(user.type === "admin" ? (url as Href) : "/");
    // Admins mit eigenem Affiliate-Profil haben diese Bildschirme nicht
    else if (isPaymentsUrl(url)) router.navigate(user.type === "affiliate" ? (url as Href) : "/");
  }, [response, router, user._id, user.type]);
  return null;
}

/** Direkt nach dem Login braucht Convex einen Moment, bis es das Clerk-Login kennt. Erst danach ist es ein Fehler. */
function Connecting() {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 10_000);
    return () => clearTimeout(timer);
  }, []);
  if (!timedOut) return <Loading />;
  return <Blocked title={t("Keine Verbindung", "No connection")} text={t("Dein Login konnte nicht bestätigt werden. Melde dich bitte neu an.", "We couldn't confirm your sign-in. Please sign in again.")} />;
}

/**
 * Angemeldet, aber noch ohne Rolle: löst die offene Einladung ein. Das passiert hier und nicht in der
 * Registrierung, damit es auch nach einem Abbruch oder einer Registrierung ohne Netz weitergeht.
 */
function ClaimInvite() {
  const { user } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress;
  const invite = useQuery(api.user_invites.queries.getOpenInviteByEmail, email ? { email } : "skip");
  const claim = useMutation(api.users.mutations.createUserFromInvite);
  const claimed = useRef(false);
  const [failed, setFailed] = useState(false);
  const inviteId = invite?._id;
  const name = user?.firstName ?? undefined;
  const lastName = user?.lastName ?? undefined;

  useEffect(() => {
    if (!inviteId || claimed.current) return;
    claimed.current = true;
    claim({ inviteId, name, lastName }).catch((error) => {
      console.warn("[invite]", error);
      setFailed(true);
    });
  }, [inviteId, name, lastName, claim]);

  if (failed) {
    return <Blocked title={t("Das hat nicht geklappt", "That didn't work")} text={t("Deine Einladung konnte nicht eingelöst werden. Melde dich bitte neu an.", "Your invitation couldn't be redeemed. Please sign in again.")} />;
  }
  if (invite === null) {
    return <Blocked title={t("Kein Zugang", "No access")} text={t("Für diesen Account gibt es keine Einladung. Bitte wende dich an einen Admin.", "There is no invitation for this account. Please contact an admin.")} />;
  }
  return <Loading />;
}

function Blocked({ title, text }: { title: string; text: string }): ReactNode {
  const { signOut } = useAuth();
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: 16, padding: 24, backgroundColor: colors.background }}>
      <Txt variant="title">{title}</Txt>
      <Txt color={colors.secondary}>{text}</Txt>
      <Button title={t("Abmelden", "Sign out")} onPress={() => void signOut()} />
    </View>
  );
}
