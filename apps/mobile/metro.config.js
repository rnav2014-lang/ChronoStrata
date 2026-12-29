const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The shared client and the postal directory live outside the Expo app.
config.watchFolders = [
  ...config.watchFolders,
  path.resolve(__dirname, "../../packages/api-client"),
  path.resolve(__dirname, "../web/src/shared"),
];
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, "node_modules"),
  ...config.resolver.nodeModulesPaths,
];
module.exports = config;
