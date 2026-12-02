# j9kkk/skills

Reusable AI agent skills for real-world engineering workflows — built for Claude Code, Codex, Cursor, Gemini CLI, Hermes Agent, and any Agent Skills-compatible harness.

面向真实工程场景的可复用 AI Agent 技能库，支持多平台即装即用、持续演进。

---

## 快速安装（30 秒接入）

<details>
<summary><strong>通用安装（skills.sh，支持 Cursor / Windsurf / OpenCode / Claude Code 等）</strong></summary>

```bash
npx skills@latest add j9kkk/skills
```

更新技能：

```bash
npx skills@latest update
```

</details>

<details>
<summary><strong>Claude Code（插件自动更新）</strong></summary>

```bash
claude plugin marketplace add j9kkk/skills
claude plugin install j9kkk-skills@j9kkk
```

</details>

<details>
<summary><strong>Codex / GitHub Copilot CLI</strong></summary>

```bash
codex plugin marketplace add j9kkk/skills
codex plugin add j9kkk-skills@j9kkk
```

</details>

<details>
<summary><strong>Hermes Agent / 本地开发软链（git pull 即更新）</strong></summary>

```bash
git clone https://github.com/j9kkk/skills.git
cd skills
bash scripts/link-skills.sh --hermes   # 或 --claude / --agents / --all
```

</details>

---

## 安装后怎么用（真实对话示例）

安装完成后无需记忆命令行，在你的 AI 编程工具里直接用自然语言触发即可。以 `wechat-miniprogram-ci` 为例：

| 你想做的事 | 直接对 AI 说 | AI 会自动完成 |
| --- | --- | --- |
| **首次接入新小程序** | 「把这个小程序接入 Linux 自动部署，我不想每次开微信开发者工具扫码了」 | 自动装 `miniprogram-ci`、识别框架/AppID、查出本机直连公网 IP、引导配密钥与白名单并推首版体验版 |
| **改完代码手机验收** | 「把首页卡片样式改好后，推一版体验版我手机看看」 | 自动跑单测、探活测试后端、通过 **`skill-ci-体验版`** 覆盖上传并回报构建版本号，手机重开即验免扫码 |
| **正式版提审发版** | 「体验版没问题了，帮我打 `1.2.0` 正式版上传提审」 | 校验 Git 干净与生产域名护栏、自动隐藏体验角标，通过 **`skill-ci-正式版`** 独立上传，不覆盖体验版 |
| **临时发预览码 / 排障** | 「帮我出个临时预览码」或「上传报错了帮我用 doctor 查一下」 | 生成 25 分钟预览二维码，或自动诊断 IP 白名单、密钥权限与测试后端连通性 |

更多端到端对话示范与步骤见 [wechat-miniprogram-ci 上手指南](./docs/engineering/wechat-miniprogram-ci.md)。

---

## 技能目录

技能按成熟度与用途分桶存放于 `skills/`：

- `skills/engineering/` — 成熟工程类技能（默认随插件分发）
- `skills/productivity/` — 成熟通用效率技能（默认随插件分发）
- `skills/in-progress/` — 孵化试用期技能（欢迎反馈，暂不进正式插件清单）
- `skills/deprecated/` — 已退役技能

### Engineering（工程）

- **[wechat-miniprogram-ci](./skills/engineering/wechat-miniprogram-ci/SKILL.md)**（[上手指南](./docs/engineering/wechat-miniprogram-ci.md)）：在 Linux / macOS 命令行无头编译部署微信小程序。自动安装持久化 `miniprogram-ci`、交互引导配置 AppID/密钥/白名单、通过 **`skill-ci-体验版`**（`robot: 1`）固定覆盖体验版免去反复扫码、自动植入体验版版本号与构建日期，并通过 **`skill-ci-正式版`**（`robot: 2`）双通道硬护栏保证正式提审零误发。

### Productivity（效率）

_持续补充中，见 [skills/productivity/README.md](./skills/productivity/README.md)。_

---

## 参与与校验

仓库自带零外部依赖的校验脚本，每次新增或修改技能后运行：

```bash
npm run check
npm run check-plugin-version
```

维护规范见 [AGENTS.md](./AGENTS.md)。

## License

[MIT](./LICENSE)
