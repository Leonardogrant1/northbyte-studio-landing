import type { ReactNode } from "react";
import { headers } from "next/headers";
import { languageFromHeader } from "@/lib/i18n";
import { AuthLanguage } from "./AuthLanguage";

/** Layout für Login und Registrierung. Liest die Sprache schon auf dem Server, sonst blitzt Deutsch auf. */
export default async function AuthLayout({ children }: { children: ReactNode }) {
    const onServer = languageFromHeader((await headers()).get("accept-language"));
    return <AuthLanguage onServer={onServer}>{children}</AuthLanguage>;
}
