# 决策 0002：外部 client 插件的分发/加载方式（D1b）

> 状态：**已决定**（选 B）
> 日期：2026-08-18
> 关联：[架构说明](../architecture.md)

## 背景

DSH 插件有两半，加载方式不对称：
- **host 半**（Node）：`dsh plugin add` 装进 profile 的 `node_modules`，loader 自动发现加载——对外部插件天然友好。
- **client 半**（浏览器 UI，Panel 所在）：需要被浏览器加载。此前疑点在于「是否必须改 DSH web bundle 才能让外部 client 插件进来」。

## 核实结论（源码）

1. **client 插件加载是运行时扫描，不是编译进 web bundle**。`packages/client/modules/src/index.ts` 的 `ClientModuleRegistry`（Node 半边）在 host 启动时**扫描所有已生效的 loader 条目**，对声明了 `dsh.client`（`platform:'web'`）的包：解析 `exports["./client"]` → 读已构建的 `lib/client.js` → 算 rev → 组成 `WebBootGraph` 注入 `index.html` 为 `window.__DSH_BOOT__`，并开路由 `/plugins/<id>/client.js` serve 该文件。
2. **loader 的 `baseUrl` 就是 profile 目录**（`packages/boot/app-boot/src/profile.ts`：*"The Loader's `baseUrl` is the profile directory"*），其 `node_modules` 由 pnpm 管理外部插件，另有 `$DSH_HOME/profiles/node_modules` 扁平 fallback（`healProfilesModuleFallback`）。所以外部包能通过普通 `require.resolve` 被解析。
3. 所谓「三处注册」（`tsconfig.client.json` references / web-app `cordis.patch.yml` 的 `dsh.client` 行 / web-app `package.json` 依赖）是 **DSH 仓库内部新增 client 包**的开发要求，**不适用于外部插件**。
4. **RPC 与生成器均为官方 npm 包**：`@deepseek-ai/dsh-typert-protocol`（`@Remote`/`TypertRemoteService`）与 `@deepseek-ai/dsh-typert-generator`（带 `./tsdown` tsdown 插件导出），代码生成挂在「包自己的 tsdown 构建」里。

## 决策

**选 B：外部 client 插件走运行时扫描加载，不改 DSH、不提 PR。**

硬要求（外部插件自满足）：
- `package.json` 声明 `dsh.client`（`platform:'web'`）+ `exports["./client"]` 指向**已构建**的 `lib/client.js`。
- `lib/client.js` 通过 `prepare` 构建脚本 / npm 预构建 / tarball 提供（client-modules 只 serve、不编译）。

## 实现结果

外部 bundle 已通过 package-mode Typert 生成器产出 host/remote 描述符，client 显式 `$mount`，根包在构建时组装 host/client 两面并通过打包契约检查。

## 被否选项

- **A（改 DSH web bundle 三处注册）**：需 fork/定制 DSH，违背「给更多人用原版 DSH」的目标。
- **C（自serve 网页面板降级）**：不必再作为首选，因 B 已可行；仅在 S1 意外受阻时作为降级后备。
