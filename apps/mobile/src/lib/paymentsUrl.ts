/** Bildschirme, die ein Push zu Abrechnungen öffnen darf (packages/backend/convex/notifications/dispatch.ts). */
export const isPaymentsUrl = (url: string) => url === "/billing" || /^\/payout\/[a-z0-9]+$/i.test(url);
