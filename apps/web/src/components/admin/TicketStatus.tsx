interface TicketStatusProps {
    status: string;
    waitingOn?: string;
}

export function TicketStatus({ status, waitingOn }: TicketStatusProps) {
    const [label, dot, text] =
        status === "closed"
            ? ["Geschlossen", "bg-secondary", "text-secondary"]
            : waitingOn === "support"
              ? ["Warten auf uns", "bg-orange-400", "text-orange-300"]
              : ["Warten auf User", "bg-accent", "text-secondary"];

    return (
        <span className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-xs font-medium ${text}`}>
            <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
            {label}
        </span>
    );
}
