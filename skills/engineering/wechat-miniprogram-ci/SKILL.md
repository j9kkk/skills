---
name: wechat-miniprogram-ci
description: "Linux 无头编译部署微信小程序：零侵入业务仓库、固定体验版免扫码、临时目录自动植入版本角标/热更新与双机器人隔离发布。"
version: 0.2.0
author: j9kkk
license: MIT
platforms: [linux, macos]
metadata:
  hermes:
    tags: [wechat, miniprogram, miniprogram-ci, ci-cd, deploy, trial, preview, linux]
---

# WeChat Mini Program Headless CI (`wechat-miniprogram-ci`)

在 Linux 服务器或 macOS 命令行脱离微信开发者工具，通过官方 `miniprogram-ci` 完成**环境自动安装 → 外部零侵入配置 → 固定体验版免扫码更新 → 临时构建目录自动植入版本角标与热更新兜底 → 双机器人隔离正式提审**的完整闭环。

随附脚本（相对本 `SKILL.md` 所在目录）：
- `scripts/ensure-ci.sh` — 自动检测并在 `~/.local/lib/mp-ci` 持久化安装 `miniprogram-ci`
- `scripts/mp-deploy.mjs` — 通用零侵入构建、体检与发布引擎（`init` / `doctor` / `trial` / `release` / `preview`）
- `templates/mp-deploy.json` — 外部部署配置模板（默认存放 `~/.config/wechat/deploy/<appid>.json`，不放业务仓库）
- `templates/mp-build-badge/` — 临时构建目录自动注入的体验版角标组件模板（仅 `trial`/`preview` 注入，正式版零存在、业务仓库零改动）
- `references/` — [公众平台配置指南](references/onboarding-guide.md) · [多框架适配](references/frameworks.md) · [高频排错](references/troubleshooting.md)

---

## 何时触发

- 用户要在 Linux 服务器 / 无 GUI 环境编译、预览、上传或发布微信小程序。
- 用户希望手机外网/内网快速验收小程序改动，避免每次重复生成 25 分钟预览二维码。
- 用户首次给某个小程序仓库配置 `miniprogram-ci`、上传密钥、白名单或双机器人体验版流程。

---

## 双机器人通道定义与协议说明

| 逻辑名称 | 用途 | 底层微信编号 | 微信公众平台「提交者」列显示 | 项目备注自动前缀 |
| --- | --- | --- | --- | --- |
| **`skill-ci-体验版`** | 日常体验版覆盖上传、兜底临时预览码 | `robot: 1` | `ci机器人1` | `[skill-ci-体验版]` |
| **`skill-ci-正式版`** | 正式提审包上传（严格护栏） | `robot: 2` | `ci机器人2` | `[skill-ci-正式版]` |

> **协议说明**：微信官方 `miniprogram-ci` 的 `robot` 参数仅接受 `1~30` 整数，微信公众平台「提交者」列固定渲染为 `ci机器人1` / `ci机器人2`（不支持通过 API 自定义提交者名）。为彻底消除歧义，本技能统一以 **`skill-ci-体验版`** 与 **`skill-ci-正式版`** 称呼并配置两条通道，同时 `mp-deploy.mjs` 会自动在每次上传的**项目备注**开头写入 `[skill-ci-体验版]` 或 `[skill-ci-正式版]` 标签，在微信后台一眼可辨。

---

## 不可违反的安全与工程铁律

1. **零侵入业务仓库（最高原则）**：
   - **绝不向用户业务项目中注入任何代码、组件、占位文件或部署配置**：禁止修改业务仓库的 `app.js`、页面 `.wxml`/`.wxss`/`.js`、`.gitignore`、源码快照或创建 `utils/build-meta.js` / `.mp-deploy.json`。
   - 部署配置统一存放在仓库外部：`~/.config/wechat/deploy/<appid>.json`（权限 `600`）。
   - 迭代验收阶段必需的一切辅助文件（测试域名替换、体验版版本号/日期角标 `__mp_ci_badge__`、`wx.getUpdateManager()` 热更新兜底）**全部仅在 `os.tmpdir()` 临时构建目录（stage）中动态生成与植入**，上传后自动销毁，业务仓库 `git status` 始终零改动。
