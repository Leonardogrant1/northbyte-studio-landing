import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useMutation } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { Checkbox, FormField, FormInput } from "./formFields";
import { EmptyBox, LoadError, LoadingArea, Notice } from "./Notice";
import { TONE_COLORS, WebButton } from "./PaymentsOverview";
import { PdfButton } from "./PdfButton";
import { Button, Card, Screen, Status, Txt } from "./ui";
import {
  accountRows, accountSwitch, describePayment, draftText, isPayable, needsConfirmation, transferRows, warningsFor, type AdminStatement, type CopyLine,
} from "@/lib/adminPayments";
import { convexErrorText } from "@/lib/convexError";
import { formatDay, formatEurCents, vatLines } from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { useOffline } from "@/lib/useOffline";
import { useRetryableQueries } from "@/lib/useRetryableQueries";
import { language, t } from "@/lib/i18n";

/** Eine Abrechnung für Admins: Betrag, PDF, Konto zum Überweisen und „bezahlt“. */
export function PaymentDetail({ id }: { id: string }) {
  const statementId = id as Id<"affiliate_statement">;
  const requests = useMemo(() => ({ details: { query: api.affiliate_statements.admin.get, args: { statementId } } }), [statementId]);
  const { results, retry } = useRetryableQueries(requests);
  const statement = results.details as AdminStatement | null | undefined | Error;

  if (statement instanceof Error) {
    return <Screen><LoadError message={t("Die Abrechnung konnte nicht geladen werden.", "The statement could not be loaded.")} onRetry={retry} /></Screen>;
  }
  if (statement === undefined) return <Screen><LoadingArea /></Screen>;
  if (statement === null) {
    return (
      <Screen>
        <EmptyBox title={t("Nicht verfügbar", "Not available")}>{t("Diese Abrechnung gibt es nicht mehr.", "This statement no longer exists.")}</EmptyBox>
      </Screen>
    );
  }
  return (
    <Screen automaticallyAdjustKeyboardInsets>
      <Head statement={statement} />
      {statement.status === "draft" && (
        <Notice tone="info">
          <Txt>{draftText(statement.draftReason, language)}</Txt>
          <WebButton statementId={id} title={t("Im Web klären", "Sort out on the web")} />
        </Notice>
      )}
      {statement.mailError.length > 0 && (
        <Notice tone="warning">
          <Txt>{t("Eine E-Mail an den Affiliate kam nicht raus. Im Web kannst du sie erneut senden.", "An email to the affiliate was not sent. You can send it again on the web.")}</Txt>
        </Notice>
      )}
      {isPayable(statement) && <Pay statement={statement} />}
      {statement.status === "paid" && <Paid statement={statement} />}
    </Screen>
  );
}

function Head({ statement: s }: { statement: AdminStatement }) {
  const { subtitle, tone, label } = describePayment({ ...s, cancelsNumber: s.cancels?.number, cancelledByNumber: s.cancelledBy?.number }, language);
  return (
    <>
      <View style={{ gap: 6 }}>
        <Txt variant="title" accessibilityRole="header">{s.affiliateName}</Txt>
        <Txt variant="small" color={colors.secondary} selectable>{subtitle}</Txt>
        <Status label={label} color={TONE_COLORS[tone]} />
      </View>
      <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
        <Txt variant="label">{t("Gesamtbetrag", "Total amount")}</Txt>
        <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{formatEurCents((s.liveTotals ?? s).grossEurCents, language)}</Txt>
        <Txt variant="small" color={colors.secondary}>
          {[
            `${t("Provision netto", "Commission, net")} ${formatEurCents((s.liveTotals ?? s).netEurCents, language)}`,
            ...vatLines((s.liveTotals ?? s).vat, language).map((v) => `${v.label} ${formatEurCents(v.vatCents, language)}`),
          ].join(" · ")}
        </Txt>
      </Card>
      {s.hasPdf ? (
        <PdfButton kind="secondary" statementId={s._id} />
      ) : s.status !== "draft" && (
        <Txt color={colors.secondary}>
          {s.pdfError
            ? t("Das PDF konnte nicht erstellt werden. Im Web kannst du es neu erzeugen.", "The PDF could not be created. You can create it again on the web.")
            : t("PDF wird noch erstellt", "PDF is being created")}
        </Txt>
      )}
    </>
  );
}

