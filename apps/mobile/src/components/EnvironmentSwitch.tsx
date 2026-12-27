import { Segmented } from "./ui";
import { useSession } from "@/lib/session";
import { t } from "@/lib/i18n";

export function EnvironmentSwitch() {
  const { environment, setEnvironment, canSwitchEnvironment } = useSession();
  if (!canSwitchEnvironment) return null;
  return (
    <Segmented
      label={t("Umgebung", "Environment")}
      value={environment}
      onChange={setEnvironment}
      options={[
        { value: "PRODUCTION", label: "Production" },
        { value: "SANDBOX", label: "Sandbox" },
      ]}
    />
  );
}
