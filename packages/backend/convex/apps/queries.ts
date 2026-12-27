import { query } from "../_generated/server";
import { v } from "convex/values";
import { Doc } from "../_generated/dataModel";
import { isAdmin } from "../lib/auth";

// Nicht-Admins (und anonyme Aufrufer) bekommen die App-Dokumente ohne
// Analytics-Konfiguration und verschlüsselte API-Schlüssel.
function sanitize(app: Doc<"apps">): Doc<"apps"> {
    // undefined-Felder entfernt Convex beim Serialisieren.
    return {
        ...app,
        revenueCatApiKeyEncrypted: undefined,
        postHogApiKeyEncrypted: undefined,
        revenueCatProjectId: undefined,
        postHogProjectId: undefined,
    };
}

// Get all apps
export const getAll = query({
    args: {},
    handler: async (ctx) => {
        const apps = await ctx.db.query("apps").collect();
        return (await isAdmin(ctx)) ? apps : apps.map(sanitize);
    },
});

// Returns apps the current user can access.
// Admins see all apps; support users see only their assigned apps.
export const getAccessibleApps = query({
    args: {},
    handler: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) throw new Error("Unauthenticated");

        const caller = await ctx.db
            .query("users")
            .withIndex("by_clerk", (q) => q.eq("clerkId", identity.subject))
            .first();
        if (!caller) throw new Error("Unauthenticated");

        const withLogo = async (app: Doc<"apps">) => ({
            ...app,
            logoUrl: app.logoStorageId ? await ctx.storage.getUrl(app.logoStorageId) : null,
        });

        if (caller.type === "admin") {
            return await Promise.all((await ctx.db.query("apps").collect()).map(withLogo));
        }

        const assignments = await ctx.db
            .query("user_app_assignments")
            .withIndex("by_user", (q) => q.eq("userId", caller._id))
            .collect();

        const apps = await Promise.all(assignments.map((a) => ctx.db.get(a.appId)));
        return await Promise.all(
            apps.filter((a): a is NonNullable<typeof a> => a !== null).map((a) => withLogo(sanitize(a)))
        );
    },
});

// Get all apps with thumbnail URLs for public display
// Only shows apps with status "live" or "coming soon"
export const getAllForPublic = query({
    args: {},
    handler: async (ctx) => {
        const allApps = await ctx.db.query("apps").collect();
        
        // Filter out archived apps
        const publicApps = allApps.filter(
            (app) => app.status === "live" || app.status === "coming soon"
        );
        
        return Promise.all(
            publicApps.map(async (app) => ({
                _id: app._id,
                name: app.name,
                slug: app.slug,
                tagline: app.tagline,
                description: app.description,
                status: app.status,
                logoUrl: app.logoStorageId
                    ? await ctx.storage.getUrl(app.logoStorageId)
                    : null,
                thumbnailUrl: app.thumbnailStorageId
                    ? await ctx.storage.getUrl(app.thumbnailStorageId)
                    : null,
            }))
        );
    },
});

// Get a single app by ID
export const getById = query({
    args: { appId: v.id("apps") },
    handler: async (ctx, args) => {
        const app = await ctx.db.get(args.appId);
        if (!app) return null;
        return (await isAdmin(ctx)) ? app : sanitize(app);
    },
});

// Get apps by status
export const getByStatus = query({
    args: { status: v.string() },
    handler: async (ctx, args) => {
        const apps = await ctx.db
            .query("apps")
            .filter((q) => q.eq(q.field("status"), args.status))
            .collect();
        return apps.map(sanitize);
    },
});

// Get app by name (case-insensitive)
export const getByName = query({
    args: { name: v.string() },
    handler: async (ctx, args) => {
        const allApps = await ctx.db.query("apps").collect();
        const app = allApps.find(
            (app) => app.name.toLowerCase() === args.name.toLowerCase()
        );
        return app ? sanitize(app) : null;
    },
});

// Get app by slug
export const getBySlug = query({
    args: { slug: v.string() },
    handler: async (ctx, args) => {
        const allApps = await ctx.db.query("apps").collect();
        const app = allApps.find((app) => app.slug === args.slug);
        return app ? sanitize(app) : null;
    },
});

// Get app by slug with URLs for public display
export const getBySlugForPublic = query({
    args: { slug: v.string() },
    handler: async (ctx, args) => {
        const allApps = await ctx.db.query("apps").collect();
        const app = allApps.find(
            (app) => app.slug === args.slug
        );
        
        if (!app) {
            return null;
        }
        
        return {
            _id: app._id,
            name: app.name,
            slug: app.slug,
            tagline: app.tagline,
            description: app.description,
            status: app.status,
            logoUrl: app.logoStorageId
                ? await ctx.storage.getUrl(app.logoStorageId)
                : null,
            thumbnailUrl: app.thumbnailStorageId
                ? await ctx.storage.getUrl(app.thumbnailStorageId)
                : null,
        };
    },
});
