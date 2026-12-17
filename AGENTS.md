# AGENTS.md

## Quick Start

```bash
pnpm install              # Node >= 20.12, pnpm 9.x
pnpm dev                  # turbo 并行启动所有 packages 的 dev
pnpm build                # 仅 CI 使用；本地禁止执行（不要在本地构建 *.user.js 产物）
pnpm push                 # 事务：rebase 同步并推送当前分支，由 GitHub Actions 自动构建（支持 --build / --release / --allow-dirty / git push 参数）
pnpm ship                 # 一键事务：自动暂存提交（支持 -m "msg"）、rebase 并推送 v2（默认跳过本地构建，交由 CI 自动构建）
pnpm type-check           # vue-tsc / tsc --noEmit (全包)
pnpm test                 # vitest run (全包)
pnpm lint                 # eslint
pnpm lint:fix             # eslint --fix
pnpm lint:inspector       # @eslint/config-inspector (调试规则冲突)
pnpm analyze              # bundle 分析 (rollup-plugin-visualizer)
pnpm storybook            # 并行启动 UI Foundation (6006) 与 Monkey 集成 Storybook (6007)
pnpm storybook:ui         # 仅启动 UI Foundation Storybook
pnpm storybook:monkey     # 仅启动 Monkey 集成 Storybook
pnpm build-storybook      # 构建两套静态 Storybook
pnpm test:visual          # 视觉回归：Storybook × 双主题截图
pnpm test:visual:update   # 更新当前平台视觉基线（写共享基线，须串行）
pnpm test:e2e             # 业务 E2E：离线 harness (含 userscript 构建)
pnpm test:e2e:run         # E2E 跳过构建 (纯跑全量；分片/过滤用法见下方说明)
pnpm verify               # 总闸门：type-check && test && test:e2e && build-storybook && test:visual
pnpm changeset            # 新建 changeset (仅用户执行)
pnpm clean:cache          # 清理 Turbo / Vite / Rollup / TypeScript 构建缓存
pnpm clean                # 清理所有 dist、构建缓存及根目录 node_modules
```

> **Pre-commit hook**：`simple-git-hooks` 在每次 `git commit` 前自动跑 `pnpm type-check && pnpm lint && pnpm lint:fix`。
>
> **E2E 分片/过滤**：`pnpm test:e2e` 含构建（共享产物，不可并行）；跳过构建用 `pnpm --filter @115master/monkey test:e2e:run`——分片追加 `--shard=i/n`，按目录过滤追加 `specs/<子目录>`（参数直接追加在脚本名后，不能加 `--` 分隔符，否则被 Playwright 吞掉跑全量；根 `pnpm test:e2e:run` 不转发参数，仅纯跑全量）。验证平台与并行规约详见 `docs/agents/verification.md`。

## Monorepo 拓扑

```sh
apps/
└── monkey                # Vue 3 + Vite + vite-plugin-monkey

packages/
├── shared                # 基础设施（被 drive115 / subtitle-source / monkey 消费）
├── drive115              # 115 API 门面（依赖 shared, utils）
├── subtitle-source       # 字幕来源（依赖 shared, utils）
├── ui                    # 应用无关 UI Foundation
├── utils                 # 通用工具函数
├── tsconfig              # 共享 tsconfig
└── eslint-config         # 共享 eslint 配置

依赖方向（仅向下游）：
monkey → ui, drive115, subtitle-source, shared, utils
drive115 / subtitle-source → shared, utils
```

## Code Style Guide

**编码时必须查看**
@.agents/STYLE_GUIDE.md

## Git

- 默认保持线性历史：合并走 fast-forward / rebase，不产生 merge commit，除非用户明确要求。
- **本地永远不要构建产物 `user.js`**：禁止在本地执行 `pnpm build`、`pnpm --filter @115master/monkey build`、`pnpm push --build` 或任何会生成 `apps/monkey/dist/*.user.js` / `*.meta.js` 的构建命令；userscript 产物统一交由 GitHub Actions CI 自动构建。本地代码校验仅使用 `pnpm type-check`、`pnpm test`、`pnpm lint`。
- **轻量化惰性测试规约**：
  - 纯 UI / 样式 / 文案 / 局部小改动默认**不跑本地单测**；仅在修改核心算法、数据结构或已有单测覆盖的契约逻辑时，按需只跑**直接受影响的单个测试文件**（如 `pnpm --filter @115master/monkey exec vitest run <目标测试文件>`），开发过程**不跑全量 `pnpm test`、`pnpm type-check`、`pnpm lint`**。
  - 用户要求提交/推送时，**不跑本地全量 `pnpm test`**，直接执行 `pnpm ship -m "<提交说明>"`（交由 pre-commit 钩子统一检查 `type-check + lint`，全量单测交由 GitHub Actions CI 异步兜底）；仅当用户明确要求或排查 CI 失败时，才在本地执行全量 `pnpm test`。
