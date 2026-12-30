import { useEffect, useRef, type ComponentRef, type RefObject } from "react";
import { AccessibilityInfo, Keyboard, Platform, View, type ScrollView, type TextInput, type TextInputProps } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CountryField } from "./CountryField";
import { Checkbox, Choice, FieldError, FormField, FormInput, FormSection } from "./formFields";
import { Notice } from "./Notice";
import { Button, Txt } from "./ui";
import { billingTexts, CONSENT_TEXT, taxStatusOptions, visibleFields, type BillingErrors, type BillingField, type BillingValues } from "@/lib/billingForm";
import { formatDay } from "@/lib/statements";
import { colors } from "@/lib/theme";
import { language } from "@/lib/i18n";

/** Zustimmung zum Gutschriftverfahren: selbst erteilen oder schon vorhanden. */
export type BillingConsent = { kind: "checkbox"; checked: boolean; onChange: (checked: boolean) => void } | { kind: "given"; at: number };

const TEXT = billingTexts(language);

type TextField = Exclude<BillingField, "taxStatus" | "country" | "noVatId" | "payoutMethod">;
const isTextField = (field: BillingField): field is TextField => !["taxStatus", "country", "noVatId", "payoutMethod"].includes(field);

// Kontodaten und Steuernummern: weder Vorschläge noch Autokorrektur
const CODE: TextInputProps = { autoCapitalize: "characters", autoCorrect: false, spellCheck: false, autoComplete: "off", textContentType: "none" };
const EMAIL: TextInputProps = { keyboardType: "email-address", autoCapitalize: "none", autoCorrect: false, autoComplete: "email", textContentType: "emailAddress" };

