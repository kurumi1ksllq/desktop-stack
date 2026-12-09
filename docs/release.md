# 发布流程

这个仓库只发一个东西：`@kurumi1ksllq/desktop-stack`（一个 CSS 文件 + 示例页 + 文档）。
发布出过一次问题，所以把流程写下来。

## 出过什么问题

```
b2ca7a1  (tag: v1.0.1) 18:28:38  fix: 暗色文字对比度 … (#2)
f493330                 19:13:21  fix: verify.mjs 在安装后的包里误报 (#4)   ← package.json 仍是 1.0.1
8bf5f78  (tag: v1.0.2)            chore: 1.0.1 -> 1.0.2（1.0.1 tag 之后又合了 PR #4，版本号跟上）
```

`v1.0.1` 的 tag 打在 `b2ca7a1`，之后 PR #4 又合进了同一份 `package.json` 版本号——
**同一个版本号对应了两棵树**。当时是靠 `8bf5f78` 的提交说明人工发现并补 bump 的。

规则很简单，但需要有人执行：**打过 tag 的版本号，不能再有新提交**。

## 流程

1. **PR 合入 main**，CI 绿（`verify` + `render` **两个 job**；
   `verify` job 里依次跑 `verify` / `selftest` / `selftest:release` / `pack:check` 四步）
2. **在一个专门的 chore 提交里 bump `package.json` 的 `version`**
   - 只改文档/脚本 → patch（1.1.0 → 1.1.1）
   - 改了样式行为或新增脚本 → minor（1.0.4 → 1.1.0）
   - 改了类名/变量名/导出路径 → major
3. **打 tag 前跑检查**

   ```powershell
   node scripts/release-check.mjs
   # 期望：[release] OK — vX.Y.Z 可以发布
   node scripts/pack-check.mjs
   # 期望：[pack] OK — tarball 内容与 package.json 的 scripts 自洽
   ```

   两个脚本自己的判据也要能红：

   ```powershell
   node scripts/verify.selftest.mjs          # 27 条规则逐条注入
   node scripts/release-check.selftest.mjs   # 7 个 git 场景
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

- 不引入 changesets。这个仓库没有依赖、没有 lockfile、一次发布只涉及一个文件，
  上 changesets 的收益抵不过多一套工具链的成本。如果以后开始拆多包，再考虑。
- 不自动打 tag。发布是人的动作，脚本只负责在动手前把不自洽的状态拦下来。
