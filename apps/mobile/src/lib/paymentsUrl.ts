/** Bildschirme, die ein Push zu Abrechnungen öffnen darf (packages/backend/convex/notifications/dispatch.ts). */
export const isPaymentsUrl = (url: string) => url === "/billing" || /^\/payout\/[a-z0-9]+$/i.test(url);

/** Bildschirme mit Abrechnungen für Admins. */
export const isAdminPaymentsUrl = (url: string) => url === "/payments" || /^\/payment\/[a-z0-9]+$/i.test(url);
