#!/usr/bin/env node
// Keeps .claude-plugin/plugin.json version aligned with package.json.
// Pass --check to fail without writing when out of sync.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pluginPath = path.join(root, ".claude-plugin", "plugin.json");

const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const source = fs.readFileSync(pluginPath, "utf8");
const plugin = JSON.parse(source);

if (plugin.version === version) {
  console.log(`plugin.json version is ${version} (in sync)`);
  process.exit(0);
}

if (process.argv.includes("--check")) {
  console.error(
    `plugin.json version (${plugin.version}) != package.json version (${version}). Run \`npm run sync-plugin-version\`.`
  );
  process.exit(1);
}

const updated = source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
if (JSON.parse(updated).version !== version) {
  console.error(`Failed to update version in ${pluginPath}`);
  process.exit(1);
}

fs.writeFileSync(pluginPath, updated);
console.log(`plugin.json version updated: ${plugin.version} -> ${version}`);
