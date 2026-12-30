const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);
const backend = path.resolve(__dirname, "../../packages/backend/convex");

// Die App nutzt aus dem Backend nur die generierte Convex-API und die Prüfung der Abrechnungsdaten
// (affiliate_billing/validate.ts, ohne Server-Code). "convex" selbst kommt immer aus
// dieser App, auch wenn die Backend-Pakete (z.B. beim EAS-Build) nicht installiert sind.
config.watchFolders = [path.join(backend, "_generated"), path.join(backend, "affiliate_billing")];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];
config.resolver.disableHierarchicalLookup = false;

module.exports = config;
