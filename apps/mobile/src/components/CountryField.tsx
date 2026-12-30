import { useMemo, useState } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fieldLabel, styles as fields } from "./formFields";
import { Row, Txt } from "./ui";
import { billingTexts, countryName, countryOptions, searchCountries, type BillingValues } from "@/lib/billingForm";
import { colors } from "@/lib/theme";
import { language, t } from "@/lib/i18n";

/** Land, ausgewählt in einer Liste mit Suche. Passt zum Steuerstatus nur eines, steht es fest da. */
export function CountryField({ label, value, taxStatus, onChange, disabled, error }: {
  label: string;
  value: string;
  taxStatus: BillingValues["taxStatus"];
  onChange: (code: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(() => countryOptions(taxStatus, language), [taxStatus]);
  const name = value ? countryName(value, language) : billingTexts(language).chooseCountry;
  if (options.length === 1 && value === options[0].code) {
    return (
      <View accessible accessibilityLabel={`${label}, ${name}`} style={[fields.input, styles.field, { backgroundColor: colors.background }]}>
        <Txt color={colors.secondary} style={{ flex: 1 }}>{name}</Txt>
      </View>
    );
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fieldLabel(`${label}, ${name}`, false, error)}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [fields.input, styles.field, error && fields.invalid, pressed && { opacity: 0.75 }]}
      >
        <Txt style={{ flex: 1 }} color={value ? undefined : colors.muted}>{name}</Txt>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <CountryList
          options={options}
          value={value}
          onClose={() => setOpen(false)}
          onSelect={(code) => {
            onChange(code);
            setOpen(false);
          }}
        />
      </Modal>
    </>
  );
}

function CountryList({ options, value, onSelect, onClose }: {
  options: { code: string; name: string }[]; value: string; onSelect: (code: string) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const found = searchCountries(options, search);
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modal}>
      <View style={[styles.sheet, { marginTop: insets.top + 24 }]} accessibilityViewIsModal>
        <View style={styles.header}>
          <Txt variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{t("Land auswählen", "Select country")}</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Schließen", "Close")} onPress={onClose} style={styles.close}>
            <Ionicons name="close" size={24} color={colors.secondary} />
          </Pressable>
        </View>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t("Land suchen", "Search country")}
          placeholderTextColor={colors.muted}
          accessibilityLabel={t("Land suchen", "Search country")}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
          keyboardAppearance="dark"
          selectionColor={colors.accent}
          style={[fields.input, { marginHorizontal: 16, marginBottom: 12, backgroundColor: colors.background }]}
        />
        <FlatList
          data={found}
          keyExtractor={({ code }) => code}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          contentContainerStyle={{ paddingBottom: insets.bottom + 8 }}
          ListEmptyComponent={<Txt color={colors.muted} style={{ textAlign: "center", padding: 32 }}>{t("Kein Land gefunden.", "No country found.")}</Txt>}
          renderItem={({ item, index }) => (
            <Row
              title={item.name}
              last={index === found.length - 1}
              onPress={() => onSelect(item.code)}
              right={item.code === value ? <Ionicons name="checkmark" size={20} color={colors.accent} accessibilityLabel={t("ausgewählt", "selected")} /> : undefined}
            />
          )}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", gap: 12 },
  modal: { flex: 1, backgroundColor: "rgba(0, 8, 24, 0.6)" },
  sheet: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 8, paddingVertical: 10 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
