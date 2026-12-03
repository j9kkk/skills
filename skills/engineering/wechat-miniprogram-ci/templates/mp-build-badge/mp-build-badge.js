// Stage-injected trial build stamp component (zero intrusion into business repo).
// Never included in release (production) builds; also double-guarded by envVersion !== "release".
var BUILD_META = /* __MP_CI_BUILD_META__ */ {
  isTrial: false,
  version: "",
  buildDate: "",
  buildTime: "",
  gitSha: "",
  apiBase: "",
  label: ""
};

function getEnvVersion() {
  try {
    var info = wx.getAccountInfoSync();
    return info && info.miniProgram && info.miniProgram.envVersion ? info.miniProgram.envVersion : "release";
  } catch (_) {
    return "release";
  }
}

Component({
  properties: {
    mode: {
      type: String,
      value: "corner"
    }
  },

  data: {
    visible: false,
    label: ""
  },

  lifetimes: {
    attached: function () {
      var env = getEnvVersion();
      var visible = env !== "release" && Boolean(BUILD_META && BUILD_META.isTrial && BUILD_META.version);
      if (!visible) return;
      var label = BUILD_META.label || ("体验版 v" + BUILD_META.version + (BUILD_META.buildDate ? " · " + BUILD_META.buildDate : ""));
      this.setData({ visible: true, label: label });
    }
  },

  methods: {
    onTap: function () {
      var self = this;
      var lines = [
        "版本：v" + BUILD_META.version,
        BUILD_META.buildTime ? "构建：" + BUILD_META.buildTime : "",
        BUILD_META.gitSha ? "提交：" + BUILD_META.gitSha : "",
        BUILD_META.apiBase ? "接口：" + BUILD_META.apiBase : ""
      ].filter(Boolean);
      wx.showModal({
        title: "体验版构建信息",
        content: lines.join("\n"),
        showCancel: true,
        cancelText: "暂时隐藏",
        confirmText: "知道了",
        success: function (res) {
          if (res && res.cancel) {
            self.setData({ visible: false });
          }
        }
      });
    }
  }
});