function Pay({ statement: s }: { statement: AdminStatement }) {
  const markPaid = useMutation(api.affiliate_statements.admin.markPaid);
  const offline = useOffline();
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const { payTo } = s;
  // Das Konto, das der Admin beim Öffnen gesehen hat; ein neues muss er erst bestätigen
  const [openedWith, setOpenedWith] = useState(payTo?.billingUpdatedAt ?? null);
  if (openedWith === null && payTo) setOpenedWith(payTo.billingUpdatedAt);
  const [confirmedFor, setConfirmedFor] = useState<number | null>(null);
  // Während die Rückfrage offen ist, kann sich das Konto noch ändern
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  }, [s]);

  if (!payTo) {
    return (
      <Notice tone="warning">
        <Txt style={styles.bold}>{t("Kein gültiges Konto", "No valid account")}</Txt>
        <Txt>{t("Die Abrechnungsdaten sind unvollständig. Ergänze sie zuerst im Web.", "The billing details are incomplete. Complete them on the web first.")}</Txt>
        <WebButton statementId={s._id} title={t("Im Web öffnen", "Open on the web")} />
      </Notice>
    );
  }

  const { billingUpdatedAt } = payTo;
  const switched = accountSwitch(s, language);
  const changedNow = billingUpdatedAt !== openedWith;
  const unconfirmed = needsConfirmation(s, openedWith, confirmedFor);
  const amount = formatEurCents(s.grossEurCents, language);

  const pay = async () => {
    if (latest.current.payTo?.billingUpdatedAt !== billingUpdatedAt) {
      Alert.alert(t("Das Konto wurde gerade geändert", "The account was just changed"), t("Bitte prüf es noch einmal.", "Please check it again."));
      return;
    }
    setSaving(true);
    try {
      await markPaid({ statementId: s._id, reference: reference.trim() || undefined, billingUpdatedAt });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert(
        t("Nicht als bezahlt markiert", "Not marked as paid"),
        convexErrorText(error, language) ?? t("Bitte prüf den Status und versuch es noch einmal.", "Please check the status and try again."),
      );
    } finally {
      setSaving(false);
    }
  };

  const ask = () => {
    // Ohne Verbindung würde Convex die Änderung erst irgendwann später senden
    if (offline) {
      Alert.alert(t("Keine Verbindung", "No connection"), t("Versuch es noch einmal, sobald du online bist.", "Try again once you are online."));
      return;
    }
    Alert.alert(
      t("Schon überwiesen?", "Already paid?"),
      `${t(`Hast du ${amount} an ${s.affiliateName} überwiesen?`, `Have you sent ${amount} to ${s.affiliateName}?`)} ${
        s.isMailReachable
          ? t("Der Affiliate bekommt danach eine Nachricht.", "The affiliate will be notified.")
          : t("Der Affiliate ist nicht per E-Mail erreichbar. Sag am besten selbst Bescheid.", "The affiliate cannot be reached by email. Best let them know yourself.")
      }`,
      [
        { text: t("Abbrechen", "Cancel"), style: "cancel" },
        { text: t("Ja, ist überwiesen", "Yes, it's paid"), onPress: () => void pay() },
      ],
    );
  };

  return (
    <>
      {warningsFor(s, language).map((w) => (
        <Notice key={w.title} tone="warning">
          <Txt style={styles.bold}>{w.title}</Txt>
          <Txt>{w.text}</Txt>
        </Notice>
      ))}
      <View style={{ gap: 12 }}>
        <Txt variant="heading" accessibilityRole="header">{t("Überweisung", "Transfer")}</Txt>
        {!saving && (switched || changedNow) && (
          <Notice tone="warning">
            <Txt style={styles.bold}>
              {switched?.day ? t(`Das Konto wurde am ${switched.day} geändert`, `The account was changed on ${switched.day}`) : t("Die Abrechnungsdaten wurden geändert", "The billing details were changed")}
            </Txt>
            {switched?.old && <Txt>{t("Auf dem Dokument", "On the document")}: {switched.old}{"\n"}{t("Jetzt gültig", "Valid now")}: {switched.current}</Txt>}
            <Txt>{t("Hast du schon auf das alte Konto überwiesen, klär das zuerst.", "If you already paid to the old account, sort that out first.")}</Txt>
            <Checkbox checked={!unconfirmed} onChange={(checked) => setConfirmedFor(checked ? billingUpdatedAt : null)}>
              {t("Ich habe das Konto unten geprüft", "I have checked the account below")}
            </Checkbox>
          </Notice>
        )}
        <CopyCard rows={transferRows(s, payTo.account, language)} />
      </View>
      <FormField label={t("Referenz", "Payment reference")} optional hint={t("Zum Beispiel die Transaktionsnummer der Bank. Nur Admins sehen sie.", "For example the bank's transaction number. Only admins see it.")}>
        <FormInput label={t("Referenz", "Payment reference")} optional value={reference} onChangeText={setReference} editable={!saving} autoCorrect={false} autoCapitalize="none" />
      </FormField>
      <Button title={t("Als bezahlt markieren", "Mark as paid")} loading={saving} disabled={unconfirmed} onPress={ask} />
    </>
  );
}

