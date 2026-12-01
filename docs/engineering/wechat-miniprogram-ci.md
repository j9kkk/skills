# wechat-miniprogram-ci

在 Linux 服务器或 macOS 命令行无头编译、部署和手机真机验收微信小程序的通用技能。

---

## 它解决什么问题（What it does）

传统小程序真机验收的三大痛点：每次都要切回 Mac/Windows 打开微信开发者工具、开发版预览二维码 25 分钟就过期需要反复扫码、手机切到外网 5G 就连不上本机测试后端。

这个技能把整套流程收敛为可复用的无头工程流水线：

1. **自动部署持久化环境**：检测并在 `~/.local/lib/mp-ci` 自动安装 `miniprogram-ci`（不污染项目 `node_modules`，不依赖易清理的 `/tmp`）。
2. **零门槛体检向导**：自动识别原生 / npm 组件 / uni-app / Taro 框架与 AppID，用 `--noproxy` 精准查出服务器直连公网 IP，给出微信后台精确点击路径，并严格隔离 `AppSecret` 安全边界。
3. **固定体验版免扫码**：用 `robot: 1` 持续覆盖微信后台的「CI 机器人 1」体验版；一次性设为体验版并收藏到微信「我的小程序」后，以后改完自动覆盖上传，手机端随时在 Wi-Fi 或 5G 外网直接重开即验。
4. **体验版自动版本与日期标识**：仅在临时构建目录自动注入 `0.1.MMDDHHmm` 版本号、构建日期时间、Git 短哈希与测试后端地址（零 git 污染），正式版自动隐藏。
5. **双机器人正式版安全隔离**：体验版走 `robot: 1`，正式提审走 `robot: 2`，正式版强制校验语义化版本号、工作区干净、单测通过与 HTTPS 生产域名护栏。

---

## 什么时候使用（When to reach for it）

- 你在 Linux 主机 / 云服务器 / 容器里用 AI Agent 开发微信小程序，不想每次回 Mac 开开发者工具点预览。
- 你希望每次改完代码、跑完单测后自动推到手机体验版，自己花 3 秒重开小程序就能验证改动。
- 你的团队有多个微信小程序项目，希望统一一套 `.mp-deploy.json` 规范与正式版防误发护栏。

---

## 常见问题（Common questions）

**Q：必须把 `AppSecret` 给脚本或写进 `.mp-deploy.json` 吗？**  
不需要，而且**严禁这样做**。`miniprogram-ci` 只需要 `AppID` + 代码上传私钥（放 `~/.config/wechat/private.<appid>.key`）+ IP 白名单。`AppSecret` 永远只放在后端环境变量里。

**Q：每次上传体验版会改脏我的代码或配置文件吗？**  
不会。所有测试域名替换与构建版本号注入都在 `os.tmpdir()` 的临时构建目录完成，上传结束自动销毁，Git 工作区保持干净。

**Q：我的项目没有「关于/设置」页，版本与日期显示放哪里？**  
技能附带了零侵入组件模板 `templates/mp-build-badge/`，既支持放进「关于/我的」页（`mode="inline"`），也支持角落极简胶囊（`mode="corner"`），且在正式版中 `wx:if=false` 零渲染、不影响线上 UI。

**Q：为什么没有弹窗提示「发现新版本」，打开却已经是新版了？**  
这是微信体验版的正常行为：冷启动重开时微信会直接同步拉取最新体验包启动，跳过旧包；`wx.getUpdateManager()` 作为偶发走缓存启动时的兜底弹窗保留。

---

## 怎样算跑通了（It's working if）

1. `node <SKILL_DIR>/scripts/mp-deploy.mjs doctor --project <目录>` 全部阻断项显示 `[✓]`。
2. `node <SKILL_DIR>/scripts/mp-deploy.mjs trial --project <目录>` 输出 `ok: true`、`robot: 1` 与新版本号，且 `git status` 显示工作区无新增脏改动。
3. 手机在 **5G 外网** 下不重新扫码，直接关闭重开微信「我的小程序」里的体验版，关于页或角标立刻显示最新版本号与日期，接口正常联通测试后端。
4. `node <SKILL_DIR>/scripts/mp-deploy.mjs release --version 1.0.0 --dry-run` 确认 `robot: 2`、`isTrial: false` 且 `apiBase` 为正式 HTTPS 域名。
