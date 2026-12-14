# 发布流程

这个仓库只发一个东西：`@kurumi1ksllq/desktop-stack`（`docs/` + `db/` + `scripts/`，见
`package.json` 的 `files`）。迁移到 `@lens/core` 之后仓库里**已经没有 CSS 文件和示例页**——
玻璃材质与控件由 `@lens/core` / `@lens/react` 提供，本仓库只留选型文档与自测脚本。
发布出过一次问题，所以把流程写下来。

## 出过什么问题

> 具体提交号与 tag 属于上游包的历史记录，本仓库的历史已压缩成一个初始提交、`git tag` 为空，
> 因此下面只留事故形状，不引用不可查的 sha（`npm run release-check` 现在也会打印「仓库还没有任何 tag」）。

曾经发生过这样一串：

```
<提交 A>  (tag: vX.Y.1)   fix: 暗色文字对比度 … (#2)
<提交 B>                  fix: verify.mjs 在安装后的包里误报 (#4)   ← package.json 仍是 X.Y.1
<提交 C>  (tag: vX.Y.2)   chore: X.Y.1 -> X.Y.2（X.Y.1 tag 之后又合了 PR #4，版本号跟上）
```

`vX.Y.1` 的 tag 打在提交 A，之后 PR #4 又合进了同一份 `package.json` 版本号——
**同一个版本号对应了两棵树**。当时是靠提交 C 的说明人工发现并补 bump 的。

规则很简单，但需要有人执行：**打过 tag 的版本号，不能再有新提交**。

## 流程

1. **PR 合入 main**，CI 绿。`verify` job 在 Node 22 / 24 上各跑三步：
   `test:db`（迁移器 + `db.ts` 自测）/ `selftest:release` / `selftest:cleanup`。

   > push 到 main 时另有一个 `release-gate` job 跑 `release-check`。它**不在 PR 里跑**：
   > 该脚本要求「分支是 main 且工作区干净」，PR 检出的是 detached HEAD，
   > 硬接进去只会得到一个永远红的步骤。
   >
   > `check:ps` 目前**没有**接进 CI —— `scripts/` 下已无 `.ps1`，它只会走「跳过」分支。
2. **在一个专门的 chore 提交里 bump `package.json` 的 `version`**
   - 只改文档/脚本 → patch（1.1.0 → 1.1.1）
   - 改了样式行为或新增脚本 → minor（1.0.4 → 1.1.0）
   - 改了类名/变量名/导出路径 → major
3. **打 tag 前跑检查**

   ```powershell
   node scripts/release-check.mjs
   # 期望：[release] OK — vX.Y.Z 可以发布
   ```

   > **浅克隆要先拉 tag。** 这条检查里有两项依赖 tag（「版本号不小于最近 tag」
   > 「每个 tag 指向的提交版本号与 tag 名一致」）。如果本地是浅克隆或从没 fetch 过 tag，
   > 它们会**静默空转**——输出里只会出现「仓库还没有任何 tag」，看着像通过，其实没验。
   > 先跑一次 `git fetch --tags` 再执行本脚本，看到「最近 tag：vX.Y.Z / 核对了 N 个 tag 的版本号」
   > 才算这两项真的生效。

   这个脚本自己的判据也要能红（临时 git 仓库里造场景，不动本仓库）：

   ```powershell
   node scripts/release-check.selftest.mjs   # 9 个场景：7 个 git 场景 + 临时目录不泄漏 + 静态契约（scripts/ 无 shell 执行面）
   node scripts/release-check.selftest.check.mjs   # 崩溃路径的清理验收（3 条判据）
   ```

4. **打 tag 并推送**

   ```powershell
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

5. **发布到 npm**（如果这次要发）

   ```powershell
   pnpm publish --access public
   ```

   > 本仓库零依赖：`pnpm run` 会在根目录生成一份不含任何锁定信息的 `pnpm-lock.yaml`
   > （内容只有 `importers: .: {}`）。它已在 `.gitignore` —— 提交它只会让 release-check
   > 因「工作区不干净」误报红。开始声明 dependencies 时再删掉那行忽略、认真提交 lockfile。

   > 目前这个包**还没有发布到 npm**（registry 上是 404）。所以 README 里的相对图片路径
   > 问题暂时观察不到，但一旦发布就会暴露 —— 这也是 README 封面图改用绝对 URL 的原因（#14）。

## `release-check.mjs` 查什么

| 检查 | 为什么 |
|---|---|
| 当前分支是 `main` | tag 只应该在 main 上打 |
| 工作区干净 | 否则 tag 指向的内容和代码不一致 |
| 若 `v<version>` 已存在，它必须正好指向 HEAD | 这就是上面那次事故的直接检测：版本号发布过之后又合了提交 |
| 版本号不小于最近 tag | 防止忘记 bump |
| 每个 tag 指向的提交里 `version` 与 tag 名一致 | 防止 tag 和内容对不上 |

## 不做的事

- 不引入 changesets。这个仓库没有依赖（`pnpm` 生成的空 lockfile 已忽略）、一次发布只涉及一个文件，
  上 changesets 的收益抵不过多一套工具链的成本。如果以后开始拆多包，再考虑。
- 不自动打 tag。发布是人的动作，脚本只负责在动手前把不自洽的状态拦下来。
