"use client";

import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { useAction } from "@/hooks/useAction";
import { ActionError, DANGER, PRIMARY, QUIET } from "./ui";

interface DialogProps {
    title: string;
    onClose: () => void;
    /** Solange etwas gespeichert wird, bleibt das Fenster offen. */
    busy?: boolean;
    wide?: boolean;
    children: ReactNode;
}

/** Fenster über der Seite. Das Element des Browsers hält den Fokus im Fenster und gibt ihn danach zurück. */
export function Dialog({ title, onClose, busy = false, wide = false, children }: DialogProps) {
    const ref = useRef<HTMLDialogElement>(null);
    const id = useId();

    useLayoutEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    return (
        <dialog
            ref={ref}
            aria-labelledby={id}
            onCancel={(e) => {
                // Beim zweiten Escape in Folge schließt Chrome trotzdem, dann übernimmt onClose
                if (!e.cancelable) return;
                e.preventDefault();
                if (!busy) onClose();
            }}
            onClose={() => {
                if (!ref.current || ref.current.open) return;
                // Wieder öffnen, falls der Aufrufer nicht schließt; sonst nimmt React das Fenster gleich weg
                ref.current.showModal();
                if (!busy) onClose();
            }}
            className={`!m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-4 text-primary shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm sm:p-6 ${wide ? "max-w-2xl" : "max-w-lg"}`}
        >
            <div className="mb-4 flex items-start justify-between gap-4">
                <h2 id={id} className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">{title}</h2>
                <button
                    type="button" onClick={onClose} disabled={busy} aria-label="Schließen"
                    className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-secondary transition-colors hover:text-primary disabled:opacity-50"
                >
                    <X size={18} aria-hidden />
                </button>
            </div>
            {children}
        </dialog>
    );
}

interface ConfirmDialogProps {
    title: string;
    confirmLabel: string;
    busyLabel: string;
    danger?: boolean;
    /** Bestätigen ist gerade nicht möglich; der Grund steht im Inhalt. */
    disabled?: boolean;
    offline: boolean;
    /** Ändert sich der Wert, gilt eine frühere Fehlermeldung nicht mehr. */
    errorKey?: number;
    /** Wirft bei Fehlern, dann bleibt das Fenster mit der Meldung offen. */
    onConfirm: () => Promise<unknown>;
    onClose: () => void;
    children: ReactNode;
}

/** Rückfrage vor einer Aktion. */
export function ConfirmDialog({ title, confirmLabel, busyLabel, danger = false, disabled = false, offline, errorKey, onConfirm, onClose, children }: ConfirmDialogProps) {
    const { busy, error, run } = useAction();
    const [sentKey, setSentKey] = useState(errorKey);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (disabled || offline) return;
        setSentKey(errorKey);
        if (await run(onConfirm)) onClose();
    };
    return (
        <Dialog title={title} onClose={onClose} busy={busy}>
            <form
                onSubmit={submit}
                onKeyDown={(e) => {
                    // Enter in einem Feld bestätigt nicht, das geht nur über den Knopf
                    if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
                }}
                noValidate
                className="space-y-4"
            >
                <fieldset disabled={busy} className="min-w-0 space-y-4">{children}</fieldset>
                <ActionError>{sentKey === errorKey ? error : null}</ActionError>
                {offline && (
                    <p role="status" className="text-sm text-amber-300">
                        {busy ? "Keine Verbindung. Wir senden es, sobald du wieder online bist. Lass die Seite so lange offen." : "Keine Verbindung. Das geht wieder, sobald du online bist."}
                    </p>
                )}
                <div className="flex flex-wrap gap-3">
                    <button type="submit" disabled={busy || disabled || offline} className={danger ? DANGER : PRIMARY}>
                        {busy ? busyLabel : confirmLabel}
                    </button>
                    <button type="button" onClick={onClose} disabled={busy} className={QUIET}>Zurück</button>
                </div>
            </form>
        </Dialog>
    );
}
