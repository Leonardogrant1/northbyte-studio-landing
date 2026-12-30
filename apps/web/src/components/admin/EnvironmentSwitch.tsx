import { useLanguage } from "@/hooks/useLanguage";
import type { AffiliateEnvironment } from "@/hooks/useAffiliateEnvironment";

const OPTIONS: { value: AffiliateEnvironment; label: string; active: string }[] = [
    { value: "PRODUCTION", label: "Production", active: "bg-accent text-background" },
    { value: "SANDBOX", label: "Sandbox", active: "bg-yellow-400 text-background" },
];

interface EnvironmentSwitchProps {
    value: AffiliateEnvironment;
    onChange: (value: AffiliateEnvironment) => void;
}

/** Umschalter zwischen echten Zahlungen und Testkäufen. */
export function EnvironmentSwitch({ value, onChange }: EnvironmentSwitchProps) {
    const { t } = useLanguage();
    return (
        <div role="group" aria-label={t("Umgebung", "Environment")} className="flex shrink-0 rounded-xl border border-border bg-surface p-1">
            {OPTIONS.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-pressed={value === option.value}
                    onClick={() => onChange(option.value)}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:py-1.5 ${value === option.value ? option.active : "text-secondary hover:text-primary"}`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}
