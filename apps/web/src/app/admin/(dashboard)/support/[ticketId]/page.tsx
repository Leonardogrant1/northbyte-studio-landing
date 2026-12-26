"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useAction } from "convex/react";
import { Loader2, ArrowLeft, Send, Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "@repo/backend/convex/_generated/api";
import { Id } from "@repo/backend/convex/_generated/dataModel";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { TicketStatus } from "@/components/admin/TicketStatus";

interface MessageProps {
    author: string;
    time: string;
    body: string;
    fromSupport?: boolean;
    /** Anhänge */
    children?: ReactNode;
}

function Message({ author, time, body, fromSupport = false, children }: MessageProps) {
    return (
        <div className={`flex max-w-[88%] flex-col gap-1.5 sm:max-w-[75%] ${fromSupport ? "ml-auto items-end" : "items-start"}`}>
            <p className="text-xs text-secondary">
                <span className="font-semibold text-primary">{author}</span> · {time}
            </p>
            {body && (
                <p
                    className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 leading-relaxed [overflow-wrap:anywhere] ${
                        fromSupport ? "bg-[#0a5bd0] text-white" : "bg-surface2 text-primary"
                    }`}
                >
                    {body}
                </p>
            )}
            {children && <div className="flex flex-wrap gap-2">{children}</div>}
        </div>
    );
}

export default function TicketDetailPage() {
    const params = useParams();
    const router = useRouter();
    const ticketId = params.ticketId as Id<"tickets">;

    const currentUser = useCurrentUser();
    const isAllowed = currentUser?.type === "admin" || currentUser?.type === "support";

    const ticket  = useQuery(api.tickets.queries.getById,              isAllowed ? { ticketId } : "skip");
    const messages = useQuery(api.ticket_messages.queries.getForTicket, isAllowed ? { ticketId } : "skip");
    const closeMutation  = useMutation(api.tickets.mutations.close);
    const reopenMutation = useMutation(api.tickets.mutations.reopen);
    const sendAction     = useAction(api.ticket_messages.actions.sendWithNotification);

    const [body, setBody] = useState("");
    const [sending, setSending] = useState(false);
    const [closing, setClosing] = useState(false);
    const bottomRef = useRef<HTMLDivElement>(null);

    // Nur bei neuen Nachrichten nach unten scrollen, nicht beim Öffnen
    const messageCount = messages?.length;
    const prevCount = useRef<number | undefined>(undefined);
    useEffect(() => {
        if (prevCount.current !== undefined && messageCount !== undefined && messageCount > prevCount.current) {
            bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
        }
        prevCount.current = messageCount;
    }, [messageCount]);

    const handleSend = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!body.trim()) return;
        setSending(true);
        try {
            await sendAction({ ticketId, body: body.trim() });
            setBody("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler beim Senden.");
        } finally {
            setSending(false);
        }
    };

    const handleClose = async () => {
        setClosing(true);
        try {
            await closeMutation({ ticketId });
            toast.success("Ticket geschlossen.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler.");
        } finally {
            setClosing(false);
        }
    };

    const handleReopen = async () => {
        setClosing(true);
        try {
            await reopenMutation({ ticketId });
            toast.success("Ticket wieder geöffnet.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Fehler.");
        } finally {
            setClosing(false);
        }
    };

    const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
    const VIDEO_EXTS = new Set(["mp4", "mov", "webm"]);

    const assetUrl = (key: string, inline = false) =>
        `/api/tickets/asset?key=${encodeURIComponent(key)}${inline ? "&inline=true" : ""}`;

    const renderAsset = (asset: string) => {
        const ext = (asset.split(".").pop() ?? "").toLowerCase();
        if (IMAGE_EXTS.has(ext)) {
            return (
                <a key={asset} href={assetUrl(asset, true)} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={assetUrl(asset, true)}
                        alt={asset.split("/").pop()}
                        className="max-h-48 max-w-full rounded-xl border border-border object-cover hover:opacity-90 transition-opacity"
                    />
                </a>
            );
        }
        if (VIDEO_EXTS.has(ext)) {
            return (
                <video
                    key={asset}
                    src={assetUrl(asset, true)}
                    controls
                    className="max-h-48 max-w-full rounded-xl border border-border"
                />
            );
        }
        const fileName = asset.split("/").pop() ?? asset;
        return (
            <a
                key={asset}
                href={assetUrl(asset)}
                download
                className="flex items-center gap-1.5 text-xs text-accent hover:underline bg-surface2/50 border border-border rounded-lg px-2.5 py-1.5 transition-colors hover:border-accent/50"
            >
                <Download size={11} />
                {fileName}
            </a>
        );
    };

    const formatTime = (ts: number) =>
        new Date(ts).toLocaleString("de-DE", {
            day: "2-digit", month: "2-digit", year: "numeric",
            hour: "2-digit", minute: "2-digit",
        });

    if (ticket === undefined || messages === undefined) {
        return (
            <div className="flex items-center gap-2 text-secondary text-sm">
                <Loader2 size={14} className="animate-spin" /> Wird geladen…
            </div>
        );
    }

    if (ticket === null) {
        return <p className="text-secondary text-sm">Ticket nicht gefunden.</p>;
    }

    return (
        <div className="max-w-3xl space-y-6">
            {/* Back */}
            <button
                onClick={() => router.push("/admin/support")}
                className="flex items-center gap-2 text-secondary hover:text-primary text-sm transition-colors"
            >
                <ArrowLeft size={16} /> Zurück zur Übersicht
            </button>

            <header className="space-y-3 border-b border-border pb-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <h1 className="text-2xl font-bold tracking-[-0.02em] [overflow-wrap:anywhere]">{ticket.title}</h1>
                    <button
                        onClick={ticket.status === "closed" ? handleReopen : handleClose}
                        disabled={closing}
                        className="shrink-0 self-start rounded-xl border border-border px-4 py-2 text-sm font-semibold text-primary transition-colors hover:border-accent/60 disabled:opacity-50"
                    >
                        {ticket.status === "closed" ? "Wieder öffnen" : "Ticket schließen"}
                    </button>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-secondary">
                    <TicketStatus status={ticket.status} waitingOn={ticket.waitingOn} />
                    <span>#{ticket.ticketNumber}</span>
                    <span>{ticket.appName}</span>
                    {ticket.email && (
                        <a href={`mailto:${ticket.email}`} className="break-all text-accent hover:underline">
                            {ticket.email}
                        </a>
                    )}
                    <span className="break-all">User-ID: {ticket.externalUserId}</span>
                </div>
            </header>

            {/* Verlauf: die Beschreibung ist die erste Nachricht des Nutzers */}
            <div className="space-y-5">
                <Message author="User" time={formatTime(ticket.createdAt)} body={ticket.description}>
                    {ticket.assets?.map(renderAsset)}
                </Message>
                {messages.map((msg) => (
                    <Message
                        key={msg._id}
                        fromSupport={!msg.externalAuthorId}
                        author={msg.authorName}
                        time={formatTime(msg.createdAt)}
                        body={msg.body}
                    >
                        {msg.assets?.map(renderAsset)}
                    </Message>
                ))}
                <div ref={bottomRef} className="scroll-mb-40" />
            </div>

            {/* Antworten geht nur bei offenen Tickets */}
            {ticket.status === "open" && (
                    <form
                        onSubmit={handleSend}
                        className="sticky bottom-0 flex items-end gap-2 border-t border-border bg-background py-4"
                    >
                        <textarea
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            placeholder="Antwort schreiben…"
                            aria-label="Antwort"
                            disabled={sending}
                            rows={2}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend(e as unknown as React.FormEvent);
                                }
                            }}
                            className="flex-1 bg-surface2 border border-border rounded-xl px-4 py-2 text-primary text-sm resize-none focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-all disabled:opacity-50"
                        />
                        <button
                            type="submit"
                            aria-label="Senden"
                            disabled={sending || !body.trim()}
                            className="p-2.5 bg-accent text-background rounded-xl hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                        >
                            {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                        </button>
                    </form>
            )}
        </div>
    );
}
