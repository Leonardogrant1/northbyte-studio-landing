import { useState } from "react";
import { Alert } from "react-native";
import { useConvex } from "convex/react";
import * as WebBrowser from "expo-web-browser";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { Button } from "./ui";
import { useOffline } from "@/lib/useOffline";
import { t } from "@/lib/i18n";

const TIMEOUT_MS = 15_000;

/** Holt den Link erst beim Antippen: Er gilt ohne Anmeldung und soll nirgends liegen bleiben. */
export function PdfButton({ statementId, kind }: { statementId: Id<"affiliate_statement">; kind?: "primary" | "secondary" }) {
  const convex = useConvex();
  const offline = useOffline();
  const [loading, setLoading] = useState(false);

  const open = async () => {
    if (offline) {
      Alert.alert(t("Keine Verbindung", "No connection"), t("Das PDF lässt sich gerade nicht laden.", "The PDF cannot be loaded right now."));
      return;
    }
    setLoading(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      });
      const url = await Promise.race([convex.query(api.affiliate_statements.mine.getPdfUrl, { statementId }), timeout]);
      if (url) await WebBrowser.openBrowserAsync(url);
      else Alert.alert(t("Das PDF ist noch nicht fertig", "The PDF is not ready yet"), t("Bitte versuche es später noch einmal.", "Please try again later."));
    } catch {
      // Bewusst ohne Log, die Meldung könnte den Link enthalten
      Alert.alert(t("Das PDF konnte nicht geladen werden", "The PDF could not be loaded"), t("Bitte versuche es noch einmal.", "Please try again."));
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  };

  return <Button kind={kind} title={t("PDF öffnen", "Open PDF")} loading={loading} onPress={() => void open()} />;
}
