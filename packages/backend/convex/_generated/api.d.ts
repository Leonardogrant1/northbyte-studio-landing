/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as affiliate_billing_email from "../affiliate_billing/email.js";
import type * as affiliate_billing_mutations from "../affiliate_billing/mutations.js";
import type * as affiliate_billing_queries from "../affiliate_billing/queries.js";
import type * as affiliate_billing_validate from "../affiliate_billing/validate.js";
import type * as affiliate_lead_mutations from "../affiliate_lead/mutations.js";
import type * as affiliate_profiles_delete from "../affiliate_profiles/delete.js";
import type * as affiliate_profiles_mutations from "../affiliate_profiles/mutations.js";
import type * as affiliate_profiles_queries from "../affiliate_profiles/queries.js";
import type * as affiliate_profiles_stats from "../affiliate_profiles/stats.js";
import type * as affiliate_referral_mutations from "../affiliate_referral/mutations.js";
import type * as affiliate_statements_admin from "../affiliate_statements/admin.js";
import type * as affiliate_statements_calc from "../affiliate_statements/calc.js";
import type * as affiliate_statements_events from "../affiliate_statements/events.js";
import type * as affiliate_statements_fonts from "../affiliate_statements/fonts.js";
import type * as affiliate_statements_fx from "../affiliate_statements/fx.js";
import type * as affiliate_statements_issue from "../affiliate_statements/issue.js";
import type * as affiliate_statements_logo from "../affiliate_statements/logo.js";
import type * as affiliate_statements_mail from "../affiliate_statements/mail.js";
import type * as affiliate_statements_mailData from "../affiliate_statements/mailData.js";
import type * as affiliate_statements_mailLogo from "../affiliate_statements/mailLogo.js";
import type * as affiliate_statements_mailText from "../affiliate_statements/mailText.js";
import type * as affiliate_statements_mine from "../affiliate_statements/mine.js";
import type * as affiliate_statements_pdf from "../affiliate_statements/pdf.js";
import type * as affiliate_statements_pdfData from "../affiliate_statements/pdfData.js";
import type * as affiliate_statements_period from "../affiliate_statements/period.js";
import type * as affiliate_statements_render from "../affiliate_statements/render.js";
import type * as affiliate_statements_run from "../affiliate_statements/run.js";
import type * as affiliate_statements_tax from "../affiliate_statements/tax.js";
import type * as affiliate_statements_view from "../affiliate_statements/view.js";
import type * as ai_avatars_mutations from "../ai_avatars/mutations.js";
import type * as ai_avatars_queries from "../ai_avatars/queries.js";
import type * as apps_mutations from "../apps/mutations.js";
import type * as apps_queries from "../apps/queries.js";
import type * as bugs_actions from "../bugs/actions.js";
import type * as bugs_mutations from "../bugs/mutations.js";
import type * as bugs_queries from "../bugs/queries.js";
import type * as categories_mutations from "../categories/mutations.js";
import type * as categories_queries from "../categories/queries.js";
import type * as creator_application_actions from "../creator_application/actions.js";
import type * as creator_application_mutations from "../creator_application/mutations.js";
import type * as creator_application_queries from "../creator_application/queries.js";
import type * as crons from "../crons.js";
import type * as expenses_mutations from "../expenses/mutations.js";
import type * as expenses_queries from "../expenses/queries.js";
import type * as features_actions from "../features/actions.js";
import type * as features_mutations from "../features/mutations.js";
import type * as features_queries from "../features/queries.js";
import type * as generic_mutations from "../generic/mutations.js";
import type * as generic_queries from "../generic/queries.js";
import type * as http from "../http.js";
import type * as kling_tasks_mutations from "../kling_tasks/mutations.js";
import type * as kling_tasks_queries from "../kling_tasks/queries.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_mailLayout from "../lib/mailLayout.js";
import type * as media_mutations from "../media/mutations.js";
import type * as media_queries from "../media/queries.js";
import type * as notifications_dispatch from "../notifications/dispatch.js";
import type * as notifications_kinds from "../notifications/kinds.js";
import type * as notifications_mutations from "../notifications/mutations.js";
import type * as notifications_queries from "../notifications/queries.js";
import type * as posts_mutations from "../posts/mutations.js";
import type * as posts_queries from "../posts/queries.js";
import type * as social_accounts_mutations from "../social_accounts/mutations.js";
import type * as social_accounts_queries from "../social_accounts/queries.js";
import type * as storage_actions from "../storage/actions.js";
import type * as storage_mutations from "../storage/mutations.js";
import type * as storage_queries from "../storage/queries.js";
import type * as ticket_messages_actions from "../ticket_messages/actions.js";
import type * as ticket_messages_mutations from "../ticket_messages/mutations.js";
import type * as ticket_messages_queries from "../ticket_messages/queries.js";
import type * as tickets__helpers from "../tickets/_helpers.js";
import type * as tickets_mutations from "../tickets/mutations.js";
import type * as tickets_queries from "../tickets/queries.js";
import type * as user_app_assignments_mutations from "../user_app_assignments/mutations.js";
import type * as user_app_assignments_queries from "../user_app_assignments/queries.js";
import type * as user_attachments_mutations from "../user_attachments/mutations.js";
import type * as user_attachments_queries from "../user_attachments/queries.js";
import type * as user_invites_actions from "../user_invites/actions.js";
import type * as user_invites_mailText from "../user_invites/mailText.js";
import type * as user_invites_mutations from "../user_invites/mutations.js";
import type * as user_invites_queries from "../user_invites/queries.js";
import type * as users_mutations from "../users/mutations.js";
import type * as users_queries from "../users/queries.js";
import type * as vendors_mutations from "../vendors/mutations.js";
import type * as vendors_queries from "../vendors/queries.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "affiliate_billing/email": typeof affiliate_billing_email;
  "affiliate_billing/mutations": typeof affiliate_billing_mutations;
  "affiliate_billing/queries": typeof affiliate_billing_queries;
  "affiliate_billing/validate": typeof affiliate_billing_validate;
  "affiliate_lead/mutations": typeof affiliate_lead_mutations;
  "affiliate_profiles/delete": typeof affiliate_profiles_delete;
  "affiliate_profiles/mutations": typeof affiliate_profiles_mutations;
  "affiliate_profiles/queries": typeof affiliate_profiles_queries;
  "affiliate_profiles/stats": typeof affiliate_profiles_stats;
  "affiliate_referral/mutations": typeof affiliate_referral_mutations;
  "affiliate_statements/admin": typeof affiliate_statements_admin;
  "affiliate_statements/calc": typeof affiliate_statements_calc;
  "affiliate_statements/events": typeof affiliate_statements_events;
  "affiliate_statements/fonts": typeof affiliate_statements_fonts;
  "affiliate_statements/fx": typeof affiliate_statements_fx;
  "affiliate_statements/issue": typeof affiliate_statements_issue;
  "affiliate_statements/logo": typeof affiliate_statements_logo;
  "affiliate_statements/mail": typeof affiliate_statements_mail;
  "affiliate_statements/mailData": typeof affiliate_statements_mailData;
  "affiliate_statements/mailLogo": typeof affiliate_statements_mailLogo;
  "affiliate_statements/mailText": typeof affiliate_statements_mailText;
  "affiliate_statements/mine": typeof affiliate_statements_mine;
  "affiliate_statements/pdf": typeof affiliate_statements_pdf;
  "affiliate_statements/pdfData": typeof affiliate_statements_pdfData;
  "affiliate_statements/period": typeof affiliate_statements_period;
  "affiliate_statements/render": typeof affiliate_statements_render;
  "affiliate_statements/run": typeof affiliate_statements_run;
  "affiliate_statements/tax": typeof affiliate_statements_tax;
  "affiliate_statements/view": typeof affiliate_statements_view;
  "ai_avatars/mutations": typeof ai_avatars_mutations;
  "ai_avatars/queries": typeof ai_avatars_queries;
  "apps/mutations": typeof apps_mutations;
  "apps/queries": typeof apps_queries;
  "bugs/actions": typeof bugs_actions;
  "bugs/mutations": typeof bugs_mutations;
  "bugs/queries": typeof bugs_queries;
  "categories/mutations": typeof categories_mutations;
  "categories/queries": typeof categories_queries;
  "creator_application/actions": typeof creator_application_actions;
  "creator_application/mutations": typeof creator_application_mutations;
  "creator_application/queries": typeof creator_application_queries;
  crons: typeof crons;
  "expenses/mutations": typeof expenses_mutations;
  "expenses/queries": typeof expenses_queries;
  "features/actions": typeof features_actions;
  "features/mutations": typeof features_mutations;
  "features/queries": typeof features_queries;
  "generic/mutations": typeof generic_mutations;
  "generic/queries": typeof generic_queries;
  http: typeof http;
  "kling_tasks/mutations": typeof kling_tasks_mutations;
  "kling_tasks/queries": typeof kling_tasks_queries;
  "lib/auth": typeof lib_auth;
  "lib/mailLayout": typeof lib_mailLayout;
  "media/mutations": typeof media_mutations;
  "media/queries": typeof media_queries;
  "notifications/dispatch": typeof notifications_dispatch;
  "notifications/kinds": typeof notifications_kinds;
  "notifications/mutations": typeof notifications_mutations;
  "notifications/queries": typeof notifications_queries;
  "posts/mutations": typeof posts_mutations;
  "posts/queries": typeof posts_queries;
  "social_accounts/mutations": typeof social_accounts_mutations;
  "social_accounts/queries": typeof social_accounts_queries;
  "storage/actions": typeof storage_actions;
  "storage/mutations": typeof storage_mutations;
  "storage/queries": typeof storage_queries;
  "ticket_messages/actions": typeof ticket_messages_actions;
  "ticket_messages/mutations": typeof ticket_messages_mutations;
  "ticket_messages/queries": typeof ticket_messages_queries;
  "tickets/_helpers": typeof tickets__helpers;
  "tickets/mutations": typeof tickets_mutations;
  "tickets/queries": typeof tickets_queries;
  "user_app_assignments/mutations": typeof user_app_assignments_mutations;
  "user_app_assignments/queries": typeof user_app_assignments_queries;
  "user_attachments/mutations": typeof user_attachments_mutations;
  "user_attachments/queries": typeof user_attachments_queries;
  "user_invites/actions": typeof user_invites_actions;
  "user_invites/mailText": typeof user_invites_mailText;
  "user_invites/mutations": typeof user_invites_mutations;
  "user_invites/queries": typeof user_invites_queries;
  "users/mutations": typeof users_mutations;
  "users/queries": typeof users_queries;
  "vendors/mutations": typeof vendors_mutations;
  "vendors/queries": typeof vendors_queries;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
