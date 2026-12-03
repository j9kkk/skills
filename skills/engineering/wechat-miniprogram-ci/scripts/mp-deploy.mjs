#!/usr/bin/env node
/**
 * Universal headless WeChat Mini Program CI engine (zero third-party deps in this script).
 *
 * Commands:
 *   init     Auto-detect framework/AppID/config files and generate .mp-deploy.json
 *   doctor   Verify Node, miniprogram-ci, private key, direct public IP, backend health, security
 *   trial    Upload fixed trial build via skill-ci-体验版 (robot 1, auto version + build date, zero git pollution)
 *   release  Upload production review build via skill-ci-正式版 (robot 2, strict version/clean/domain guardrails)
 *   preview  Generate fallback 25-min dev QR code (JPEG or terminal ASCII)
 *
 * Usage:
 *   node mp-deploy.mjs <init|doctor|trial|release|preview> [options]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENSURE_CI_SH = path.join(__dirname, "ensure-ci.sh");
const BADGE_TEMPLATE_DIR = path.resolve(__dirname, "../templates/mp-build-badge");
const EXTERNAL_CONFIG_DIR = path.join(os.homedir(), ".config/wechat/deploy");

const DEFAULT_ROBOT_NAMES = {
  trial: "skill-ci-体验版",
  preview: "skill-ci-体验版",
  release: "skill-ci-正式版",
};

const DEFAULT_EXCLUDES = [
  ".git",
  ".github",
  ".vscode",
  ".idea",
  ".evidence",
  ".mp-deploy.json",
  "scripts",
  "test",
  "tests",
  "docs",
  "README.md",
  "CHANGELOG.md",
];

const BANNED_PROD_PATTERNS = [
  /^http:\/\//i,
  /\blocalhost\b/i,
  /\b127\.0\.0\.1\b/,
  /\b192\.168\.\d+\.\d+\b/,
  /\b10\.\d+\.\d+\.\d+\b/,
  /\b172\.(1[6-9]|2\d|3[01])\.\d+\.\d+\b/,
  /trycloudflare\.com/i,
  /\.ts\.net\b/i,
  /ngrok/i,
  /\b(?:test-api|dev-api|staging-api)\b/i,
];

function parseArgs(argv) {
  const opts = {
    command: "",
    projectDir: process.cwd(),
    configPath: "",
    appid: "",
    trialApi: "",
    prodApi: "",
    healthUrl: "",
    version: "",
    desc: "",
    api: "",
    out: "",
    qrcodeFormat: "image",
    robot: null,
    json: false,
    write: false,
    force: false,
    fix: false,
    skipTests: false,
    strictHealth: false,
    allowDirty: false,
    dryRun: false,
  };

  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--init") opts.command = "init";
    else if (a === "--doctor") opts.command = "doctor";
    else if (a === "--trial") opts.command = "trial";
    else if (a === "--release") opts.command = "release";
    else if (a === "--preview") opts.command = "preview";
    else if (a === "--project" && argv[i + 1]) opts.projectDir = path.resolve(argv[++i]);
    else if (a === "--config" && argv[i + 1]) opts.configPath = path.resolve(argv[++i]);
    else if (a === "--appid" && argv[i + 1]) opts.appid = argv[++i];
    else if (a === "--trial-api" && argv[i + 1]) opts.trialApi = argv[++i];
    else if (a === "--prod-api" && argv[i + 1]) opts.prodApi = argv[++i];
    else if (a === "--health-url" && argv[i + 1]) opts.healthUrl = argv[++i];
    else if (a === "--version" && argv[i + 1]) opts.version = argv[++i];
    else if (a === "--desc" && argv[i + 1]) opts.desc = argv[++i];
    else if (a === "--api" && argv[i + 1]) opts.api = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (a === "--qrcode-format" && argv[i + 1]) opts.qrcodeFormat = argv[++i];
    else if (a === "--robot" && argv[i + 1]) opts.robot = Number(argv[++i]);
    else if (a === "--json") opts.json = true;
    else if (a === "--write") opts.write = true;
    else if (a === "--force") opts.force = true;
    else if (a === "--fix") opts.fix = true;
    else if (a === "--skip-tests") opts.skipTests = true;
    else if (a === "--strict-health") opts.strictHealth = true;
    else if (a === "--allow-dirty") opts.allowDirty = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "-h" || a === "--help") {
      printHelp();
      process.exit(0);
    } else if (!a.startsWith("-")) {
      positionals.push(a);
    } else {
      throw new Error(`未知参数：${a}（使用 --help 查看用法）`);
    }
  }

  if (!opts.command && positionals.length > 0) {
    opts.command = positionals[0];
  }
  if (!opts.command) {
    printHelp();
    process.exit(1);
  }
  return opts;
}

function printHelp() {
  console.log(
    [
      "WeChat Mini Program Headless CI Engine (mp-deploy.mjs)",
      "",
      "Commands:",
      "  init      探测项目框架/AppID/配置文件，在外部目录 ~/.config/wechat/deploy/<appid>.json 生成零侵入配置",
      "  doctor    自检 Node / miniprogram-ci / 外部配置 / 密钥 / 直连公网 IP / 后端探活 / 安全红线",
      "  trial     使用 skill-ci-体验版（robot 1）上传体验版（临时目录自动植入角标、热更新与测试域名，业务仓库零侵入）",
      "  release   使用 skill-ci-正式版（robot 2）上传正式提审版（零临时注入，强制 --version、工作区干净与生产域名护栏）",
      "  preview   生成 25 分钟临时开发版预览二维码（支持 image / terminal）",
      "",
      "Common options:",
      "  --project <dir>           小程序仓库目录（默认当前目录）",
      "  --config <file>           配置文件路径（默认 ~/.config/wechat/deploy/<appid>.json，兼容旧版 <project>/.mp-deploy.json）",
      "  --json                    以 JSON 输出诊断/发布结果",
      "",
      "Init options:",
      "  --write                   写入外部配置 ~/.config/wechat/deploy/<appid>.json（默认仅打印探测结果，绝不写入业务仓库）",
      "  --force                   覆盖已存在的配置文件",
      "  --appid <wx...>           指定 AppID",
      "  --trial-api <url>         指定体验版测试后端地址",
      "  --prod-api <url>          指定正式版生产后端地址",
      "  --health-url <url>        指定测试后端健康检查地址",
      "",
      "Deploy options:",
      "  --version <x.y.z>         版本号（release 必填；trial 默认 0.1.MMDDHHmm）",
      "  --desc <text>             版本备注",
      "  --api <url>               覆盖本次 trial/preview 注入的接口地址",
      "  --robot <1..30>           覆盖底层微信 CI 机器人编号（skill-ci-体验版默认 1，skill-ci-正式版默认 2）",
      "  --skip-tests              跳过 preDeployCommand",
      "  --strict-health           测试后端探活失败时阻断上传",
      "  --allow-dirty             release 允许工作区有未提交修改",
      "  --dry-run                 仅跑完构建/临时目录注入与护栏检查，不调用微信上传接口",
      "  --qrcode-format <fmt>     preview 二维码格式：image（默认）或 terminal",
      "  --out <file>              preview 二维码图片输出路径",
    ].join("\n")
  );
}

function expandHome(p) {
  if (!p) return "";
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function resolveMiniprogramCi(projectDir) {
  const candidates = [
    process.env.MP_CI_PATH,
    path.join(process.env.MP_CI_HOME || path.join(os.homedir(), ".local/lib/mp-ci"), "node_modules/miniprogram-ci"),
    path.join(projectDir, "node_modules/miniprogram-ci"),
  ].filter(Boolean);

  for (const c of candidates) {
    const pkgFile = path.join(c, "package.json");
    if (fs.existsSync(pkgFile)) {
      const pkg = readJsonSafe(pkgFile);
      return { path: c, version: pkg?.version || "unknown" };
    }
  }
  try {
    const pkgFile = require.resolve("miniprogram-ci/package.json");
    const pkg = readJsonSafe(pkgFile);
    return { path: path.dirname(pkgFile), version: pkg?.version || "unknown" };
  } catch {
    return null;
  }
}

function loadMiniprogramCi(projectDir) {
  const found = resolveMiniprogramCi(projectDir);
  if (!found) {
    throw new Error(
      `未找到 miniprogram-ci。请先执行：\n  bash "${ENSURE_CI_SH}"`
    );
  }
  return { ci: require(found.path), ...found };
}

function detectProject(projectDir) {
  const projCfgPath = path.join(projectDir, "project.config.json");
  const projCfg = readJsonSafe(projCfgPath) || readJsonSafe(path.join(projectDir, "project.config.example.json"));
  const pkg = readJsonSafe(path.join(projectDir, "package.json"));
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };

  let framework = "native";
  let buildCommand = "";
  let projectPath = projCfg?.miniprogramRoot || ".";
  let packNpm = false;

  if (deps["@dcloudio/uni-mp-weixin"] || fs.existsSync(path.join(projectDir, "src/manifest.json"))) {
    framework = "uni-app";
    buildCommand = pkg?.scripts?.["build:mp-weixin"]
      ? "npm run build:mp-weixin"
      : "npm run build";
    projectPath = "dist/build/mp-weixin";
  } else if (deps["@tarojs/taro"]) {
    framework = "taro";
    buildCommand = pkg?.scripts?.["build:weapp"] ? "npm run build:weapp" : "npm run build";
    projectPath = "dist";
  } else if (pkg?.dependencies && Object.keys(pkg.dependencies).length > 0) {
    framework = "native-npm";
    packNpm = true;
  }

  // Detect AppID
  let appid = projCfg?.appid || "";
  if (!appid && fs.existsSync(path.join(projectDir, "src/manifest.json"))) {
    const manifestRaw = fs.readFileSync(path.join(projectDir, "src/manifest.json"), "utf8");
    const m = manifestRaw.match(/"mp-weixin"[\s\S]*?"appid"\s*:\s*"(wx[0-9a-f]{16})"/);
    if (m) appid = m[1];
  }

  // Detect candidate API config files
  const configCandidates = [
    "utils/config.js",
    "config/environments.js",
    "config/index.js",
    "miniprogram/utils/config.js",
    "miniprogram/config/index.js",
    "src/config/index.ts",
    "src/config/index.js",
    "src/utils/config.ts",
    "src/utils/config.js",
  ].filter((rel) => fs.existsSync(path.join(projectDir, rel)));

  // Detect test command
  let preDeployCommand = "";
  if (pkg?.scripts?.test) {
    preDeployCommand = "npm test";
  } else if (fs.existsSync(path.join(projectDir, "test"))) {
    const hasTests = fs
      .readdirSync(path.join(projectDir, "test"))
      .some((f) => f.endsWith(".test.js") || f.endsWith(".test.mjs"));
    if (hasTests) preDeployCommand = "node --test test/";
  }

  // Detect app entry & UpdateManager
  const appEntryCandidates = [
    path.join(projectPath, "app.js"),
    "app.js",
    "miniprogram/app.js",
    "src/app.ts",
    "src/app.js",
    "src/App.vue",
  ];
  let appEntry = "";
  let hasUpdateManager = false;
  for (const rel of appEntryCandidates) {
    const full = path.join(projectDir, rel);
    if (fs.existsSync(full)) {
      appEntry = rel;
      hasUpdateManager = fs.readFileSync(full, "utf8").includes("getUpdateManager");
      break;
    }
  }

  // Detect compile settings from project.config.json
  const s = projCfg?.setting || {};
  const setting = {
    es6: s.es6 ?? true,
    es7: s.enhance ?? true,
    minified: s.minified ?? true,
    minifyWXML: s.minifyWXML ?? true,
    minifyWXSS: s.minifyWXSS ?? true,
    autoPrefixWXSS: s.postcss ?? true,
  };

  return {
    framework,
    appid,
    projectPath: projectPath.replace(/\/+$/, "") || ".",
    buildCommand,
    packNpm,
    preDeployCommand,
    configCandidates,
    appEntry,
    hasUpdateManager,
    setting,
  };
}

function isValidAppId(appid) {
  return /^wx[0-9a-f]{16}$/.test(appid || "") && appid !== "wx0000000000000000";
}

function externalConfigPathFor(appid) {
  return isValidAppId(appid) ? path.join(EXTERNAL_CONFIG_DIR, `${appid}.json`) : "";
}

function loadDeployConfig(opts) {
  const detected = detectProject(opts.projectDir);
  if (opts.configPath) {
    if (!fs.existsSync(opts.configPath)) {
      return { exists: false, configPath: opts.configPath, configSource: "explicit", config: null, detected };
    }
    return {
      exists: true,
      configPath: opts.configPath,
      configSource: "explicit",
      config: JSON.parse(fs.readFileSync(opts.configPath, "utf8")),
      detected,
    };
  }

  const appid = opts.appid || detected.appid || "";
  const externalPath = externalConfigPathFor(appid);
  if (externalPath && fs.existsSync(externalPath)) {
    return {
      exists: true,
      configPath: externalPath,
      configSource: "external",
      config: JSON.parse(fs.readFileSync(externalPath, "utf8")),
      detected,
    };
  }

  const legacyPath = path.join(opts.projectDir, ".mp-deploy.json");
  if (fs.existsSync(legacyPath)) {
    return {
      exists: true,
      configPath: legacyPath,
      configSource: "legacy-in-repo",
      config: JSON.parse(fs.readFileSync(legacyPath, "utf8")),
      detected,
    };
  }

  return {
    exists: false,
    configPath: externalPath || path.join(EXTERNAL_CONFIG_DIR, "<appid>.json"),
    configSource: "external",
    config: null,
    detected,
  };
}

function resolveKeyPath(config, appid, projectDir) {
  const raw =
    process.env.WECHAT_PRIVATE_KEY_PATH ||
    config?.privateKeyPath ||
    `~/.config/wechat/private.${appid}.key`;
  const expanded = expandHome(raw.replace(/\{\{APPID\}\}/g, appid));
  return path.isAbsolute(expanded) ? expanded : path.resolve(projectDir, expanded);
}

function getDirectPublicIp() {
  const endpoints = ["https://ipinfo.io/ip", "https://api.ipify.org", "https://ifconfig.me/ip"];
  for (const url of endpoints) {
    try {
      const out = execFileSync("curl", ["-fsS", "--noproxy", "*", "--max-time", "5", url], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (/^[0-9a-fA-F.:]+$/.test(out)) return out;
    } catch {
      // try next
    }
  }
  return "";
}

function getProxyPublicIp() {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!proxy) return "";
  try {
    const out = execFileSync("curl", ["-fsS", "--max-time", "5", "https://ipinfo.io/ip"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (/^[0-9a-fA-F.:]+$/.test(out)) return out;
  } catch {
    return "";
  }
  return "";
}

async function probeHealth(url) {
  if (!url) return null;
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return { ok: res.ok, status: res.status, ms: Date.now() - started, url };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, url, error: err.message };
  }
}

function gitInfo(projectDir) {
  try {
    const sha = execFileSync("git", ["-C", projectDir, "rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const subject = execFileSync("git", ["-C", projectDir, "log", "-1", "--format=%s"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const dirty =
      execFileSync("git", ["-C", projectDir, "status", "--porcelain"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim().length > 0;
    return { isGit: true, sha, subject, dirty };
  } catch {
    return { isGit: false, sha: "local", subject: "manual build", dirty: false };
  }
}

function formatBuildTimestamps(versionPrefix = "0.1") {
  // Use China Standard Time (UTC+8) consistently for WeChat teams unless TZ_OFFSET_HOURS is set
  const offsetHours = Number(process.env.MP_TZ_OFFSET_HOURS ?? 8);
  const d = new Date(Date.now() + offsetHours * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mi = pad(d.getUTCMinutes());
  return {
    autoVersion: `${versionPrefix}.${mm}${dd}${hh}${mi}`,
    buildDate: `${yyyy}-${mm}-${dd}`,
    buildShortDate: `${mm}-${dd}`,
    buildTime: `${yyyy}-${mm}-${dd} ${hh}:${mi}`,
  };
}

function renderTemplate(str, vars) {
  return String(str).replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k) =>
    k in vars ? String(vars[k]) : `{{${k}}}`
  );
}

function checkProdUrlSafety(url, label = "生产接口地址") {
  if (!url) return null;
  for (const re of BANNED_PROD_PATTERNS) {
    if (re.test(url)) {
      return `${label} "${url}" 命中测试/非 HTTPS 护栏（${re}），禁止发布到正式版`;
    }
  }
  return null;
}

function runShell(cmd, cwd) {
  const res = spawnSync("bash", ["-lc", cmd], { cwd, stdio: "inherit" });
  if (res.status !== 0) {
    throw new Error(`命令执行失败（exit ${res.status}）：${cmd}`);
  }
}

function scanLeakedSecretsInProject(projectDir, configPath = "") {
  const findings = [];
  if (!fs.existsSync(projectDir)) return findings;
  for (const entry of fs.readdirSync(projectDir, { withFileTypes: true })) {
    if (entry.name.endsWith(".key") && entry.name.startsWith("private.")) {
      findings.push(`项目目录内发现代码上传私钥文件：${entry.name}（应移至 ~/.config/wechat/）`);
    }
  }
  const filesToScan = [path.join(projectDir, ".mp-deploy.json"), configPath].filter(Boolean);
  for (const f of new Set(filesToScan)) {
    if (fs.existsSync(f)) {
      const raw = fs.readFileSync(f, "utf8");
      if (/"appSecret"\s*:\s*"[^"]+"/i.test(raw) || /BEGIN (?:RSA )?PRIVATE KEY/.test(raw)) {
        findings.push(`${f} 不得包含 appSecret 或私钥正文`);
      }
    }
  }
  return findings;
}

function translateWechatError(err, directIp) {
  const msg = String(err && (err.message || err));
  const hints = [];
  if (/invalid ip|ip.*white|80200|not in whitelist/i.test(msg)) {
    hints.push(
      `IP 白名单拦截：请在 mp.weixin.qq.com → 开发管理 → 开发设置 → 小程序代码上传 → IP 白名单中添加本机直连公网 IP：${directIp || "<请运行 doctor 查询>"}`
    );
  }
  if (/privateKey|decrypt|signature|40001|invalid credential/i.test(msg)) {
    hints.push(
      "密钥与 AppID 不匹配或已重置：请核对 ~/.config/wechat/private.<appid>.key 是否为当前小程序最新下载的代码上传密钥。"
    );
  }
  if (/80051|source size|2048|exceed.*limit|too large/i.test(msg)) {
    hints.push(
      "代码包超出微信 2MB 主包上限（errcode 80051）：请检查 .mp-deploy.json 的 ignores 列表（排除设计稿/测试目录/大图片），或拆分分包。"
    );
  }
  if (/app\.json/i.test(msg)) {
    hints.push(
      "未找到 app.json：如为 uni-app / Taro / miniprogramRoot 子目录项目，请确认 .mp-deploy.json 中的 buildCommand 与 projectPath 指向最终编译产物目录。"
    );
  }
  if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND/i.test(msg)) {
    hints.push(
      "网络请求微信接口超时：检查是否受本机代理影响，确保 servicewechat.com 可直连。"
    );
  }
  return hints;
}

function copyProjectInto(srcRoot, stageDir, excludes, keepNodeModules) {
  const excludeSet = new Set([...DEFAULT_EXCLUDES, ...(excludes || [])]);
  if (!keepNodeModules) excludeSet.add("node_modules");

  fs.cpSync(srcRoot, stageDir, {
    recursive: true,
    filter: (srcPath) => {
      const rel = path.relative(srcRoot, srcPath);
      if (!rel) return true;
      const parts = rel.split(path.sep);
      const top = parts[0];
      const base = parts[parts.length - 1];
      // Exclude dotfiles & dot-directories (.git, .worktrees, .env, .DS_Store, .mp-deploy.json, etc.)
      if (parts.some((p) => p.startsWith("."))) return false;
      if (excludeSet.has(top) || excludeSet.has(rel)) return false;
      if (base.endsWith(".key") && base.startsWith("private.")) return false;
      return true;
    },
  });
}

function writeBuildMetaFile(stageDir, metaConfig, vars) {
  if (!metaConfig?.file) return null;
  const target = path.join(stageDir, metaConfig.file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const isTrial = vars.IS_TRIAL === "true";
  const label = isTrial
    ? renderTemplate(metaConfig.labelTemplate || "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}", vars)
    : "";
  const content = [
    "// Auto-generated by wechat-miniprogram-ci inside temporary build stage.",
    "module.exports = Object.freeze({",
    `  isTrial: ${isTrial ? "true" : "false"},`,
    `  mode: ${JSON.stringify(vars.MODE)},`,
    `  version: ${JSON.stringify(vars.VERSION)},`,
    `  buildDate: ${JSON.stringify(vars.BUILD_DATE)},`,
    `  buildTime: ${JSON.stringify(vars.BUILD_TIME)},`,
    `  gitSha: ${JSON.stringify(vars.GIT_SHA)},`,
    `  apiBase: ${JSON.stringify(vars.API_BASE)},`,
    `  label: ${JSON.stringify(label)},`,
    "});",
    "",
  ].join("\n");
  fs.writeFileSync(target, content, "utf8");
  return metaConfig.file;
}

function applyFileInjections(stageDir, injections, mode, vars) {
  const applied = [];
  for (const rule of injections || []) {
    if (rule.modes && !rule.modes.includes(mode)) continue;
    const target = path.join(stageDir, rule.file);
    if (!fs.existsSync(target)) {
      throw new Error(`注入规则目标文件不存在：${rule.file}`);
    }
    let content = fs.readFileSync(target, "utf8");

    for (const guard of rule.assertMatch || []) {
      const re = new RegExp(guard);
      if (!re.test(content)) {
        throw new Error(`安全护栏失败：${rule.file} 未匹配必需模式 /${guard}/`);
      }
    }

    for (const rep of rule.replace || []) {
      if (rep.modes && !rep.modes.includes(mode)) continue;
      const re = new RegExp(rep.pattern, rep.flags || "");
      const replacement = renderTemplate(rep.replacement, vars);
      const next = content.replace(re, replacement);
      if (next === content && !rep.optional) {
        throw new Error(`注入替换未命中：${rule.file} 中未匹配 /${rep.pattern}/`);
      }
      content = next;
    }

    for (const guard of rule.assertAfterMatch || []) {
      const re = new RegExp(guard);
      if (!re.test(content)) {
        throw new Error(`注入后安全校验失败：${rule.file} 未匹配 /${guard}/`);
      }
    }

    fs.writeFileSync(target, content, "utf8");
    applied.push(rule.file);
  }
  return applied;
}

function injectStageUpdateManager(stageDir, mode, cfg) {
  if (mode === "release") {
    return { applied: false, reason: "release-zero-injection" };
  }
  if (cfg.trial?.injectUpdateManager === false) {
    return { applied: false, reason: "disabled-by-config" };
  }
  const appJsPath = path.join(stageDir, "app.js");
  if (!fs.existsSync(appJsPath)) {
    return { applied: false, reason: "app.js-not-found" };
  }
  const src = fs.readFileSync(appJsPath, "utf8");
  if (src.includes("getUpdateManager")) {
    return { applied: false, reason: "already-present" };
  }
  const snippet = [
    "",
    "/* __MP_CI_STAGE_UPDATE_MANAGER__ (injected in temporary stage only) */",
    ";(function () {",
    "  try {",
    '    if (typeof wx === "undefined" || typeof wx.getUpdateManager !== "function") return;',
    "    var um = wx.getUpdateManager();",
    '    if (!um || typeof um.onUpdateReady !== "function") return;',
    "    um.onUpdateReady(function () {",
    '      if (typeof wx.showModal !== "function") return;',
    "      wx.showModal({",
    '        title: "发现新版本",',
    '        content: "体验版新包已就绪，立即重启应用最新改动？",',
    '        confirmText: "立即重启",',
    "        success: function (res) {",
    '          if (res && res.confirm && typeof um.applyUpdate === "function") um.applyUpdate();',
    "        },",
    "      });",
    "    });",
    '    if (typeof um.onUpdateFailed === "function") um.onUpdateFailed(function () {});',
    "  } catch (_) {}",
    "})();",
    "",
  ].join("\n");
  fs.writeFileSync(appJsPath, src + snippet, "utf8");
  return { applied: true, file: "app.js" };
}

