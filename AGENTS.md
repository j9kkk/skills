# Repository Conventions (`j9kkk/skills`)

## 1. 目录分桶规则

所有技能位于 `skills/<bucket>/<skill-name>/`：

- `engineering/`：已验证稳定的工程类技能（**promoted**，随插件分发）
- `productivity/`：已验证稳定的通用效率技能（**promoted**，随插件分发）
- `in-progress/`：孵化试用期技能（可软链本地试用，**不加入** `.claude-plugin/plugin.json`）
- `deprecated/`：退役归档目录（不软链、不分发）

## 2. 新增或推广技能时的必做清单

将技能放进 `engineering/` 或 `productivity/` 时，必须同步更新 4 处：

1. `skills/<bucket>/<skill-name>/SKILL.md`：包含合法 YAML frontmatter（`name` 与目录名一致，`description` 简洁明确，含 `: ` 的字符串必须加双引号），面向 AI Agent 执行。
2. `skills/<bucket>/<skill-name>/README.md`：面向终端人类用户的使用说明（安装后怎么用、真实对话示例、常见问题、验收标准）。
3. `.claude-plugin/plugin.json`：把 `./skills/<bucket>/<skill-name>` 加入 `skills` 数组。
4. 根目录 `README.md` 与 `skills/<bucket>/README.md`：补上带 `README.md` 与 `SKILL.md` 链接的条目（根 README 不堆砌单个技能的详细用法）。

## 3. 开源可移植性红线

- 禁止写入任何个人主机绝对路径、真实 AppID / Secret / 私钥内容或私有内网域名（统一使用 `wx1234567890abcdef`、`https://test-api.example.com` 等占位符）。
- 技能随附脚本优先使用 Node.js 内置模块与 POSIX/Bash，避免要求用户先在技能仓库里安装一堆依赖。
- `SKILL.md` 保持跨 Agent 通用，不写死某一款 Agent 的私有工具名。

## 4. 提交前必跑检查

```bash
npm run check
npm run check-plugin-version
```

本地同步软链到 Agent 目录：

```bash
bash scripts/link-skills.sh --all   # 或 --hermes / --claude / --agents
```
