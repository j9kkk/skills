// Optional trial build stamp component.
// Renders NOTHING in release (production) builds.
let buildMeta = { isTrial: false, version: "", buildDate: "", buildTime: "", gitSha: "", apiBase: "", label: "" };
try {
  // Adjust relative path to match buildMeta.file in .mp-deploy.json
  buildMeta = require("../../utils/build-meta");
} catch (_) {
  // No build-meta generated (e.g. local DevTools run without CI stage)
}

function getEnvVersion() {
  try {
    const info = wx.getAccountInfoSync();
    return info && info.miniProgram && info.miniProgram.envVersion ? info.miniProgram.envVersion : "release";
  } catch (_) {
    return "release";
  }
}

Component({
  properties: {
    // "inline" (recommended, place in About/Profile page) | "corner" (fallback floating pill)
    mode: {
      type: String,
      value: "inline",
    },
  },

  data: {
    visible: false,
    label: "",
  },

  lifetimes: {
    attached() {
      const env = getEnvVersion();
      const visible = env !== "release" && Boolean(buildMeta && buildMeta.isTrial && buildMeta.version);
      if (!visible) return;
      const label = buildMeta.label || `体验版 v${buildMeta.version} · ${buildMeta.buildDate || ""}`.trim();
      this.setData({ visible: true, label });
    },
  },

  methods: {
    onTap() {
      const lines = [
        `版本：v${buildMeta.version}`,
        buildMeta.buildTime ? `构建：${buildMeta.buildTime}` : "",
        buildMeta.gitSha ? `提交：${buildMeta.gitSha}` : "",
        buildMeta.apiBase ? `接口：${buildMeta.apiBase}` : "",
      ].filter(Boolean);
      wx.showModal({
        title: "体验版构建信息",
        content: lines.join("\n"),
        showCancel: false,
        confirmText: "知道了",
      });
    },
  },
});
