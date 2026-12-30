import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Zeiten sind UTC: am 1. um 05:00, also 6 oder 7 Uhr in Berlin
crons.cron("affiliate statements", "0 5 1 * *", internal.affiliate_statements.run.monthlyRun, {});
// Dasselbe noch einmal um 11:00, falls der erste Lauf abgebrochen ist oder Affiliates fehlgeschlagen sind
crons.cron("affiliate statements repeat", "0 11 1 * *", internal.affiliate_statements.run.monthlyRun, { isRepeat: true });

// Täglich um 03:30 UTC, also vor dem Monatslauf: PDFs nachholen, deren Erzeugung abgebrochen ist
crons.cron("affiliate statement pdfs", "30 3 * * *", internal.affiliate_statements.pdfData.resumeMissing, {});

export default crons;