function injectStageTrialBadge(stageDir, mode, cfg, vars) {
  if (mode === "release") {
    return { applied: false, reason: "release-zero-injection", pages: [] };
  }
  if (cfg.trial?.injectBadge === false) {
    return { applied: false, reason: "disabled-by-config", pages: [] };
  }
  const appJsonPath = path.join(stageDir, "app.json");
  const appJson = readJsonSafe(appJsonPath);
  if (!appJson || !Array.isArray(appJson.pages) || appJson.pages.length === 0) {
    return { applied: false, reason: "app.json-pages-missing", pages: [] };
  }
  if (!fs.existsSync(BADGE_TEMPLATE_DIR)) {
    return { applied: false, reason: "badge-template-missing", pages: [] };
  }

  const badgeDirName = "__mp_ci_badge__";
  const badgeDestDir = path.join(stageDir, badgeDirName);
  fs.mkdirSync(badgeDestDir, { recursive: true });

  const label = renderTemplate(
    cfg.trial?.labelTemplate || cfg.buildMeta?.labelTemplate || "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}",
    vars
  );
  const metaObj = {
    isTrial: true,
    mode: vars.MODE,
    version: vars.VERSION,
    buildDate: vars.BUILD_DATE,
    buildTime: vars.BUILD_TIME,
    gitSha: vars.GIT_SHA,
    apiBase: vars.API_BASE,
    label,
  };

  for (const file of ["mp-build-badge.json", "mp-build-badge.wxml", "mp-build-badge.wxss"]) {
    fs.copyFileSync(path.join(BADGE_TEMPLATE_DIR, file), path.join(badgeDestDir, file));
  }
  const jsTemplate = fs.readFileSync(path.join(BADGE_TEMPLATE_DIR, "mp-build-badge.js"), "utf8");
  const injectedJs = jsTemplate.replace(
    /var BUILD_META = \/\* __MP_CI_BUILD_META__ \*\/[\s\S]*?;/,
    `var BUILD_META = Object.freeze(${JSON.stringify(metaObj)});`
  );
  fs.writeFileSync(path.join(badgeDestDir, "mp-build-badge.js"), injectedJs, "utf8");

  const componentTag = "mp-ci-badge";
  const componentPath = `/${badgeDirName}/mp-build-badge`;
  appJson.usingComponents = {
    ...(appJson.usingComponents || {}),
    [componentTag]: componentPath,
  };
  fs.writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`, "utf8");

  const badgePagesCfg = cfg.trial?.badgePages ?? "entry";
  let targetPages = [];
  if (badgePagesCfg === "all") {
    targetPages = appJson.pages.slice();
  } else if (Array.isArray(badgePagesCfg)) {
    targetPages = badgePagesCfg.map((p) => String(p).replace(/^\/+/, ""));
  } else {
    targetPages = [appJson.pages[0]];
  }

  const patchedPages = [];
  for (const page of targetPages) {
    const wxmlPath = path.join(stageDir, `${page}.wxml`);
    if (!fs.existsSync(wxmlPath)) continue;
    const wxml = fs.readFileSync(wxmlPath, "utf8");
    if (wxml.includes(`<${componentTag}`)) continue;
    fs.writeFileSync(wxmlPath, `${wxml}\n<${componentTag} mode="corner" />\n`, "utf8");
    patchedPages.push(page);
  }

  return {
    applied: patchedPages.length > 0,
    component: componentPath,
    label,
    pages: patchedPages,
  };
}

async function cmdInit(opts) {
  const detected = detectProject(opts.projectDir);
  const appid = opts.appid || detected.appid || "wx0000000000000000";
  const cfgPath = opts.configPath || externalConfigPathFor(appid) || path.join(EXTERNAL_CONFIG_DIR, `${appid}.json`);
  const trialApi = opts.trialApi || "";
  const prodApi = opts.prodApi || "";
  const healthUrl = opts.healthUrl || (trialApi ? `${trialApi.replace(/\/+$/, "")}/actuator/health` : "");

  const template = {
    $schema: "wechat-miniprogram-ci/v2",
    appid,
    framework: detected.framework,
    projectPath: detected.projectPath,
    privateKeyPath: "~/.config/wechat/private.{{APPID}}.key",
    buildCommand: detected.buildCommand,
    preDeployCommand: detected.preDeployCommand,
    packNpm: detected.packNpm,
    ignores: ["scripts", "test", "tests", ".evidence", "docs"],
    setting: detected.setting,
    trial: {
      robot: 1,
      robotName: "skill-ci-体验版",
      versionPrefix: "0.1",
      apiBase: trialApi,
      healthUrl,
      injectBadge: true,
      badgePages: "entry",
      labelTemplate: "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}",
      injectUpdateManager: true,
    },
    release: {
      robot: 2,
      robotName: "skill-ci-正式版",
      apiBase: prodApi,
    },
    injections: [],
  };

  if (opts.write) {
    if (!opts.configPath && !isValidAppId(appid)) {
      throw new Error(
        "零侵入模式将配置写入 ~/.config/wechat/deploy/<appid>.json，请通过 --appid <wx...> 指定真实 AppID（或确认 project.config.json 已含 AppID）。"
      );
    }
    if (fs.existsSync(cfgPath) && !opts.force) {
      throw new Error(`${cfgPath} 已存在，如需覆盖请加 --force`);
    }
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(cfgPath, `${JSON.stringify(template, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  }

  const out = {
    projectDir: opts.projectDir,
    configPath: cfgPath,
    written: opts.write,
    detected,
    suggestedConfig: template,
  };
  if (opts.json) {
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.log(`项目目录：${opts.projectDir}`);
  console.log(`外部配置路径（零侵入仓库）：${cfgPath}`);
  console.log(`识别框架：${detected.framework}（产物目录：${detected.projectPath}）`);
  console.log(`识别 AppID：${detected.appid || "(未自动检出，需手动填写)"}`);
  console.log(`识别配置候选：${detected.configCandidates.join(", ") || "(无)"}`);
  console.log(`识别测试命令：${detected.preDeployCommand || "(无)"}`);
  console.log(
    `体验版零侵入能力：trial/preview 自动在临时目录植入版本日期角标 + ${
      detected.hasUpdateManager ? "沿用项目已有 getUpdateManager" : "自动植入 getUpdateManager 热更新兜底"
    }（不修改业务源码）`
  );
  if (opts.write) {
    console.log(`已写入外部配置：${cfgPath}（权限 600，业务仓库零改动）`);
  } else {
    console.log(`提示：加上 --write 生成外部配置 ${cfgPath}，再按需补充 trial.apiBase 与 injections。`);
  }
}

async function cmdDoctor(opts) {
  const loaded = loadDeployConfig(opts);
  const cfg = loaded.config || {};
  const checks = [];

  // 1. Node version
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js",
    status: nodeMajor >= 18 ? "ok" : "fail",
    detail: `${process.version}（要求 >= 18）`,
  });

  // 2. miniprogram-ci
  let ciInfo = resolveMiniprogramCi(opts.projectDir);
  if (!ciInfo && opts.fix) {
    runShell(`bash "${ENSURE_CI_SH}"`, opts.projectDir);
    ciInfo = resolveMiniprogramCi(opts.projectDir);
  }
  checks.push({
    name: "miniprogram-ci",
    status: ciInfo ? "ok" : "fail",
    detail: ciInfo ? `v${ciInfo.version} (${ciInfo.path})` : `未安装，运行：bash "${ENSURE_CI_SH}"`,
  });

  // 3. Config file
  const cfgDetail = loaded.exists
    ? loaded.configSource === "legacy-in-repo"
      ? `${loaded.configPath}（位于业务仓库内，建议移至 ${externalConfigPathFor(cfg.appid || loaded.detected.appid) || "~/.config/wechat/deploy/<appid>.json"} 以实现零侵入）`
      : `${loaded.configPath}（外部配置，业务仓库零侵入）`
    : `未找到（预期路径：${loaded.configPath}，可运行 init --write 生成）`;
  checks.push({
    name: "外部部署配置",
    status: loaded.exists ? (loaded.configSource === "legacy-in-repo" ? "warn" : "ok") : "warn",
    detail: cfgDetail,
  });

  // 4. AppID
  const appid = opts.appid || cfg.appid || loaded.detected.appid || "";
  const appidValid = /^wx[0-9a-f]{16}$/.test(appid) && appid !== "wx0000000000000000";
  checks.push({
    name: "AppID",
    status: appidValid ? "ok" : "fail",
    detail: appidValid ? appid : `无效或占位符："${appid}"`,
  });

  // 5. Private key
  const keyPath = appid ? resolveKeyPath(cfg, appid, opts.projectDir) : "";
  if (!keyPath || !fs.existsSync(keyPath)) {
    checks.push({
      name: "代码上传私钥",
      status: "fail",
      detail: `未找到：${keyPath || "~/.config/wechat/private.<appid>.key"}（请从 mp.weixin.qq.com → 开发管理 → 开发设置 → 小程序代码上传下载）`,
    });
  } else {
    const rawKey = fs.readFileSync(keyPath, "utf8");
    const looksLikePem = /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(rawKey);
    const stat = fs.statSync(keyPath);
    const modeOct = (stat.mode & 0o777).toString(8);
    let permNote = `权限 ${modeOct}`;
    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
      fs.chmodSync(keyPath, 0o600);
      permNote = `权限 ${modeOct} -> 已自动收紧为 600`;
    }
    checks.push({
      name: "代码上传私钥",
      status: looksLikePem ? "ok" : "fail",
      detail: looksLikePem ? `${keyPath}（${permNote}）` : `${keyPath} 内容不是合法 PEM 私钥`,
    });
  }

  // 6. Direct public IP vs proxy
  const directIp = getDirectPublicIp();
  const proxyIp = getProxyPublicIp();
  const proxyNote =
    proxyIp && proxyIp !== directIp
      ? `；检测到代理出口 IP=${proxyIp}，但上传直连微信接口，白名单请填直连 IP`
      : "";
  checks.push({
    name: "本机直连公网 IP（白名单用）",
    status: directIp ? "ok" : "warn",
    detail: directIp ? `${directIp}${proxyNote}` : "未能自动获取公网 IP，请手动查询服务器直连出口 IP",
  });

  // 7. Trial backend health
  const healthUrl = opts.healthUrl || cfg.trial?.healthUrl || "";
  if (healthUrl) {
    const probe = await probeHealth(healthUrl);
    checks.push({
      name: "测试后端探活",
      status: probe.ok ? "ok" : "warn",
      detail: probe.ok
        ? `${healthUrl} -> HTTP ${probe.status} (${probe.ms}ms)`
        : `${healthUrl} -> 不可达 (${probe.error || `HTTP ${probe.status}`})`,
    });
  } else {
    checks.push({
      name: "测试后端探活",
      status: "info",
      detail: "未配置 trial.healthUrl（纯静态/云开发项目可忽略）",
    });
  }

  // 8. Release URL guardrail
  const prodApi = cfg.release?.apiBase || "";
  const prodErr = checkProdUrlSafety(prodApi, "release.apiBase");
  checks.push({
    name: "正式版域名护栏",
    status: prodErr ? "fail" : "ok",
    detail: prodErr || (prodApi ? `${prodApi}（HTTPS 合法）` : "未单独配置 release.apiBase"),
  });

  // 9. Zero-intrusion stage instrumentation check
  const stageBadgeOn = cfg.trial?.injectBadge !== false;
  const stageUmOn = cfg.trial?.injectUpdateManager !== false;
  const umDesc = loaded.detected.hasUpdateManager
    ? `项目 ${loaded.detected.appEntry} 已含 getUpdateManager`
    : stageUmOn
      ? "trial/preview 临时目录自动植入 getUpdateManager（零侵入源码）"
      : "已关闭自动植入 getUpdateManager";
  const badgeDesc = stageBadgeOn
    ? `trial/preview 临时目录自动植入版本角标（pages: ${JSON.stringify(cfg.trial?.badgePages ?? "entry")}，release 零注入）`
    : "已关闭自动植入体验角标";
  checks.push({
    name: "零侵入临时目录植入",
    status: "ok",
    detail: `${badgeDesc}；${umDesc}`,
  });

  // 10. Robot channel mapping
  const trialRobot = cfg.trial?.robot ?? 1;
  const releaseRobot = cfg.release?.robot ?? 2;
  const trialName = cfg.trial?.robotName || DEFAULT_ROBOT_NAMES.trial;
  const releaseName = cfg.release?.robotName || DEFAULT_ROBOT_NAMES.release;
  checks.push({
    name: "双机器人通道隔离",
    status: trialRobot !== releaseRobot ? "ok" : "fail",
    detail:
      trialRobot !== releaseRobot
        ? `${trialName}(robot:${trialRobot} → 微信后台 ci机器人${trialRobot}) / ${releaseName}(robot:${releaseRobot} → 微信后台 ci机器人${releaseRobot})`
        : `体验版与正式版机器人编号冲突（均为 ${trialRobot}）`,
  });

  // 11. Security scan
  const leaks = scanLeakedSecretsInProject(opts.projectDir, loaded.exists ? loaded.configPath : "");
  checks.push({
    name: "凭据安全扫描",
    status: leaks.length === 0 ? "ok" : "fail",
    detail: leaks.length === 0 ? "项目目录及外部配置未发现泄露私钥或 appSecret" : leaks.join("；"),
  });

  const failed = checks.filter((c) => c.status === "fail");
  if (opts.json) {
    console.log(JSON.stringify({ ok: failed.length === 0, directIp, checks }, null, 2));
    process.exit(failed.length === 0 ? 0 : 1);
  }

  const icon = { ok: "✓", warn: "!", fail: "✗", info: "·" };
  console.log("=== WeChat Mini Program CI Doctor ===");
  for (const c of checks) {
    console.log(`  [${icon[c.status]}] ${c.name}: ${c.detail}`);
  }
  if (failed.length > 0) {
    console.error(`\n发现 ${failed.length} 项阻断问题，请按上方提示修复后再上传。`);
    process.exit(1);
  }
  console.log("\n自检通过，可执行 trial / preview / release。");
}