/** Reine Anzeige, gleiche Felder und Texte wie apps/web/src/components/affiliate/BillingForm.tsx. */
export function BillingForm({ scroll, values, onChange, errors, saving, onSubmit, consent, onCancel, conflict, offline }: {
  /** Umgebender Bildschirm, zum Springen auf das erste falsche Feld. */
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
  values: BillingValues;
  onChange: <K extends BillingField>(field: K, value: BillingValues[K]) => void;
  errors: BillingErrors;
  saving: boolean;
  onSubmit: () => void;
  consent: BillingConsent;
  onCancel?: () => void;
  /** Jemand anderes hat inzwischen gespeichert (useBillingForm). Speichern ist gesperrt, bis neu geladen wurde. */
  conflict: { message: string; onReload: () => void } | null;
  offline: boolean;
}) {
  const visible = visibleFields(values);
  const textFields = visible.filter(isTextField);
  const anchors = useRef<Partial<Record<BillingField | "consent", ComponentRef<typeof View> | null>>>({});
  const inputs = useRef<Partial<Record<TextField, ComponentRef<typeof TextInput> | null>>>({});
  const anchor = (field: BillingField | "consent") => (view: ComponentRef<typeof View> | null) => {
    anchors.current[field] = view;
  };

  // `focus` ist nur direkt nach dem Absenden oder Neuladen gesetzt, beim Tippen springt also nichts
  useEffect(() => {
    const { focus, message } = errors;
    if (message && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message); // Android: accessibilityLiveRegion
    if (!focus) return;
    const content = scroll.current?.getInnerViewRef();
    if (content) anchors.current[focus]?.measureLayout(content, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 16), animated: true }));
    if (focus !== "consent" && isTextField(focus)) inputs.current[focus]?.focus();
  }, [errors, scroll]);

  const text = (field: TextField, label: string, { optional = false, hint, ...input }: TextInputProps & { optional?: boolean; hint?: string } = {}) => {
    if (!visible.includes(field)) return null;
    const next = textFields[textFields.indexOf(field) + 1];
    return (
      <FormField ref={anchor(field)} label={label} optional={optional} hint={hint} error={errors.fields[field]}>
        <FormInput
          ref={(node) => {
            inputs.current[field] = node;
          }}
          label={label}
          optional={optional}
          error={errors.fields[field]}
          accessibilityHint={hint}
          value={values[field]}
          onChangeText={(value) => onChange(field, value)}
          editable={!saving}
          returnKeyType={next ? "next" : "done"}
          submitBehavior={next ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() => next && inputs.current[next]?.focus()}
          {...input}
        />
      </FormField>
    );
  };

  const domestic = values.taxStatus === "regular" || values.taxStatus === "small_business";
  // Im Inland mit deutschem Begriff, weil es genau diese Nummern sein müssen
  const taxNumber = text("taxNumber", TEXT.taxNumber(domestic), {
    ...CODE, optional: !domestic, ...(domestic ? { keyboardType: "numbers-and-punctuation" } : {}),
  });

  return (
    <View style={{ gap: 32 }}>
      <View ref={anchor("taxStatus")}>
        <FormSection title={TEXT.taxStatus}>
          <View accessibilityRole="radiogroup" accessibilityLabel={TEXT.taxStatus} style={{ gap: 10 }}>
            {taxStatusOptions(language).map((option) => (
              <Choice
                key={option.value}
                label={option.label}
                description={option.description}
                checked={values.taxStatus === option.value}
                onSelect={() => onChange("taxStatus", option.value)}
                disabled={saving}
                invalid={!!errors.fields.taxStatus}
              />
            ))}
          </View>
          <FieldError>{errors.fields.taxStatus}</FieldError>
          <Txt variant="small" color={colors.muted}>
            {TEXT.unsure}
          </Txt>
        </FormSection>
      </View>

      <FormSection title={TEXT.address}>
        {text("name", values.taxStatus === "private" ? TEXT.privateName : TEXT.name, {
          autoComplete: "name", textContentType: "name", autoCapitalize: "words", autoCorrect: false,
        })}
        {text("street", TEXT.street, { autoComplete: "address-line1", textContentType: "streetAddressLine1", autoCorrect: false })}
        {text("zip", TEXT.zip, {
          autoComplete: "postal-code", textContentType: "postalCode", autoCapitalize: "characters", autoCorrect: false, keyboardType: domestic ? "number-pad" : "default",
        })}
        {text("city", TEXT.city, { autoComplete: "postal-address-locality", textContentType: "addressCity", autoCapitalize: "words", autoCorrect: false })}
        <FormField
          ref={anchor("country")}
          label={TEXT.country}
          hint={domestic ? TEXT.onlyGermany : undefined}
          error={errors.fields.country}
        >
          <CountryField
            label={TEXT.country}
            value={values.country}
            taxStatus={values.taxStatus}
            onChange={(code) => onChange("country", code)}
            disabled={saving}
            error={errors.fields.country}
          />
        </FormField>
      </FormSection>

      {visible.includes("taxNumber") && (
        <FormSection title={TEXT.taxNumbers}>
          {domestic && <Txt variant="small" color={colors.secondary}>{TEXT.oneNumber}</Txt>}
          {domestic && taxNumber}
          {text("vatId", TEXT.vatId(domestic), { ...CODE, optional: !domestic && !visible.includes("noVatId") })}
          {visible.includes("noVatId") && (
            <View ref={anchor("noVatId")} style={{ gap: 4 }}>
              <Checkbox checked={values.noVatId} onChange={(checked) => onChange("noVatId", checked)} disabled={saving}>
                {TEXT.noVatId}
              </Checkbox>
              {values.noVatId && (
                <Txt variant="small" color={colors.muted} accessibilityLiveRegion="polite">
                  {TEXT.noVatIdHint}
                </Txt>
              )}
            </View>
          )}
          {!domestic && taxNumber}
        </FormSection>
      )}

      <FormSection title={TEXT.payout}>
        <View ref={anchor("payoutMethod")} accessibilityRole="radiogroup" accessibilityLabel={TEXT.payout} style={{ gap: 10 }}>
          <Choice label={TEXT.bankTransfer} checked={values.payoutMethod === "iban"} onSelect={() => onChange("payoutMethod", "iban")} disabled={saving} />
          <Choice label="PayPal" checked={values.payoutMethod === "paypal"} onSelect={() => onChange("payoutMethod", "paypal")} disabled={saving} />
        </View>
        {text("accountHolder", TEXT.accountHolder, { autoComplete: "name", textContentType: "name", autoCapitalize: "words", autoCorrect: false })}
        {text("iban", "IBAN", CODE)}
        {text("bic", "BIC", { ...CODE, optional: true })}
        {text("paypalEmail", TEXT.paypalEmail, EMAIL)}
      </FormSection>

      <FormSection title={TEXT.contact}>
        {text("contactEmail", TEXT.contactEmail, {
          ...EMAIL, optional: true, hint: TEXT.contactHint,
        })}
      </FormSection>

      {consent.kind === "checkbox" ? (
        <View ref={anchor("consent")}>
          <Checkbox checked={consent.checked} onChange={consent.onChange} disabled={saving} error={errors.fields.consent}>{CONSENT_TEXT[language]}</Checkbox>
        </View>
      ) : (
        <View accessible style={{ flexDirection: "row", gap: 8 }}>
          <Ionicons name="checkmark" size={18} color={colors.green} />
          <Txt variant="small" color={colors.secondary} style={{ flex: 1 }}>
            {TEXT.consentGiven} {formatDay(consent.at, language)}
          </Txt>
        </View>
      )}

      <View style={{ gap: 12 }}>
        <View accessibilityLiveRegion="polite">
          {(conflict || errors.message) && (
            <Notice tone="error">
              <Txt>{conflict ? `${conflict.message} ${TEXT.inputLost}` : errors.message}</Txt>
              {conflict && <Button kind="secondary" title={TEXT.reload} onPress={conflict.onReload} />}
            </Notice>
          )}
        </View>
        {offline && (
          <Txt variant="small" color={colors.yellow} accessibilityLiveRegion="polite">
            {saving
              ? TEXT.savingOffline
              : TEXT.offline}
          </Txt>
        )}
        <Button
          title={TEXT.save}
          accessibilityLabel={saving ? TEXT.saving : TEXT.save}
          loading={saving}
          disabled={offline || !!conflict}
          onPress={() => {
            Keyboard.dismiss();
            onSubmit();
          }}
        />
        {onCancel && <Button kind="secondary" title={TEXT.cancel} disabled={saving} onPress={onCancel} />}
      </View>
    </View>
  );
}