2. **绝不把 `appSecret` 放进小程序包或部署配置**：`miniprogram-ci` 仅需要 `appID` + 代码上传私钥 + IP 白名单。若用户询问 `appSecret`，只提醒其配置在**后端服务的 `.env` / 环境变量**中，严禁写入前端源码或在聊天中明文回显。
3. **绝不把上传私钥放进业务仓库**：私钥统一存放于 `~/.config/wechat/private.<appid>.key`（权限 `600`），禁止放在小程序源码目录内。
4. **双机器人硬隔离**：`skill-ci-体验版`（`robot: 1`）与 `skill-ci-正式版`（`robot: 2`）永远不共用编号，防止体验版与待审版互相覆盖。
5. **正式版 Fail-Closed 护栏与零注入**：正式版上传必须显式指定 `--version x.y.z`、默认要求 git 工作区干净、通过前置测试、校验生产域名为合法 HTTPS 且不含 `localhost`/`192.168`/`test-api`/`trycloudflare`/`.ts.net`，且**完全不注入**体验角标或临时热更新代码（正式包与仓库源码 100% 一致）。
6. **IP 白名单必须填直连公网 IP**：若服务器开启了 HTTP/HTTPS 代理，必须使用 `curl --noproxy '*'` 获取直连出口 IP（`doctor` 会自动探测），因为 `miniprogram-ci` 上传直连微信接口。

---

## 终端用户典型对话示例（Agent 行为预期）

- **用户说**：「帮我把这个小程序接入 Linux 自动部署，以后我手机直接验收，不想每次开微信开发者工具扫码」
  - **执行**：按「工作流 1」依次自动装 `miniprogram-ci` → 扫描项目框架与 AppID → 用 `doctor` 查出直连公网 IP → 给出清晰的微信后台一次性配置清单（私钥/IP白名单/合法域名）→ 在 `~/.config/wechat/deploy/<appid>.json` 写入外部部署配置（零侵入业务仓库）→ 推送首版 **`skill-ci-体验版`**（临时目录自动植入角标与热更新兜底）并引导选为体验版。
- **用户说**：「改完首页样式了，推一版体验版我手机看看」
  - **执行**：按「工作流 2」跑单测 → 探活测试后端 → 通过 **`skill-ci-体验版`** 覆盖上传 → 回报通道名、新版本号（如 `v0.1.12012219`）、日期、后端域名与验收点；提示用户手机直接关闭重开体验版即可，不再发 25 分钟预览码。
- **用户说**：「体验版验收通过了，打一版正式版 `1.2.0` 提审」
  - **执行**：按「工作流 3」检查 git 干净与单测 → 通过 **`skill-ci-正式版`** 上传 `1.2.0`（备注带 `[skill-ci-正式版]`，自动隐藏体验版版本标识）→ 指引到微信后台提交审核。
- **用户说**：「给测试同事生成一个临时预览二维码」
  - **执行**：按「工作流 4」运行 `preview` 生成 25 分钟开发版二维码并发送或打印。
- **用户说**：「上传报错了 / 手机打开还是旧版 / 5G 下接口转圈，帮我查一下」
  - **执行**：先跑 `mp-deploy.mjs doctor` 定位根因（IP 白名单/密钥/测试后端探活/通道隔离），对照 [references/troubleshooting.md](references/troubleshooting.md) 给出精确修复动作。

---

## 工作流 1：首次接入（零门槛、零侵入向导）

当目标小程序尚未在 `~/.config/wechat/deploy/<appid>.json` 建立外部配置或首次在当前机器部署时，按以下 5 步依次推进，**不要跳步让用户自己猜，也绝不修改用户业务仓库中的任何文件**：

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

