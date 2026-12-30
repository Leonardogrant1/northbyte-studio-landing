import { useEffect, useRef, useState, type ComponentRef, type RefObject } from "react";
import { AccessibilityInfo, Alert, View, type ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@backend/api";
import { BillingForm } from "./BillingForm";
import { BillingSummary } from "./BillingSummary";
import { Notice } from "./Notice";
import { Button, Txt } from "./ui";
import { afterAnswer, leaveQuestion } from "@/lib/leaving";
import { afterSaveText } from "@/lib/statements";
import { colors, fonts } from "@/lib/theme";
import { useBillingForm } from "@/lib/useBillingForm";
import { useOffline } from "@/lib/useOffline";
import { language, t } from "@/lib/i18n";

type MyBilling = NonNullable<FunctionReturnType<typeof api.affiliate_billing.queries.getMine>>;
type Scroll = RefObject<ComponentRef<typeof ScrollView> | null>;

const SAVED = t("Abrechnungsdaten gespeichert.", "Billing details saved.");
const COMPLETE = t("Danke, deine Abrechnungsdaten sind vollständig.", "Thank you, your billing details are complete.");

/** Abrechnungsdaten des eingeloggten Affiliates. `drafts`: Abrechnungen, die noch auf vollständige Daten warten. */
export function BillingDetails({ mine, drafts, scroll }: { mine: MyBilling; drafts: number; scroll: Scroll }) {
  const router = useRouter();
  // Auch bei der ersten Eingabe gesetzt: Werden die Daten anderswo vollständig, ersetzt die Kurzfassung nie ein begonnenes Formular
  const [editing, setEditing] = useState(false);
  /** Meldung nach dem Speichern; `next` nur, wenn die Daten vorher unvollständig waren. */
  const [saved, setSaved] = useState<{ title: string; next?: string } | null>(null);
  const { billing, meta } = mine;

  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: false });
  const onSaved = (noVatId: boolean) => {
    const done = meta.complete ? { title: SAVED } : { title: COMPLETE, next: afterSaveText({ drafts, noVatId }, Date.now(), language) };
    setSaved(done);
    setEditing(false);
    toTop();
    AccessibilityInfo.announceForAccessibility([done.title, done.next].filter(Boolean).join(" "));
  };

  return (
    <View style={{ gap: 20 }}>
      {saved && (
        <Notice tone="success">
          <View style={{ gap: 4 }}>
            <Txt style={{ fontFamily: fonts.semibold }}>{saved.title}</Txt>
            {saved.next && <Txt variant="small" color={colors.secondary}>{saved.next}</Txt>}
          </View>
          {saved.next && <Button kind="secondary" title={t("Zu den Dokumenten", "Go to documents")} onPress={() => router.dismissTo("/documents")} />}
        </Notice>
      )}
      {billing && meta.complete && !editing ? (
        <BillingSummary
          billing={billing}
          onEdit={() => {
            setEditing(true);
            setSaved(null);
            toTop();
          }}
        />
      ) : (
        <Editor
          mine={mine}
          scroll={scroll}
          onDirty={() => setEditing(true)}
          onDone={onSaved}
          onCancel={meta.complete ? () => { setEditing(false); toTop(); } : undefined}
        />
      )}
    </View>
  );
}

function Editor({ mine: { billing, meta }, scroll, onDirty, onDone, onCancel }: {
  mine: MyBilling; scroll: Scroll; onDirty: () => void; onDone: (noVatId: boolean) => void; onCancel?: () => void;
}) {
  const saveMine = useMutation(api.affiliate_billing.mutations.saveMine);
  const offline = useOffline();
  const consentAt = "consentAt" in meta ? meta.consentAt : undefined;
  /** Trotz laufendem Speichern gegangen: Ein Fehler hätte sonst keinen Platz mehr. */
  const left = useRef(false);
  const { consent, setConsent, dirty, progress, ...form } = useBillingForm({
    initial: billing,
    updatedAt: "updatedAt" in meta ? meta.updatedAt : null,
    needsConsent: consentAt === undefined,
    save: async (input, given, expectedUpdatedAt) => {
      const savedAt = await saveMine({ billing: input, consent: given, expectedUpdatedAt }).catch((error) => {
        if (left.current) Alert.alert(t("Nicht gespeichert", "Not saved"), t("Deine Abrechnungsdaten wurden nicht gespeichert. Bitte gib sie noch einmal ein.", "Your billing details were not saved. Please enter them again."));
        throw error;
      });
      onDone(input.noVatId === true);
      return savedAt;
    },
  });
  // Zurück-Knopf, Wischgeste und Zurück-Taste
  usePreventRemove(dirty || form.saving, ({ repeat }) => askToLeave(repeat));

  const latest = useRef({ dirty, offline });
  useEffect(() => {
    latest.current = { dirty, offline };
  });
  const askToLeave = (leave: () => void) => {
    const { savingSince, saves } = progress();
    const question = leaveQuestion({ ...latest.current, savingSince, now: Date.now() });
    if (question === null) return leave();
    if (question === "saving") return showSaving();
    showQuestion(question, () => {
      const now = progress();
      const next = afterAnswer(question, { saving: now.savingSince !== null, savedMeanwhile: now.saves > saves });
      if (next === "ask") return askToLeave(leave);
      if (next === "saved") return Alert.alert(t("Schon gespeichert", "Already saved"), t("Deine Eingaben wurden inzwischen gespeichert.", "Your input has been saved in the meantime."));
      left.current = now.savingSince !== null;
      leave();
    });
  };

  return (
    <BillingForm
      {...form}
      scroll={scroll}
      onChange={(field, value) => {
        onDirty();
        form.onChange(field, value);
      }}
      offline={offline}
      onCancel={onCancel && (() => askToLeave(onCancel))}
      consent={consentAt === undefined ? { kind: "checkbox", checked: consent, onChange: (checked) => { onDirty(); setConsent(checked); } } : { kind: "given", at: consentAt }}
    />
  );
}

function showSaving() {
  Alert.alert(t("Wird gerade gespeichert", "Saving"), t("Deine Daten werden gerade gespeichert. Bitte warte einen Moment.", "Your details are being saved. Please wait a moment."));
}

function showQuestion(question: "discard" | "hanging", onLeave: () => void) {
  if (question === "hanging") {
    return Alert.alert(
      t("Speichern läuft noch", "Still saving"),
      t(
        "Deine Daten werden wahrscheinlich trotzdem noch gespeichert, auch wenn du jetzt gehst. Rückgängig machen lässt sich das hier nicht.",
        "Your details will probably still be saved, even if you leave now. This cannot be undone here.",
      ),
      [{ text: t("Hier bleiben", "Stay here"), style: "cancel" }, { text: t("Trotzdem gehen", "Leave anyway"), onPress: onLeave }],
    );
  }
  Alert.alert(t("Eingaben verwerfen?", "Discard your input?"), t("Deine Eingaben sind noch nicht gespeichert.", "Your input has not been saved yet."), [
    { text: t("Weiter bearbeiten", "Keep editing"), style: "cancel" },
    { text: t("Verwerfen", "Discard"), style: "destructive", onPress: onLeave },
  ]);
}
