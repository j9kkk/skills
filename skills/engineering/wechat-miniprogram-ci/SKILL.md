---
name: wechat-miniprogram-ci
description: "Linux 无头编译部署微信小程序：固定体验版免扫码、自动版本日期植入与双机器人隔离发布。"
version: 0.1.0
author: j9kkk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [wechat, miniprogram, miniprogram-ci, ci-cd, deploy, trial, preview, linux]
---

# WeChat Mini Program Headless CI (`wechat-miniprogram-ci`)

在 Linux 服务器或 macOS 命令行脱离微信开发者工具，通过官方 `miniprogram-ci` 完成**环境自动安装 → 向导式接入 → 固定体验版免扫码更新 → 自动植入版本与构建日期 → 双机器人隔离正式提审**的完整闭环。

随附脚本（相对本 `SKILL.md` 所在目录）：
- `scripts/ensure-ci.sh` — 自动检测并在 `~/.local/lib/mp-ci` 持久化安装 `miniprogram-ci`
- `scripts/mp-deploy.mjs` — 通用构建、体检与发布引擎（`init` / `doctor` / `trial` / `release` / `preview`）
- `templates/mp-deploy.json` — 零密钥项目配置模板
- `templates/mp-build-badge/` — 体验版版本号/日期展示组件模板（正式版零渲染）
- `references/` — [公众平台配置指南](references/onboarding-guide.md) · [多框架适配](references/frameworks.md) · [高频排错](references/troubleshooting.md)

---

## 何时触发

- 用户要在 Linux 服务器 / 无 GUI 环境编译、预览、上传或发布微信小程序。
- 用户希望手机外网/内网快速验收小程序改动，避免每次重复生成 25 分钟预览二维码。
- 用户首次给某个小程序仓库配置 `miniprogram-ci`、上传密钥、白名单或双机器人体验版流程。

---

## 不可违反的安全与工程铁律

1. **绝不把 `appSecret` 放进小程序包或 `.mp-deploy.json`**：`miniprogram-ci` 仅需要 `appID` + 代码上传私钥 + IP 白名单。若用户询问 `appSecret`，只提醒其配置在**后端服务的 `.env` / 环境变量**中，严禁写入前端源码或在聊天中明文回显。
2. **绝不把上传私钥提交进仓库**：私钥统一存放于 `~/.config/wechat/private.<appid>.key`（权限 `600`），禁止放在小程序源码目录内。
3. **构建注入只在临时 stage 目录进行**：`mp-deploy.mjs` 在 `os.tmpdir()` 复制源码并注入测试域名与构建时间戳，**严禁改脏用户工作区**（避免误提交测试域名或破坏源码快照校验）。
4. **双机器人硬隔离**：
   - `robot: 1` 专用于测试体验版（`trial`）与兜底开发码（`preview`）。
   - `robot: 2` 专用于正式提审上传（`release`），永远不与 `robot: 1` 共用编号，避免体验版与待审版互相覆盖。
5. **正式版 Fail-Closed 护栏**：正式版上传必须显式指定 `--version x.y.z`、默认要求 git 工作区干净、通过前置测试、校验生产域名为合法 HTTPS 且不含 `localhost`/`192.168`/`test-api`/`trycloudflare`/`.ts.net`，并强制关闭体验版构建标识（`isTrial: false`）。
6. **IP 白名单必须填直连公网 IP**：若服务器开启了 HTTP/HTTPS 代理，必须使用 `curl --noproxy '*'` 获取直连出口 IP（`doctor` 会自动探测），因为 `miniprogram-ci` 上传直连微信接口。

---

## 工作流 1：首次接入（零门槛向导）

当目标小程序尚未配置 `.mp-deploy.json` 或首次在当前机器部署时，按以下 5 步依次推进，**不要跳步让用户自己猜**：

### 第 1 步：自动检测并安装 `miniprogram-ci`

```bash
bash <SKILL_DIR>/scripts/ensure-ci.sh
```

- 已安装时直接返回路径与版本号；未安装时自动持久化装到 `~/.local/lib/mp-ci`（不污染项目 `node_modules`，不放 `/tmp`）；默认源超时会自动切换国内镜像源。

### 第 2 步：探测项目结构并收集必要信息

先自动扫描项目，不要空问已知信息：

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs init --project <小程序目录>
```

根据探测结果，用一次清晰的清单向用户确认尚未自动拿到的项（具体平台操作路径见 [references/onboarding-guide.md](references/onboarding-guide.md)）：

1. **AppID**：若已从 `project.config.json` / `manifest.json` 读出，请用户确认即可；否则请提供。
2. **代码上传密钥**：告知用户到 `mp.weixin.qq.com` → **开发管理 → 开发设置 → 小程序代码上传** 下载密钥并放到 `~/.config/wechat/private.<appid>.key`（本脚本会自动设置 `chmod 600`）。
3. **代码上传 IP 白名单**：把 `doctor` 探测到的**本机直连公网 IP** 直接贴给用户，指引在同一页面填入 IP 白名单（或确认已关闭白名单）。
4. **后端网络场景与合法域名**：确认该项目属于以下哪一类（决定 `trial.apiBase` 与 `healthUrl`）：
   - **A. 公网 HTTPS 测试域名（推荐，外网 5G 免开调试）**：如 `https://test-api.example.com`，同步提醒在微信后台 **服务器域名** 中加入 `request` / `uploadFile` / `downloadFile` 合法域名。
   - **B. 局域网 IP / 内网穿透（Tailscale / Cloudflare / frp）**：填写对应地址，提醒手机首次打开体验版需点右上角「··· → 打开调试」。
   - **C. 纯静态 / 微信云开发（无自建 HTTP 后端）**：留空 `trial.apiBase` 与 `healthUrl`。