- **推送与 CI 自动构建**：所有推送统一使用 `pnpm push` / `pnpm ship`（`scripts/push-and-build.mjs`），单条命令内先自动 `git pull --rebase` 同步远端提交（含 CI 回写的版本提交），再直接推送远端，由 GitHub Actions 自动完成构建与发版。
- **v2 自动发版**：`.github/workflows/release.yml` 已监听 `v2` 分支的业务代码推送（`apps/monkey/**`、`packages/**`、`pnpm-lock.yaml`，排除纯文档与 Story）；当 `v2` 收到新代码推送且当前 `v<version>` tag 已存在时，CI 会自动递增 patch 版本号、构建并发布新 GitHub Release（附带最新 `115master-fusion.{user,meta}.js`）。日常开发走 `pnpm push` 推送到 `v2` 即可自动出新版；如需手动触发可追加 `--release`。
- **按用户指令手动推送**：每次功能/修复改动完成并做完本地验证即可，**不要自动执行 `pnpm push` 或 `pnpm ship`**；仅当用户明确要求推送、提交或发版时，再执行 `pnpm ship -m "<提交说明>"` 完成暂存提交、rebase 并推送到 `v2`（交由 GitHub Actions 自动构建）。

## Packages

### @packages/shared

简介：跨应用共享基础设施层——错误类型（InfraError）、缓存系统（CacheCore、MetaStore、QuotaManager）、日志（Logger）、HTTP请求抽象（IRequest、FetchRequest）。
指令：@packages/shared/AGENTS.md

### @packages/ui

简介：应用无关 UI Foundation，拥有公共 Theme、Design Token、Glass、核心组件、Dialog 服务与基础 Storybook。
上下文：@packages/ui/CONTEXT.md

### @packages/drive115

简介：115网盘API客户端，封装所有115 API调用（文件、视频、离线、用户、图片等）及加密逻辑，通过Drive115门面类统一暴露。
指令：@packages/drive115/AGENTS.md

### @packages/utils

简介：提供跨应用共享的通用工具函数（数组、字符串、数字、Promise、格式化、时间、文件等）。
指令：@packages/utils/AGENTS.md

### @packages/subtitle-source

简介：字幕来源客户端，对接各字幕网站（thunder射手网、subtitlecat等），提供统一字幕搜索与下载接口。
指令：@packages/subtitle-source/AGENTS.md

### @packages/tsconfig

简介：共享TypeScript配置（base.json、node.json、vue-app.json），各包通过extends引用。
指令：@packages/tsconfig/AGENTS.md

### @packages/eslint-config

简介：共享ESLint配置，基于@antfu/eslint-config，集成tailwindcss与格式化插件。
指令：@packages/eslint-config/AGENTS.md

---

## Apps

### @apps/monkey

简介：115网盘用户脚本（Tampermonkey），基于 Vue 3 + Vite + vite-plugin-monkey 构建。

技术栈：Vue 3.5 + Vite 6 + Tailwind CSS v4 + daisyUI v5 + Pinia 3 + vue-router 4；视频播放 `@libmedia/avplayer` + `hls.js` + `m3u8-parser`；图标 `@iconify/vue`。
指令：@apps/monkey/AGENTS.md

## Agent skills

### Issue tracker

Issues 以 markdown 文件形式存放在 `.scratch/<feature>/` 下。详见 `docs/agents/issue-tracker.md`。

### Triage labels

默认五标签（needs-triage / needs-info / ready-for-agent / ready-for-human / wontfix），以 `Status:` 行记录在 issue 文件中。详见 `docs/agents/triage-labels.md`。

### Domain docs

Multi-context —— 根目录 `CONTEXT-MAP.md` 指向各 package/app 的 `CONTEXT.md`。详见 `docs/agents/domain.md`。

### Verification

离线验证平台（单测/Storybook、业务 E2E、静态 Storybook 构建）的命令、并行 agent 规约与扩展指南。详见 `docs/agents/verification.md`。

### Component Stories

组件 Story 的所有权、分类、Args/Controls、fixture、可访问性与显式 `.test()` 规范。详见 `docs/agents/component-stories.md`。

### Video Compressor

115 网盘两级封顶 CQ 压片原则、门限、VMAF 质检与原子安全替换规范（独立可移植 Skill 包），详见 `.agents/skills/115-video-compressor/SKILL.md`（包内自带 `presets.json` 与 `scripts/*.mjs`；仓库工程实现位于 `tools/video-compressor/`）。

### Feature Catalog & Product Manual（主要功能总览与产品说明书定期维护）

- 插件全部核心功能总览维护在 `@docs/FEATURES.md`（第一部分为继承自 `115master` 与 `fusion` 的基础功能，第二部分为本新版 `115 master fusion+` 新增的大功能模块），用户向 Wiki 说明书维护在 `@docs/PRODUCT_MANUAL.md`。
- **强制规则**：每次新增主要功能模块、独立页面/面板、新数据源/同步机制、筛选/排序维度或新增用户可见设置项时，**必须在提交前同步更新 `docs/FEATURES.md` 第二部分与 `docs/PRODUCT_MANUAL.md` 对应章节**；纯 bugfix、内部重构或样式微调无需记录。详见 `docs/agents/feature-catalog.md`。