async function cmdDeploy(opts) {
  const mode = opts.command; // trial | release | preview
  const loaded = loadDeployConfig(opts);
  const cfg = loaded.config || {};
  const detected = loaded.detected;

  const appid = opts.appid || cfg.appid || detected.appid || "";
  if (!/^wx[0-9a-f]{16}$/.test(appid) || appid === "wx0000000000000000") {
    throw new Error(`AppID 无效："${appid}"，请检查 .mp-deploy.json 或 project.config.json`);
  }

  const keyPath = resolveKeyPath(cfg, appid, opts.projectDir);
  if (!fs.existsSync(keyPath)) {
    throw new Error(
      `代码上传私钥不存在：${keyPath}\n请从 mp.weixin.qq.com → 开发管理 → 开发设置 → 小程序代码上传下载并保存至此路径。`
    );
  }
  if (process.platform !== "win32") {
    const st = fs.statSync(keyPath);
    if ((st.mode & 0o077) !== 0) fs.chmodSync(keyPath, 0o600);
  }

  const git = gitInfo(opts.projectDir);
  const stamps = formatBuildTimestamps(cfg.trial?.versionPrefix || "0.1");

  // Release guardrails
  if (mode === "release") {
    if (!opts.version) {
      throw new Error("正式版上传必须显式指定语义化版本号：--version <x.y.z>");
    }
    if (!/^\d+\.\d+\.\d+$/.test(opts.version)) {
      throw new Error(`正式版版本号格式无效："${opts.version}"（应为 x.y.z）`);
    }
    if (git.isGit && git.dirty && !opts.allowDirty) {
      throw new Error("正式版上传要求 git 工作区干净（提交代码后再发布，或显式传 --allow-dirty）");
    }
    const prodErr = checkProdUrlSafety(cfg.release?.apiBase || "", "release.apiBase");
    if (prodErr) throw new Error(prodErr);
  }

  const version = opts.version || stamps.autoVersion;
  if (version.length > 20 || !/^[0-9]+(\.[0-9]+)*$/.test(version)) {
    throw new Error(`微信 CI 版本号仅支持数字与点且 <= 20 字符，当前："${version}"`);
  }

  const defaultRobot = mode === "release" ? (cfg.release?.robot ?? 2) : (cfg.trial?.robot ?? 1);
  const robot = opts.robot ?? defaultRobot;
  const robotName =
    (mode === "release" ? cfg.release?.robotName : cfg.trial?.robotName) ||
    DEFAULT_ROBOT_NAMES[mode];
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) {
    throw new Error(`robot 必须是 1..30 的整数，当前：${robot}`);
  }
  if (mode === "release" && robot === (cfg.trial?.robot ?? 1)) {
    throw new Error(
      `安全护栏拦截：${robotName}(robot:${robot}) 不得与体验版使用相同编号，避免相互覆盖`
    );
  }

  const apiBase =
    mode === "release"
      ? cfg.release?.apiBase || ""
      : (opts.api || cfg.trial?.apiBase || "").replace(/\/+$/, "");

  // Security scan
  const leaks = scanLeakedSecretsInProject(opts.projectDir, loaded.exists ? loaded.configPath : "");
  if (leaks.length > 0) {
    throw new Error(`安全扫描未通过：\n- ${leaks.join("\n- ")}`);
  }

  // Pre-deploy tests
  const preCmd = cfg.preDeployCommand ?? detected.preDeployCommand;
  if (preCmd && !opts.skipTests) {
    console.error(`[mp-deploy] 运行前置检查：${preCmd}`);
    runShell(preCmd, opts.projectDir);
  }

  // Backend health probe for trial/preview
  const healthUrl = opts.healthUrl || (mode !== "release" ? cfg.trial?.healthUrl : "");
  let healthResult = null;
  if (healthUrl) {
    healthResult = await probeHealth(healthUrl);
    if (!healthResult.ok) {
      const msg = `测试后端健康检查未通过：${healthUrl} (${healthResult.error || `HTTP ${healthResult.status}`})`;
      if (opts.strictHealth) throw new Error(msg);
      console.error(`[mp-deploy] WARNING: ${msg}`);
    } else {
      console.error(`[mp-deploy] 测试后端就绪：${healthUrl} -> HTTP ${healthResult.status} (${healthResult.ms}ms)`);
    }
  }

  // Framework build command (uni-app / Taro)
  const buildCmd = cfg.buildCommand ?? detected.buildCommand;
  if (buildCmd) {
    console.error(`[mp-deploy] 执行框架构建：${buildCmd}`);
    runShell(buildCmd, opts.projectDir);
  }

  const relProjectPath = cfg.projectPath || detected.projectPath || ".";
  const sourceDir = path.resolve(opts.projectDir, relProjectPath);
  if (!fs.existsSync(path.join(sourceDir, "app.json"))) {
    throw new Error(
      `产物目录 ${sourceDir} 缺少 app.json。请核对 projectPath 或先确认 buildCommand 产出正确。`
    );
  }

  const vars = {
    APPID: appid,
    MODE: mode,
    IS_TRIAL: mode === "release" ? "false" : "true",
    VERSION: version,
    BUILD_DATE: stamps.buildDate,
    BUILD_SHORT_DATE: stamps.buildShortDate,
    BUILD_TIME: stamps.buildTime,
    GIT_SHA: git.sha,
    API_BASE: apiBase,
  };

  const rawDesc =
    opts.desc ||
    `[${git.sha}] ${git.subject}${apiBase ? ` -> ${apiBase}` : ""}`;
  const tagPrefix = `[${robotName}]`;
  const desc = (rawDesc.startsWith(tagPrefix) ? rawDesc : `${tagPrefix} ${rawDesc}`).slice(0, 120);

  const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mp-ci-run-"));
  const stageDir = path.join(stageRoot, "app");
  const origCwd = process.cwd();
  try {
    copyProjectInto(sourceDir, stageDir, cfg.ignores || [], Boolean(cfg.packNpm));
    const metaWritten = writeBuildMetaFile(stageDir, cfg.buildMeta, vars);
    const injectedFiles = applyFileInjections(stageDir, cfg.injections, mode, vars);
    const stageUpdateManager = injectStageUpdateManager(stageDir, mode, cfg);
    const stageTrialBadge = injectStageTrialBadge(stageDir, mode, cfg, vars);

    if (opts.dryRun) {
      const dryOut = {
        dryRun: true,
        mode,
        appid,
        configPath: loaded.exists ? loaded.configPath : null,
        robotName,
        robot,
        wechatSubmitterLabel: `ci机器人${robot}`,
        version,
        buildTime: stamps.buildTime,
        gitSha: git.sha,
        apiBase,
        desc,
        metaWritten,
        injectedFiles,
        stageInjections: {
          updateManager: stageUpdateManager,
          trialBadge: stageTrialBadge,
        },
        healthResult,
      };
      console.log(JSON.stringify(dryOut, null, 2));
      return;
    }

    const { ci, path: ciFrom, version: ciVersion } = loadMiniprogramCi(opts.projectDir);
    // miniprogram-ci creates an empty 32-hex cache dir in process.cwd(); isolate cwd in stageRoot.
    const ciWorkDir = path.join(stageRoot, "ci-cwd");
    fs.mkdirSync(ciWorkDir, { recursive: true });
    process.chdir(ciWorkDir);

    const project = new ci.Project({
      appid,
      type: "miniProgram",
      projectPath: stageDir,
      privateKeyPath: keyPath,
      ignores: ["node_modules/**/*", "project.config.json", "project.private.config.json"],
    });

    if (cfg.packNpm) {
      console.error("[mp-deploy] 执行 ci.packNpm 构建小程序 npm 依赖...");
      await ci.packNpm(project, {
        ignores: ["pack_npm_ignore_list"],
        reporter: () => {},
      });
    }

    const compileSetting = {
      es6: true,
      es7: true,
      minified: true,
      minifyWXML: true,
      minifyWXSS: true,
      autoPrefixWXSS: true,
      ...(cfg.setting || {}),
    };

    let result;
    let qrPath = "";
    if (mode === "preview") {
      const fmt = opts.qrcodeFormat || "image";
      if (fmt === "image") {
        qrPath = opts.out || path.join(os.tmpdir(), `mp-preview-${appid}.jpg`);
        fs.mkdirSync(path.dirname(qrPath), { recursive: true });
      }
      result = await ci.preview({
        project,
        desc,
        setting: compileSetting,
        qrcodeFormat: fmt,
        ...(fmt === "image" ? { qrcodeOutputDest: qrPath } : {}),
        robot,
        onProgressUpdate: () => {},
      });
    } else {
      result = await ci.upload({
        project,
        version,
        desc,
        robot,
        setting: compileSetting,
        onProgressUpdate: () => {},
      });
    }

    const packages = (result?.subPackageInfo || []).map((p) => ({
      name: p.name,
      bytes: p.size,
      kb: Number((p.size / 1024).toFixed(1)),
    }));
    const sizeWarnings = packages
      .filter((p) => p.bytes > 1800 * 1024)
      .map((p) => `包 ${p.name} 体积 ${p.kb} KB，接近微信 2048 KB 上限`);

    const summary = {
      ok: true,
      mode,
      appid,
      configPath: loaded.exists ? loaded.configPath : null,
      robotName,
      robot,
      wechatSubmitterLabel: `ci机器人${robot}`,
      version,
      buildDate: stamps.buildDate,
      buildTime: stamps.buildTime,
      gitSha: git.sha,
      apiBase,
      desc,
      metaWritten,
      injectedFiles,
      stageInjections: {
        updateManager: stageUpdateManager,
        trialBadge: stageTrialBadge,
      },
      ...(qrPath ? { qrPath } : {}),
      ciVersion,
      ciFrom,
      packages,
      sizeWarnings,
    };
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    const directIp = getDirectPublicIp();
    const hints = translateWechatError(err, directIp);
    console.error(`[mp-deploy] 上传失败：${err && (err.message || err)}`);
    for (const h of hints) {
      console.error(`  -> 排查建议：${h}`);
    }
    process.exit(1);
  } finally {
    try {
      process.chdir(origCwd);
    } catch {
      // ignore
    }
    fs.rmSync(stageRoot, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.command === "init") return cmdInit(opts);
  if (opts.command === "doctor") return cmdDoctor(opts);
  if (["trial", "release", "preview"].includes(opts.command)) return cmdDeploy(opts);
  throw new Error(`未知命令："${opts.command}"（可选：init / doctor / trial / release / preview）`);
}

main().catch((err) => {
  console.error(`[mp-deploy] ERROR: ${err && (err.message || err)}`);
  process.exit(1);
});
