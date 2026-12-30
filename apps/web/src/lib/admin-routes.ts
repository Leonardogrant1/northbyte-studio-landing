// Routes that only admins can access (matched as prefix)
const ADMIN_ONLY_PREFIXES = ["/admin/bugs", "/admin/features", "/admin/apps", "/admin/users", "/admin/social-accounts", "/admin/ai-avatars", "/admin/payments", "/admin/affiliates"];
// /admin root is an exact match to avoid false positives on /admin/media, /admin/ai-lab, etc.
const ADMIN_ONLY_EXACT = ["/admin"];

function isAdminOnlyRoute(pathname: string): boolean {
    if (ADMIN_ONLY_EXACT.includes(pathname)) return true;
    return ADMIN_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + "/"));
}

// Affiliates can only access their own pages. The slash matters: /admin/affiliates is for admins
export function isAffiliateRoute(pathname: string): boolean {
    return pathname === "/admin/affiliate" || pathname.startsWith("/admin/affiliate/");
}

// Support users can only access the support section (admins can too)
function isSupportAllowedRoute(pathname: string): boolean {
    return pathname === "/admin/support" || pathname.startsWith("/admin/support/");
}

// Creators never see support or the affiliate pages; AI-Lab only when the admin enabled it for them
function isCreatorBlockedRoute(pathname: string, aiLabVisible: boolean | undefined): boolean {
    if (isAdminOnlyRoute(pathname)) return true;
    if (isSupportAllowedRoute(pathname) || isAffiliateRoute(pathname)) return true;
    if ((pathname === "/admin/ai-lab" || pathname.startsWith("/admin/ai-lab/")) && aiLabVisible !== true) return true;
    return false;
}

/** Startseite, auf die der User umgeleitet wird, wenn er die Seite nicht sehen darf; sonst null. */
export function redirectFor(pathname: string, user: { type?: string; aiLabVisible?: boolean }): string | null {
    if (user.type === "creator" && isCreatorBlockedRoute(pathname, user.aiLabVisible)) return "/admin/creator-dashboard";
    if (user.type === "affiliate" && !isAffiliateRoute(pathname)) return "/admin/affiliate";
    if (user.type === "support" && !isSupportAllowedRoute(pathname)) return "/admin/support";
    return null;
}

/**
 * Ziel nach dem Anmelden, nur für interne Seiten unter /admin/. Geprüft wird jede Stufe der Kodierung, damit sich nichts
 * hinter %2F oder %255C versteckt. Alles andere ergibt null, dann geht es wie bisher nach /admin.
 */
export function safeTarget(target: string | null): string | null {
    if (target && target.length > 1000) return null;
    let text = target ?? "";
    for (let level = 0; level < 5; level++) {
        const path = text.split(/[?#]/)[0];
        if (
            text !== text.trim() ||
            !/^\/admin\/./.test(path) || /[\\\p{Cc}]|\/\/|javascript:/iu.test(text) ||
            path.split("/").some((part) => part === "." || part === "..") || /^\/admin\/(login|signup)\s*(\/|$)/i.test(path)
        ) return null;
        let decoded: string;
        try {
            decoded = decodeURIComponent(text);
        } catch {
            return null;
        }
        if (decoded === text) return target;
        text = decoded;
    }
    return null;
}

function withTarget(page: string, target: string | null): string {
    const next = safeTarget(target);
    return next ? `${page}?next=${encodeURIComponent(next)}` : page;
}

/** Adressen von Anmeldung und Registrierung; sie merken sich die gewünschte Seite, wenn sie als Ziel erlaubt ist. */
export const loginPath = (target: string | null) => withTarget("/admin/login", target);
export const signupPath = (target: string | null) => withTarget("/admin/signup", target);