5. **后端 `appSecret` 核对（仅涉及真实登录/消息推送时提醒）**：确认已在**后端** `.env` 配好 `WECHAT_APP_SECRET`（绝不写入小程序侧），若需 Web 扫码或订阅消息跳体验版，提醒后端设置 `miniprogram_state=trial`。

### 第 3 步：生成 `.mp-deploy.json` 并接入体验版版本/日期显示

1. 运行 `init --write` 生成 `.mp-deploy.json`，按项目框架补充 `buildCommand` / `projectPath` / `packNpm` / `injections`（参考 [references/frameworks.md](references/frameworks.md)）。
2. **接入体验版版本号与日期显示（二选一，与用户确认，推荐方式 A）**：
   - **方式 A（推荐，嵌入式）**：在项目的「我的 / 设置 / 关于」页底部引入构建元数据（`buildMeta.file` 或在既有 `utils/config.js` 中注入 `BUILD_VERSION` + `BUILD_TIME`），仅在 `envVersion !== 'release'` 时显示 `体验版 v0.1.MMDDHHmm · MM-DD`，点击弹窗显示完整版本、日期时间、Git SHA 与后端域名；正式版完全隐藏，不干扰业务 UI。
   - **方式 B（兜底，极简角标组件）**：对于没有关于/设置页的极简小程序，复制 `templates/mp-build-badge/` 到项目组件目录并在首页挂载 `<mp-build-badge mode="corner" />`（正式版 `wx:if=false` 零渲染）。
3. 检查 `app.js`（或框架入口）是否已调用 `wx.getUpdateManager()`；如缺失，建议补齐热更新提示作为冷启动拉新包的兜底。

### 第 4 步：执行全量自检

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs doctor --project <小程序目录>
```

确保所有阻断项（Node、`miniprogram-ci`、AppID、私钥与权限、正式版域名护栏、凭据安全扫描）均为 `✓`。

### 第 5 步：推送首版体验版并完成一次性绑定

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs trial --project <小程序目录> --desc "初始化固定体验版通道"
```

上传成功后，指引用户完成**唯一一次**后台绑定：
1. 登录 `mp.weixin.qq.com` → **管理 → 版本管理 → 开发版本**。
2. 找到 **CI 机器人 1** 刚上传的版本 → 点击 **「选为体验版本」**。
3. 确认验收人微信已在 **成员管理 → 体验成员** 中；手机扫一次体验版二维码打开并**收藏到微信「我的小程序」**。

> 此后每次运行 `trial` 覆盖 `robot: 1`，微信体验版会自动指向最新包，**永远不需要重新扫码**。

---

## 工作流 2：日常改完即发体验版（高频闭环）

每次修改小程序代码后：

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs trial \
  --project <小程序目录> \
  --desc "一句话概括本次改动点"
```

- 自动执行前置单测（`preDeployCommand`）→ 探活测试后端（`trial.healthUrl`）→ 框架编译（若有）→ 临时目录注入测试域名 + 版本号 `0.1.MMDDHHmm` + 构建日期时间 → `robot: 1` 覆盖上传 → 打印包体积（超 1.8 MB 自动告警）。
- 向用户回报时必须给出：**构建版本号（如 `v0.1.12012035`）、构建日期时间、连接的后端域名、以及本次验收要点**。
- 手机验收方式：关掉重开收藏的体验版 → 核对关于页/角标版本号一致即可开验（微信冷启动会自动同步拉取最新体验包）。

---

## 工作流 3：正式版提审上传（双机器人隔离）

仅在用户明确要求发布正式版时执行：

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs release \
  --project <小程序目录> \
  --version <x.y.z> \
  --desc "正式版变更摘要"
```

- 强制通过：语义化版本号校验 + git 工作区干净检查 + 全量单测 + 生产域名 HTTPS 安全护栏 + 隐藏体验版版本标识（`isTrial: false`）。
- 走 **`robot: 2`** 上传，完全不碰 `robot: 1` 的体验版。
- 上传成功后回报版本号与包体大小，指引用户在 `mp.weixin.qq.com` → **版本管理 → 开发版本（CI 机器人 2）** 点击 **提交审核**。

---

## 工作流 4：兜底临时预览二维码

仅在尚未绑定体验版、或需要给外部人员发一次性 25 分钟预览码时使用：

```bash
# 生成图片二维码（适合聊天/桌面端直接发图）
node <SKILL_DIR>/scripts/mp-deploy.mjs preview \
  --project <小程序目录> \
  --out /tmp/mp-preview.jpg

# 纯 SSH 终端直接打印 ASCII 二维码
node <SKILL_DIR>/scripts/mp-deploy.mjs preview \
  --project <小程序目录> \
  --qrcode-format terminal
```

遇到任何报错，先查看脚本输出的中文排查建议，完整错误码见 [references/troubleshooting.md](references/troubleshooting.md)。
