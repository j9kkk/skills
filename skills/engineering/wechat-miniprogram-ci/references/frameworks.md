# 多框架与多项目形态适配参考

`mp-deploy.mjs` 通过项目根目录的 `.mp-deploy.json` 适配各种小程序技术栈。以下给出 5 类最常见场景的标准配置。

---

## 1. 原生小程序（最常见）

根目录直接包含 `app.json` 与 `utils/config.js`：

```json
{
  "$schema": "wechat-miniprogram-ci/v1",
  "appid": "wx1234567890abcdef",
  "framework": "native",
  "projectPath": ".",
  "privateKeyPath": "~/.config/wechat/private.{{APPID}}.key",
  "preDeployCommand": "node --test test/",
  "packNpm": false,
  "ignores": ["scripts", "test", ".evidence", "docs"],
  "buildMeta": {
    "file": "utils/build-meta.js",
    "labelTemplate": "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}"
  },
  "trial": {
    "robot": 1,
    "robotName": "skill-ci-体验版",
    "versionPrefix": "0.1",
    "apiBase": "https://test-api.example.com",
    "healthUrl": "https://test-api.example.com/actuator/health"
  },
  "release": {
    "robot": 2,
    "robotName": "skill-ci-正式版",
    "apiBase": "https://api.example.com"
  },
  "injections": [
    {
      "file": "utils/config.js",
      "modes": ["trial", "preview", "release"],
      "assertMatch": ["release:\\s*'https://api\\.example\\.com'"],
      "replace": [
        { "modes": ["trial"], "pattern": "trial:\\s*'[^']*'", "replacement": "trial: '{{API_BASE}}'" },
        { "modes": ["trial", "preview"], "pattern": "develop:\\s*'[^']*'", "replacement": "develop: '{{API_BASE}}'" }
      ]
    }
  ]
}
```

---

## 2. 原生小程序 + npm 组件库（Vant Weapp / TDesign 等）

设置 `"packNpm": true` 即可，`mp-deploy.mjs` 会在临时 stage 目录自动执行 `ci.packNpm(project)`（确保 `package.json` 位于 `projectPath` 内且 `node_modules` 已安装）：

```json
{
  "framework": "native-npm",
  "projectPath": ".",
  "packNpm": true
}
```

---

## 3. 子目录结构（`project.config.json` 含 `miniprogramRoot`）

例如源码放在 `miniprogram/` 子目录、云函数放在 `cloudfunctions/`：

```json
{
  "framework": "native",
  "projectPath": "miniprogram",
  "buildMeta": {
    "file": "utils/build-meta.js",
    "labelTemplate": "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}"
  }
}
```

> 注意：`buildMeta.file` 与 `injections[].file` 均相对于 `projectPath`（即最终被拷贝进临时 stage 目录的根目录）。

---

## 4. uni-app（Vue 3 / Vite CLI 项目）

让 `buildCommand` 先把源码编译到 `dist/build/mp-weixin`，再由 `mp-deploy.mjs` 从产物目录打包上传：

```json
{
  "framework": "uni-app",
  "buildCommand": "npm run build:mp-weixin",
  "projectPath": "dist/build/mp-weixin",
  "packNpm": false,
  "buildMeta": {
    "file": "common/build-meta.js",
    "labelTemplate": "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}"
  },
  "trial": {
    "robot": 1,
    "apiBase": "https://test-api.example.com",
    "healthUrl": "https://test-api.example.com/health"
  },
  "release": {
    "robot": 2,
    "apiBase": "https://api.example.com"
  }
}
```

> 若 uni-app 通过环境变量（如 `VITE_API_BASE`）在构建期注入地址，可在 `buildCommand` 中显式分离测试/正式构建，或通过 `injections` 替换编译产物中的配置文件。

---

## 5. Taro（React / Vue 多端项目）

```json
{
  "framework": "taro",
  "buildCommand": "npm run build:weapp",
  "projectPath": "dist",
  "packNpm": false,
  "trial": {
    "robot": 1,
    "apiBase": "https://test-api.example.com"
  },
  "release": {
    "robot": 2,
    "apiBase": "https://api.example.com"
  }
}
```

---

## 6. 纯静态 / 微信云开发（无自建 HTTP 后端）

无需配置 `apiBase`、`healthUrl` 与 `injections`，只留 `buildMeta` 即可正常享受固定体验版与自动版本号/日期显示：

```json
{
  "framework": "native",
  "projectPath": ".",
  "buildMeta": {
    "file": "utils/build-meta.js",
    "labelTemplate": "体验版 v{{VERSION}} · {{BUILD_SHORT_DATE}}"
  },
  "trial": { "robot": 1, "robotName": "skill-ci-体验版", "versionPrefix": "0.1" },
  "release": { "robot": 2, "robotName": "skill-ci-正式版" },
  "injections": []
}
```

---

## 7. 推荐在 `app.js` 补齐 `wx.getUpdateManager()`

冷启动重开体验版时微信通常会自动拉取新包；在 `app.js` 的 `onLaunch()` 补上这段代码，可在偶发命中旧缓存热启时弹窗提示一键重启：

```js
checkForUpdate() {
  if (typeof wx === 'undefined' || typeof wx.getUpdateManager !== 'function') return;
  const updateManager = wx.getUpdateManager();
  if (!updateManager || typeof updateManager.onUpdateReady !== 'function') return;
  updateManager.onUpdateReady(() => {
    wx.showModal({
      title: '发现新版本',
      content: '新版本已下载完成，立即重启应用最新改动？',
      confirmText: '立即重启',
      success(res) {
        if (res.confirm) updateManager.applyUpdate();
      },
    });
  });
}
```