### 第 3 步：生成外部部署配置（零侵入业务仓库）

1. 运行 `init --write` 将配置写入外部目录 **`~/.config/wechat/deploy/<appid>.json`**（权限 `600`，绝不在业务项目根目录落 `.mp-deploy.json` 或改 `.gitignore`），按项目框架补充 `buildCommand` / `projectPath` / `packNpm` / `injections`（参考 [references/frameworks.md](references/frameworks.md)）。
2. **体验版版本角标与热更新兜底全自动走临时目录（禁止改业务代码）**：
   - 保持 `trial.injectBadge: true`（默认）与 `trial.injectUpdateManager: true`（默认）。
   - 执行 `trial` / `preview` 时，`mp-deploy.mjs` 自动在 `os.tmpdir()` 临时构建目录中：
     - 注入自包含组件 `/__mp_ci_badge__/mp-build-badge`（注册到临时 `app.json` 的 `usingComponents` 并挂载到首页 `badgePages: "entry"`，点击可查看版本/日期时间/Git SHA/后端域名或暂时隐藏）；
     - 若临时 `app.js` 尚未包含 `getUpdateManager`，自动追加轻量热更新监听兜底；
     - 按 `injections` 规则仅在临时目录替换测试后端地址。
   - **业务仓库源码零改动**；执行 `release` 时上述临时注入全部跳过，正式包与业务源码完全一致。

### 第 4 步：执行全量自检

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs doctor --project <小程序目录>
```

确保所有阻断项（Node、`miniprogram-ci`、AppID、私钥与权限、正式版域名护栏、双机器人通道隔离、凭据安全扫描）均为 `✓`。

### 第 5 步：推送首版体验版并完成一次性绑定

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs trial --project <小程序目录> --desc "初始化固定体验版通道"
```

上传成功后，指引用户完成**唯一一次**后台绑定：
1. 登录 `mp.weixin.qq.com` → **管理 → 版本管理 → 开发版本**。
2. 找到备注带 **`[skill-ci-体验版]`**（微信后台提交者列显示 `ci机器人1`）的版本 → 点击 **「选为体验版本」**。
3. 确认验收人微信已在 **成员管理 → 体验成员** 中；手机扫一次体验版二维码打开并**收藏到微信「我的小程序」**。

> 此后每次运行 `trial` 通过 **`skill-ci-体验版`**（`robot: 1`）覆盖上传，微信体验版会自动指向最新包，**永远不需要重新扫码**。

---

## 工作流 2：日常改完即发体验版（高频闭环）

每次修改小程序代码后：

```bash
node <SKILL_DIR>/scripts/mp-deploy.mjs trial \
  --project <小程序目录> \
  --desc "一句话概括本次改动点"
```

- 自动执行前置单测（`preDeployCommand`）→ 探活测试后端（`trial.healthUrl`）→ 框架编译（若有）→ 临时目录注入测试域名 + 版本号 `0.1.MMDDHHmm` + 构建日期时间 → 通过 **`skill-ci-体验版`**（`robot: 1`，备注自动加 `[skill-ci-体验版]` 前缀）覆盖上传 → 打印包体积（超 1.8 MB 自动告警）。
- 向用户回报时必须给出：**通道名称（`skill-ci-体验版`）、构建版本号（如 `v0.1.12012219`）、构建日期时间、连接的后端域名、以及本次验收要点**。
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
- 走 **`skill-ci-正式版`**（`robot: 2`，备注自动加 `[skill-ci-正式版]` 前缀）上传，完全不碰 `skill-ci-体验版`（`robot: 1`）的体验版。
- 上传成功后回报版本号与包体大小，指引用户在 `mp.weixin.qq.com` → **版本管理 → 开发版本** 找到备注带 **`[skill-ci-正式版]`**（提交者列显示 `ci机器人2`）的记录点击 **提交审核**。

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
