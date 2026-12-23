# 贡献指南

## 开发环境

- Node.js `>= 22.13`（本地验证使用 Node 24；CI 使用 Node 22）
- 无需 `npm install`：项目无运行时依赖，也无 devDependencies
- 运行环境：OpenCode CLI / Desktop `v2.6.7`（Desktop 插件契约 `1.22`）

## 常用命令

```bash
npm test                  # 离线测试（offline + sync + gui）
npm run build:prompt      # 从 upstream/prompts/*.md 重建 runtime/default-prompt.js
npm run verify:package    # 清单、导出、清洁室、打包文件检查
npm pack --dry-run        # 检查 npm 发布内容
```

## 代码结构

- `src/`：Server 插件（入口 `src/index.js`；核心 `plugin.js` / `injector.js` / `state.js`）
- `gui/`：Desktop GUI（CommonJS `init.js`、`plugin.toml`、locales）
- `scripts/`：上游同步、提示词构建、版本 bump、打包校验
- `test/`：离线测试（`test/no-network.mjs` 阻断网络）；fixture 在 `test/fixtures/`
- `runtime/default-prompt.js`、`prompt-manifest.json`、`upstream-manifest.json`：同步生成产物，不手工改正文

## Clean-room 与署名

- 提示词资产来自 `kingcharleslzy-ai/dsh-purge`（MIT；原作者小杨 / YuJunZhiXue），保留
  `LICENSE`、`NOTICE.md`、`CONTRIBUTORS.md` 与 `docs/upstream/`
- 不引入其他第三方插件代码、文件名、注释或文案；`scripts/verify-package.mjs` 会扫描禁用名称
- 修改上游同步相关内容时同步更新 §上游 manifest 的资产哈希与 `docs/upstream/`

## 变更要求

1. Bug 修复请附回归测试（离线优先；不要依赖网络或真实模型 provider）
2. 行为/契约变更同步更新 `docs/SPEC.md`、`docs/COMMANDS.md`、`docs/CONFIGURATION.md`、`docs/CHANGELOG.md`
3. 新增 GUI/状态/诊断字段时同步 schema、i18n（`gui/locales/{zh,en}.json` 键集合一致）和测试
4. 不提交 `node_modules/`、`*.tgz`、临时状态、token 或本机敏感路径
5. 提交信息使用清晰前缀（`feat:` / `fix:` / `test:` / `docs:` / `chore(sync):`）

## 发布流程（维护者）

- 版本独立于上游；bump 使用 `node scripts/bump-version.mjs --part minor|patch|major`，
  会同步 `package.json` 与 `gui/plugin.toml`
- 发布顺序：测试/校验通过 → `git tag vX.Y.Z` + GitHub Release → 用 tag 做干净安装回归 → **最后**
  `npm publish --access public --registry https://registry.npmjs.org/`
- npm 认证使用本地 `npm login` 或 GitHub secret `NPM_TOKEN`；绝不把 token 写入仓库

## Pull Request 检查

- [ ] `npm test` 全通过
- [ ] `npm run verify:package` OK
- [ ] `npm pack --dry-run` 不包含内部文档/测试/token
- [ ] GUI 改动已在 Desktop 上重新批准并人工验证徽标与 Toast
- [ ] 同步/上游改动已检查 manifest 哈希与提示词完整性
