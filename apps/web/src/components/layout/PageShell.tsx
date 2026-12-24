import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { figtree } from "@/lib/fonts";
import { Header } from "./Header";
import { Footer } from "./Footer";

interface PageShellProps {
    title: string;
    intro?: ReactNode;
    /** App-Icon neben dem Titel */
    icon?: ReactNode;
    back?: { href: string; label: string };
    /** light: weißer Grund für Listen und Rechtstexte, dark: „unter Wasser“ für Formulare und Boards */
    tone?: "light" | "dark";
    children?: ReactNode;
}

/** Rahmen der öffentlichen Unterseiten: Himmel mit Horizont wie auf der Startseite, darunter der Inhalt. */
export function PageShell({ title, intro, icon, back, tone = "light", children }: PageShellProps) {
    return (
        <div className={cn(figtree.className, "flex min-h-screen flex-col")}>
            <Header />
            <div className="relative overflow-hidden border-b-[6px] border-[#0d8dfd] bg-[linear-gradient(180deg,#052a63_0%,#0b56a8_60%,#3f9fdc_100%)]">
                <svg aria-hidden viewBox="0 0 1200 90" preserveAspectRatio="xMaxYMax slice" className="absolute inset-x-0 bottom-0 h-16 w-full md:h-24">
                    <path d="M890 90 945 50 980 58 1030 22 1075 60 1112 52 1160 90Z" fill="#7cc8f0" />
                    <path d="M1030 22 1075 60 1112 52 1160 90H1055L1040 60Z" fill="#62b8e8" />
                    <path d="M735 90 770 66 800 72 832 48 880 90Z" fill="#6cbeec" />
                </svg>
                <div className="relative mx-auto max-w-[1240px] px-5 pb-20 pt-32 md:px-10 md:pb-24 md:pt-40">
                    {back && (
                        <Link href={back.href} className="mb-5 inline-block py-1.5 font-semibold text-white underline decoration-2 underline-offset-4 hover:no-underline">
                            {back.label}
                        </Link>
                    )}
                    <div className="flex items-center gap-5">
                        {icon}
                        <h1 className="text-balance text-4xl font-bold leading-[1.08] tracking-[-0.02em] text-white md:text-5xl">{title}</h1>
                    </div>
                    {intro && <p className="mt-5 max-w-[40rem] text-pretty text-lg leading-relaxed text-white">{intro}</p>}
                </div>
            </div>
            <main className={cn("flex-1", tone === "light" ? "bg-white text-[#021230]" : "bg-[linear-gradient(180deg,#04275c_0,#021230_480px)]")}>
                <div className="mx-auto max-w-[1240px] px-5 py-14 md:px-10 md:py-20">{children}</div>
            </main>
            <Footer />
        </div>
    );
}

export interface LinkRow {
    href: string;
    name: string;
    text: string;
    logoUrl?: string | null;
}

/** Auswahl-Liste (Support, Datenschutz, Nutzungsbedingungen) */
export function LinkRows({ rows }: { rows: LinkRow[] }) {
    return (
        <ul className="grid gap-x-10 md:grid-cols-2">
            {rows.map((r) => (
                <li key={r.href} className="border-b border-[#021230]/15">
                    <Link href={r.href} className="group flex items-center gap-5 py-5">
                        {/* eslint-disable-next-line @next/next/no-img-element -- kleine Logos aus dem Convex-Speicher */}
                        {r.logoUrl && <img src={r.logoUrl} alt="" width={56} height={56} className="h-14 w-14 flex-none rounded-[22%] object-cover ring-1 ring-black/10" />}
                        <span className="min-w-0 flex-1">
                            <span className="block text-xl font-bold group-hover:text-[#0a5bd0]">{r.name}</span>
                            <span className="mt-0.5 block leading-relaxed text-[#021230]/80">{r.text}</span>
                        </span>
                        <svg aria-hidden viewBox="0 0 16 16" className="h-5 w-5 flex-none text-[#0a5bd0]"><path d="M5 2.5 10.5 8 5 13.5" fill="none" stroke="currentColor" strokeWidth="2.2" /></svg>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
