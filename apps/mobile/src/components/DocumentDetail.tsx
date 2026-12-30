import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { useConvex, useMutation } from "convex/react";
import * as WebBrowser from "expo-web-browser";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { STATUS_COLORS } from "./DocumentList";
import { EmptyBox, LoadError, LoadingArea } from "./Notice";
import { StatementBreakdown } from "./StatementBreakdown";
import { Button, Card, Screen, Status, Txt } from "./ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { describeStatement, formatEurCents, type StatementDetails, type StatementSummary } from "@/lib/statements";
import { colors } from "@/lib/theme";
import { useOffline } from "@/lib/useOffline";
import { useRetryableQueries } from "@/lib/useRetryableQueries";
import { language, t } from "@/lib/i18n";

const TIMEOUT_MS = 15_000;

/** Eine Gutschrift oder Stornierung mit Aufschlüsselung und PDF. */
export function DocumentDetail({ id }: { id: string }) {
  const statementId = id as Id<"affiliate_statement">;
  const requests = useMemo(() => ({ details: { query: api.affiliate_statements.mine.get, args: { statementId } } }), [statementId]);
  const { results, retry } = useRetryableQueries(requests);
  const details = results.details as StatementDetails | null | undefined | Error;
  const { statements } = useAffiliateData();
  // Aus dem Postfach steht der Kopf sofort da
  const listed = statements && !(statements instanceof Error) ? statements.documents.find((d) => d._id === id) : undefined;
  useMarkOpened(details && !(details instanceof Error) ? details : undefined);

  if (details === null) {
    return (
      <Screen>
        <EmptyBox title={t("Nicht verfügbar", "Not available")}>{t("Dieses Dokument ist nicht mehr verfügbar.", "This document is no longer available.")}</EmptyBox>
      </Screen>
    );
  }
  const failed = details instanceof Error;
  const statement = failed || details === undefined ? listed : details;
  return (
    <Screen>
      {statement && <Head statement={statement} />}
      {failed ? (
        <LoadError
          onRetry={retry}
          message={statement
            ? t("Die Aufschlüsselung konnte nicht geladen werden.", "The breakdown could not be loaded.")
            : t("Das Dokument konnte nicht geladen werden.", "The document could not be loaded.")}
        />
      ) : details ? (
        <StatementBreakdown statement={details} />
      ) : (
        <LoadingArea />
      )}
    </Screen>
  );
}

function useMarkOpened(statement: StatementSummary | undefined) {
  const markOpened = useMutation(api.affiliate_statements.mine.markOpened);
  const marked = useRef(false);
  const statementId = statement && statement.openedAt === undefined ? statement._id : undefined;
  useEffect(() => {
    if (!statementId || marked.current) return;
    marked.current = true;
    // Misslingt es, bleibt „Neu“ stehen und das nächste Öffnen versucht es wieder
    markOpened({ statementId }).catch(() => {});
  }, [statementId, markOpened]);
}

function Head({ statement }: { statement: StatementSummary }) {
  const { title, subtitle, status } = describeStatement(statement, language);
  const isCancelled = status?.tone === "cancelled";
  return (
    <>
      <View style={{ gap: 6 }}>
        <Txt variant="title" accessibilityRole="header">{title}</Txt>
        <Txt variant="small" color={colors.secondary} selectable>{subtitle}</Txt>
        {status && <Status label={status.label} color={STATUS_COLORS[status.tone]} />}
      </View>
      <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
        <Txt variant="label">{t("Gesamtbetrag", "Total amount")}</Txt>
        <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit style={isCancelled && { textDecorationLine: "line-through" }} color={isCancelled ? colors.secondary : undefined}>
          {formatEurCents(statement.grossEurCents, language)}
        </Txt>
      </Card>
      {statement.hasPdf ? (
        <PdfButton statementId={statement._id} />
      ) : (
        <Txt color={colors.secondary}>{t("PDF wird noch erstellt", "PDF is being created")}</Txt>
      )}
    </>
  );
}

/** Holt den Link erst beim Antippen: Er gilt ohne Anmeldung und soll nirgends liegen bleiben. */
function PdfButton({ statementId }: { statementId: Id<"affiliate_statement"> }) {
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

  return <Button title={t("PDF öffnen", "Open PDF")} loading={loading} onPress={() => void open()} />;
}
