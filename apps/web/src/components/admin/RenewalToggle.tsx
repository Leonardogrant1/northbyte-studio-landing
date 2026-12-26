interface RenewalToggleProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
}

/** Schalter: Provision nur auf die erste Zahlung oder auch auf Verlängerungen. */
export function RenewalToggle({ checked, onChange, disabled }: RenewalToggleProps) {
    return (
        <div className="flex items-start gap-3">
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-labelledby="renewal-toggle-label"
                onClick={() => onChange(!checked)}
                disabled={disabled}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-accent" : "bg-border"}`}
            >
                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
            </button>
            <div>
                <p id="renewal-toggle-label" className="text-sm font-medium text-primary">Provision auf Verlängerungen</p>
                <p className="mt-0.5 text-xs text-secondary">
                    {checked ? "Verdient an jeder Zahlung des Kunden." : "Verdient nur an der ersten Zahlung."} Änderungen gelten für künftige Zahlungen.
                </p>
            </div>
        </div>
    );
}
