#!/usr/bin/env node
/**
 * Repository validation gate (zero external dependencies).
 *
 * Checks:
 *   1. SKILL.md YAML frontmatter validity (name, description, unique keys, directory match)
 *   2. .claude-plugin/plugin.json <-> promoted buckets (engineering, productivity) sync
 *   3. Top-level README.md, bucket README.md, and docs/<bucket>/<skill>.md coverage
 *   4. Syntax check on all .mjs/.js (node --check) and .sh (bash -n) scripts
 *   5. Relative Markdown link integrity across the repo
 *   6. Portability & secret leak scan (no hardcoded user home paths or real private keys)
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PROMOTED_BUCKETS = new Set(["engineering", "productivity"]);
const ALL_BUCKETS = new Set(["engineering", "productivity", "in-progress", "deprecated"]);

const errors = [];
const warnings = [];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function parseSimpleFrontmatter(raw, where) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    errors.push(`${where}: missing or unclosed YAML frontmatter (--- ... ---)`);
    return null;
  }
  const yamlBlock = match[1];
  const body = match[2].trim();
  if (!body) {
    errors.push(`${where}: empty body after frontmatter`);
  }

  const data = {};
  const seenKeys = new Set();
  for (const [idx, rawLine] of yamlBlock.split(/\r?\n/).entries()) {
    const lineNo = idx + 2;
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    if (/^\s/.test(rawLine)) continue; // nested mapping/sequence value

    const m = rawLine.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) {
      errors.push(`${where}:${lineNo}: invalid top-level YAML line "${rawLine}"`);
      continue;
    }
    const [, key, rawVal] = m;
    if (seenKeys.has(key)) {
      errors.push(`${where}:${lineNo}: duplicate frontmatter key "${key}"`);
    }
    seenKeys.add(key);

    const val = rawVal.trim();
    if (!val) {
      data[key] = "";
      continue;
    }
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      data[key] = val.slice(1, -1);
    } else {
      // Unquoted scalar containing ": " breaks strict YAML parsers (like `skills` CLI)
      if (!val.startsWith("[") && val.includes(": ")) {
        errors.push(
          `${where}:${lineNo}: unquoted value for "${key}" contains ": " — wrap it in double quotes`
        );
      }
      data[key] = val;
    }
  }
  return data;
}

// 1. Discover & validate skills
const skillsRoot = path.join(ROOT, "skills");
const promotedSkills = [];
const nonPromotedSkills = [];

for (const bucket of fs.readdirSync(skillsRoot, { withFileTypes: true })) {
  if (!bucket.isDirectory()) continue;
  if (!ALL_BUCKETS.has(bucket.name)) {
    errors.push(`skills/${bucket.name}: unknown bucket directory (allowed: ${[...ALL_BUCKETS].join(", ")})`);
    continue;
  }
  const bucketDir = path.join(skillsRoot, bucket.name);
  const bucketReadme = path.join(bucketDir, "README.md");
  if (!fs.existsSync(bucketReadme)) {
    errors.push(`skills/${bucket.name}/README.md: missing bucket README`);
  }

  for (const item of fs.readdirSync(bucketDir, { withFileTypes: true })) {
    if (!item.isDirectory()) continue;
    const skillDir = path.join(bucketDir, item.name);
    const skillMd = path.join(skillDir, "SKILL.md");
    const relSkillPath = `./skills/${bucket.name}/${item.name}`;

    if (!fs.existsSync(skillMd)) {
      errors.push(`${relSkillPath}: missing SKILL.md`);
      continue;
    }

    const raw = fs.readFileSync(skillMd, "utf8");
    const fm = parseSimpleFrontmatter(raw, `${relSkillPath}/SKILL.md`);
    if (fm) {
      if (!fm.name) {
        errors.push(`${relSkillPath}/SKILL.md: missing \`name\``);
      } else {
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(fm.name)) {
          errors.push(`${relSkillPath}/SKILL.md: invalid name "${fm.name}"`);
        }
        if (fm.name !== item.name) {
          errors.push(`${relSkillPath}/SKILL.md: frontmatter name "${fm.name}" != directory "${item.name}"`);
        }
      }
      if (!fm.description) {
        errors.push(`${relSkillPath}/SKILL.md: missing \`description\``);
      } else if (fm.description.length > 100) {
        warnings.push(`${relSkillPath}/SKILL.md: description is ${fm.description.length} chars (prefer <= 60)`);
      }
    }

    const record = { bucket: bucket.name, name: item.name, relPath: relSkillPath };
    if (PROMOTED_BUCKETS.has(bucket.name)) {
      promotedSkills.push(record);
    } else {
      nonPromotedSkills.push(record);
    }
  }
}

// 2. Validate .claude-plugin/plugin.json & marketplace.json
const pluginPath = path.join(ROOT, ".claude-plugin", "plugin.json");
const marketplacePath = path.join(ROOT, ".claude-plugin", "marketplace.json");
const plugin = JSON.parse(fs.readFileSync(pluginPath, "utf8"));
JSON.parse(fs.readFileSync(marketplacePath, "utf8"));

const declaredSkills = new Set(plugin.skills || []);
for (const s of promotedSkills) {
  if (!declaredSkills.has(s.relPath)) {
    errors.push(`.claude-plugin/plugin.json: missing promoted skill "${s.relPath}"`);
  }
}
for (const s of nonPromotedSkills) {
  if (declaredSkills.has(s.relPath)) {
    errors.push(`.claude-plugin/plugin.json: non-promoted skill "${s.relPath}" must not be listed`);
  }
}
for (const declared of declaredSkills) {
  const full = path.join(ROOT, declared, "SKILL.md");
  if (!fs.existsSync(full)) {
    errors.push(`.claude-plugin/plugin.json: listed skill "${declared}" does not exist`);
  }
}

// 3. Validate top-level README, bucket README, and per-skill README.md for promoted skills
const rootReadme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
for (const s of promotedSkills) {
  const expectedSkillLink = `skills/${s.bucket}/${s.name}/SKILL.md`;
  const expectedReadmeLink = `skills/${s.bucket}/${s.name}/README.md`;
  if (!rootReadme.includes(expectedSkillLink)) {
    errors.push(`README.md: missing link to ${expectedSkillLink}`);
  }
  if (!rootReadme.includes(expectedReadmeLink)) {
    errors.push(`README.md: missing link to ${expectedReadmeLink}`);
  }
  const bucketReadmePath = path.join(ROOT, "skills", s.bucket, "README.md");
  if (fs.existsSync(bucketReadmePath)) {
    const bText = fs.readFileSync(bucketReadmePath, "utf8");
    if (!bText.includes(`./${s.name}/SKILL.md`)) {
      errors.push(`skills/${s.bucket}/README.md: missing link to ./${s.name}/SKILL.md`);
    }
    if (!bText.includes(`./${s.name}/README.md`)) {
      errors.push(`skills/${s.bucket}/README.md: missing link to ./${s.name}/README.md`);
    }
  }
  const skillReadmePath = path.join(ROOT, "skills", s.bucket, s.name, "README.md");
  if (!fs.existsSync(skillReadmePath)) {
    errors.push(`skills/${s.bucket}/${s.name}/README.md: missing human-facing skill README`);
  }
}

// 4. Syntax checks on scripts (.mjs, .js, .sh)
const allFiles = walk(ROOT);
let jsChecked = 0;
let shChecked = 0;
for (const f of allFiles) {
  const rel = path.relative(ROOT, f);
  if (f.endsWith(".mjs") || f.endsWith(".js")) {
    try {
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
      jsChecked += 1;
    } catch (err) {
      errors.push(`${rel}: JS syntax error: ${(err.stderr || err.message).toString().trim()}`);
    }
  } else if (f.endsWith(".sh")) {
    try {
      execFileSync("bash", ["-n", f], { stdio: "pipe" });
      shChecked += 1;
    } catch (err) {
      errors.push(`${rel}: bash syntax error: ${(err.stderr || err.message).toString().trim()}`);
    }
  }
}

// 5. Relative Markdown links check
let mdChecked = 0;
for (const f of allFiles) {
  if (!f.endsWith(".md")) continue;
  mdChecked += 1;
  const rel = path.relative(ROOT, f);
  const raw = fs.readFileSync(f, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const m of raw.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const href = m[1].trim().split("#")[0];
    if (!href || /^(https?:|mailto:)/i.test(href)) continue;
    const target = path.resolve(path.dirname(f), href);
    if (!fs.existsSync(target)) {
      errors.push(`${rel}: broken relative link -> ${href}`);
    }
  }
}

// 6. Portability & secret leak check
const FORBIDDEN_PATTERNS = [
  { name: "personal Linux home path", re: /\/home\/joker\b/ },
  { name: "personal macOS home path", re: /\/Users\/joker\b/ },
  { name: "private key material", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=]{24,}/ },
  { name: "personal API key prefix", re: /\bsk-ws-[A-Za-z0-9._-]{16,}/ },
  { name: "private project domain", re: /\b(?:test-api\.iphotoer\.com|iphotoer\.com|tdcode\.tech|taila94025\.ts\.net)\b/i },
];

for (const f of allFiles) {
  const rel = path.relative(ROOT, f);
  if (rel === "scripts/check-skills.mjs") continue;
  const text = fs.readFileSync(f, "utf8");
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(text)) {
      errors.push(`${rel}: portability/secret check failed (${rule.name})`);
    }
  }
}

if (warnings.length > 0) {
  console.warn("Warnings:");
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (errors.length > 0) {
  console.error(`\nFound ${errors.length} error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `OK: ${promotedSkills.length} promoted skill(s), ${nonPromotedSkills.length} non-promoted, ${mdChecked} markdown files, ${jsChecked} JS/MJS & ${shChecked} shell scripts validated.`
);
