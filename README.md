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

## 技能目录

技能按成熟度与用途分桶存放于 `skills/`，每个成熟技能目录内均包含面向 AI 的 `SKILL.md` 与面向使用者的 `README.md`：

- `skills/engineering/` — 成熟工程类技能（默认随插件分发）
- `skills/productivity/` — 成熟通用效率技能（默认随插件分发）
- `skills/in-progress/` — 孵化试用期技能（欢迎反馈，暂不进正式插件清单）
- `skills/deprecated/` — 已退役技能

### Engineering（工程）

- **[wechat-miniprogram-ci](./skills/engineering/wechat-miniprogram-ci/README.md)**（[SKILL.md](./skills/engineering/wechat-miniprogram-ci/SKILL.md)）：在 Linux / macOS 命令行无头编译部署微信小程序，**零侵入业务仓库**。自动安装持久化 `miniprogram-ci`、外部配置 `~/.config/wechat/deploy/<appid>.json`、通过 **`skill-ci-体验版`**（`robot: 1`）固定覆盖体验版免去反复扫码并在临时目录自动植入版本日期角标与热更新兜底，同时通过 **`skill-ci-正式版`**（`robot: 2`）双通道硬护栏保证正式提审零注入、零误发。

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
