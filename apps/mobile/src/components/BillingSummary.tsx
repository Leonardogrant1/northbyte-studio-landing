import { StyleSheet, View } from "react-native";
import type { BillingInput } from "../../../../packages/backend/convex/affiliate_billing/validate";
import { Button, Card, Txt } from "./ui";
import { countryName, maskedPayout, maskEmail, taxStatusLabel } from "@/lib/billingForm";
import { colors, fonts } from "@/lib/theme";
import { language, t } from "@/lib/i18n";

/** Kurzfassung vollständiger Abrechnungsdaten, Konto und E-Mail gekürzt. */
export function BillingSummary({ billing, onEdit }: { billing: BillingInput; onEdit: () => void }) {
  const rows = [
    ["Name", billing.name],
    [t("Ort", "City"), `${billing.city}, ${countryName(billing.country, language)}`],
    [t("Steuerstatus", "Tax status"), taxStatusLabel(billing.taxStatus, language)],
    [t("Auszahlung", "Payout"), maskedPayout(billing, language)],
    ...(billing.contactEmail ? [[t("E-Mail für Abrechnungen", "Email for statements"), maskEmail(billing.contactEmail)]] : []),
  ];
  return (
    <View style={{ gap: 16 }}>
      <Card>
        {rows.map(([label, value], index) => (
          <View key={label} accessible style={[styles.row, index < rows.length - 1 && styles.border]}>
            <Txt variant="small" color={colors.secondary}>{label}</Txt>
            <Txt style={{ fontFamily: fonts.semibold }}>{value}</Txt>
          </View>
        ))}
      </Card>
      <Button kind="secondary" title={t("Bearbeiten", "Edit")} onPress={onEdit} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  border: { borderBottomWidth: 1, borderBottomColor: colors.border },
});
