# 高频报错与排错手册

## 1. 上传报错 `invalid ip` / `80200` / IP 不在白名单

- **常见根因**：服务器开启了 HTTP/HTTPS 代理，用户之前用 `curl ipinfo.io/ip` 查到的是代理节点 IP，但 `miniprogram-ci` 直连微信接口时走的是宿主机真实公网 IP。
- **解法**：运行 `node <SKILL_DIR>/scripts/mp-deploy.mjs doctor`，取 **「本机直连公网 IP」**（底层用 `curl --noproxy '*'` 查询），填进 `mp.weixin.qq.com` → 开发管理 → 开发设置 → 小程序代码上传 → IP 白名单。

## 2. 上传报错 `privateKey` / `decrypt` / `40001`

- **常见根因**：密钥文件与当前 `appid` 不匹配，或有人在公众平台重新生成过代码上传密钥导致旧密钥失效。
- **解法**：重新下载对应 AppID 的私钥覆盖 `~/.config/wechat/private.<appid>.key`，并确认权限为 `600`。

## 3. 手机点开体验版，还是旧版本

- **常见根因**：
  1. 小程序还停留在后台未真正冷启动；
  2. 微信公众平台尚未把 **`skill-ci-体验版`**（底层 `robot: 1`，提交者列显示 `ci机器人1`、备注带 `[skill-ci-体验版]`）选为体验版（或体验版绑定在了别人手工上传的旧版本上）。
- **解法**：
  1. 先到 `mp.weixin.qq.com` → 版本管理 → 确认「体验版本」对应的是 **`[skill-ci-体验版]`**（提交者 `ci机器人1`）；
  2. 手机上点击小程序右上角关闭（或从系统多任务划掉微信内小程序卡片）后重新点开；
  3. 看关于页 / 体验版角标的版本号是否已变为最新 `v0.1.MMDDHHmm`。

## 4. 手机外网打开体验版后接口一直转圈或报「不在 request 合法域名列表中」

- **原因 A**：`trial.apiBase` 填的是局域网 IP（如 `192.168.x.x`），手机切到 5G 后根本连不通。
  - **解法**：改用公网 HTTPS 域名反代，或手机与服务器连同一个内网穿透（如 Tailscale）并开启调试模式。
- **原因 B**：公网 HTTPS 测试域名未加入微信公众平台「服务器域名」白名单，或体验版旧版本缓存尚未刷新新加的合法域名。
  - **解法**：把 `https://test-api.example.com` 加入后台 `request` / `uploadFile` / `downloadFile` 合法域名并保存；若保存后体验版仍报错，点一次右上角 **「···」→「打开调试」** 触发微信强制刷新合法域名缓存（刷新后再关闭调试即可正常直连）。

## 5. `npm install miniprogram-ci` 失败或报 `EALLOWREMOTE`

- **原因 A**：国内网络直连 npmjs 超时 → 运行 `bash <SKILL_DIR>/scripts/ensure-ci.sh --cn` 走 `registry.npmmirror.com`。
- **原因 B**：npm 12+ 默认禁止远程包拉取（`allow-remote=none`）→ `ensure-ci.sh` 已自动探测并附带 `--allow-remote=all`。

## 6. 主包体积超过 2MB 被微信拒收（`errcode: 80051`）

- **常见根因**：把测试脚本、设计稿原图、文档或未过滤的静态大文件打进了代码包。
- **解法**：
  1. 检查 `.mp-deploy.json` 中的 `ignores`，排除 `scripts`、`test`、`docs`、`.evidence`、大图源目录；
  2. 查看 `mp-deploy.mjs` 输出的 `packages` 列表定位体积大户，超过 1.8 MB 时考虑拆分分包或把静态大图迁至 CDN/对象存储。

## 7. `app.json` not found

- **常见根因**：uni-app / Taro / `miniprogramRoot` 项目的 `projectPath` 填成了仓库根目录 `.`，而不是最终小程序产物目录。
- **解法**：参考 [frameworks.md](frameworks.md) 配置 `buildCommand` 与 `projectPath`（例如 `dist/build/mp-weixin`、`dist` 或 `miniprogram`）。

## 8. 微信虚拟支付 / 调试与真机差异提醒

- 若体验版联调微信虚拟支付沙箱，iOS 端不支持微信虚拟支付沙箱，请使用 **Android 真机**验证付款半屏；iOS 端只适合验 UI、登录、业务流程与非沙箱接口。
- 若使用后端 Web 扫码登录或订阅消息跳转到体验版，请确认测试后端的 `miniprogram_state` / `env_version` 设为 `trial`（而不是 `formal` 或 `developer`）。
