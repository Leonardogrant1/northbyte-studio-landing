const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);
const backend = path.resolve(__dirname, "../../packages/backend/convex/_generated");

// Die App nutzt nur die generierte Convex-API aus dem Backend. "convex" selbst kommt immer aus
// dieser App, auch wenn die Backend-Pakete (z.B. beim EAS-Build) nicht installiert sind.
config.watchFolders = [backend];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];
config.resolver.disableHierarchicalLookup = false;

module.exports = config;
