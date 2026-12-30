import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Chevron } from "./OpenItems";
import { Notice } from "./Notice";
import { Txt } from "./ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { newDocumentsText } from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { language, t } from "@/lib/i18n";

/** Hinweise oben auf der Startseite: fehlende Abrechnungsdaten und neue Dokumente. Ohne Anlass nichts. */
export function AffiliateNotices() {
  const { statements, mine, dataMissing } = useAffiliateData();
  // Erst wenn beides feststeht, damit die Seite darunter nur einmal rückt
  if (statements === undefined || mine === undefined) return null;
  const newDocuments = statements && !(statements instanceof Error) ? newDocumentsText(statements.documents, language) : null;
  return <NoticeLinks dataMissing={dataMissing} newDocuments={newDocuments} />;
}

/** Reine Anzeige. `newDocuments`: Text zu ungeöffneten Dokumenten (newDocumentsText). */
export function NoticeLinks({ dataMissing, newDocuments = null }: { dataMissing: boolean; newDocuments?: string | null }) {
  const router = useRouter();
  if (!dataMissing && !newDocuments) return null;
  return (
    <View style={{ gap: 12 }}>
      {dataMissing && (
        <NoticeLink
          tone="warning"
          text={t("Ergänze deine Abrechnungsdaten, damit wir dich auszahlen können.", "Complete your billing details so that we can pay you.")}
          action={t("Daten ergänzen", "Add details")}
          onPress={() => router.push("/billing")}
        />
      )}
      {newDocuments && <NoticeLink tone="info" text={newDocuments} action={t("Ansehen", "View")} onPress={() => router.navigate("/documents")} />}
    </View>
  );
}

function NoticeLink({ tone, text, action, onPress }: { tone: "warning" | "info"; text: string; action: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.7 }}>
      <Notice tone={tone}>
        <View style={styles.row}>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Txt>{text}</Txt>
            <Txt variant="label" style={{ fontFamily: fonts.semibold }} color={tone === "warning" ? colors.yellow : colors.accent}>{action}</Txt>
          </View>
          <Chevron />
        </View>
      </Notice>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
});