function Paid({ statement: s }: { statement: AdminStatement }) {
  const by = s.statusLog.findLast((entry) => entry.status === "paid")?.byName;
  const rows = [
    ...(s.paidAt === undefined ? [] : [{ label: t("Bezahlt am", "Paid on"), text: formatDay(s.paidAt, language), copy: null }]),
    ...(by ? [{ label: t("Markiert von", "Marked by"), text: by, copy: null }] : []),
    ...(s.paidAccount ? accountRows(s.paidAccount, language) : []),
    ...(s.paidReference ? [{ label: t("Referenz", "Payment reference"), text: s.paidReference, copy: s.paidReference }] : []),
  ];
  return (
    <View style={{ gap: 12 }}>
      <Txt variant="heading" accessibilityRole="header">{t("Zahlung", "Payment")}</Txt>
      <CopyCard rows={rows} />
      <Txt variant="small" color={colors.muted}>{t("Aus Versehen markiert? Im Web kannst du es zurücksetzen.", "Marked by mistake? You can reset it on the web.")}</Txt>
    </View>
  );
}

function CopyCard({ rows }: { rows: (Omit<CopyLine, "copy"> & { copy: string | null })[] }) {
  return (
    <Card>
      {rows.map((row, index) => (
        <View key={row.label} style={[styles.row, index < rows.length - 1 && styles.border]}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="small" color={colors.secondary}>{row.label}</Txt>
            <Txt selectable style={{ fontVariant: ["tabular-nums"] }}>{row.text}</Txt>
          </View>
          {row.copy !== null && <CopyButton label={row.label} text={row.copy} />}
        </View>
      ))}
    </Card>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${copied ? t("kopiert", "copied") : t("kopieren", "copy")}`}
      onPress={async () => {
        await Clipboard.setStringAsync(text);
        setCopied(true);
        void Haptics.selectionAsync();
      }}
      style={({ pressed }) => [styles.copy, pressed && { opacity: 0.6 }]}
    >
      <Txt style={{ fontFamily: fonts.semibold }} color={colors.accent}>{copied ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bold: { fontFamily: fonts.semibold },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 4, paddingVertical: 8, minHeight: 60 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
  copy: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
});
