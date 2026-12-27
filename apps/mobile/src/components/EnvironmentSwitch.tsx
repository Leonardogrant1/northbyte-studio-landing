import { Segmented } from "./ui";
import { useSession } from "@/lib/session";

export function EnvironmentSwitch() {
  const { environment, setEnvironment, canSwitchEnvironment } = useSession();
  if (!canSwitchEnvironment) return null;
  return (
    <Segmented
      label="Umgebung"
      value={environment}
      onChange={setEnvironment}
      options={[
        { value: "PRODUCTION", label: "Production" },
        { value: "SANDBOX", label: "Sandbox" },
      ]}
    />
  );
}
