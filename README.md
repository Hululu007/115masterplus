<div align="center">

<p><img src="./docs/assets/app-icon.png" alt="115master fusion+ 海报墙影视库油猴脚本图标" width="120" /></p>

<h1>115master fusion+</h1>

<p>
  <strong>115 网盘影院级海报墙与全能增强油猴脚本（Tampermonkey Userscript）</strong><br />
  <sub>真影视库 · 多源自动刮削（JavBus / AVBASE / TMDB / 豆瓣）· 演员图片墙 · 全局超级搜索 · 去重清理 · 自定义片单与物理栏目 · MASTER 播放器出入点打点与云同步</sub>
</p>

[![GitHub Stars](https://img.shields.io/github/stars/amasun/115master?style=flat&logo=github)](https://github.com/amasun/115master/stargazers)
[![GitHub Release](https://img.shields.io/github/v/release/amasun/115master?include_prereleases&logo=github)](https://github.com/amasun/115master/releases)
[![GitHub Downloads](https://img.shields.io/github/downloads/amasun/115master/115master-fusion.user.js?logo=github)](https://github.com/amasun/115master/releases)
[![累计激活](https://img.shields.io/endpoint?url=https%3A%2F%2F115masterfusion-tmdb-img.xyzpark.com%2Freleases%2Fbadge%2Ftotal.json)](https://github.com/amasun/115master/releases)
[![7日活跃](https://img.shields.io/endpoint?url=https%3A%2F%2F115masterfusion-tmdb-img.xyzpark.com%2Freleases%2Fbadge%2Factive7d.json)](https://github.com/amasun/115master/releases)
[![产品说明书 Wiki](https://img.shields.io/badge/Docs-产品说明书_Wiki-2563eb?logo=gitbook&logoColor=white)](https://amasun.github.io/115master/)
[![爱发电赞助](https://img.shields.io/badge/爱发电-赞助支持-946ce6?logo=lightning&logoColor=white)](https://ifdian.net/a/amasun)
[![License](https://img.shields.io/github/license/amasun/115master)](LICENSE)

</div>

---

**115master fusion+** 是基于 [daoran9/115master](https://github.com/daoran9/115master) `v2` 分支深度重构与持续迭代的个人增强版本，使用独立脚本名称与更新源，不会被上游覆盖。专为重度 115 网盘影迷打造**本地全量索引真影视库**、**多源元数据刮削**、**专业去重清理**与**影院级播放打点体验**。

- **在线产品说明书（Wiki）**：<https://amasun.github.io/115master/>
- **完整功能总览**：[docs/FEATURES.md](docs/FEATURES.md)
- **更新日志 / 下载安装包**：[GitHub Releases](https://github.com/amasun/115master/releases)

<p align="center">
  <img src="./docs/assets/social-preview.jpg" alt="115master fusion+ 115网盘影院级海报墙真影视库预览" width="100%" />
</p>

---

## 一键安装

```text
https://github.com/amasun/115master/releases/latest/download/115master-fusion.user.js
```

> **环境要求**：Tampermonkey `5.3.3+`，Chrome `130+` 或 115Browser `35+`（需开启扩展开发者模式）。
> **注意**：安装前请停用原版 `115Master`，两者不能同时运行。

---

## 界面预览（U3 影院 & 播放器打点）

<p align="center">
  <img src="./docs/assets/u3-cinema-preview.svg" alt="115master fusion+ U3 影院级海报墙影视库界面预览" width="100%" />
</p>

<p align="center">
  <img src="./docs/assets/player-markers-demo.svg" alt="115master fusion+ MASTER 播放器出入点打点与只播片段演示" width="100%" />
</p>

---

## 核心新增功能（相比原版 115master）

### 1. 影院级海报墙真影视库 & 交互增强
- **全盘增量扫描与极速索引**：本地持久化存储与目录树缓存，支持横版/竖版封面切换、紧凑/标准/宽松密度、多维筛选（来源、LTX/无码标记、星标、有打点、年份/题材/片商、最近入库等）及 URL 锚点刷新保留。
- **鼠标滑动框选 & 多段加选**：在影视库、演员墙、标签管理与去重清理页，支持直接**按住鼠标拖动框选**自动进入多选模式，按住 `Shift + 拖动` 支持多段累加选择，`Esc` 退出。
- **物理目录栏目 ⇄ 逻辑片单双向联动**：
  - 侧边栏下半栏「**新建栏目 / 片单**」同一入口可切换创建**物理目录栏目**（绑定 115 目录 + 专属刮削模式）或**逻辑片单**（不移动原文件、跨栏目混编收藏）。
  - 物理栏目支持一键「**存为片单**」（整栏或当前筛选结果）；逻辑片单支持**置顶到主栏目区**、作品自定义排序，以及一键「**整理到物理目录**」（多文件自动建独立子文件夹，可选同步创建为物理栏目）；海报墙右键/批量栏支持「**移到栏目目录**」。
- **影院浮窗播放器**：影视库点击播放默认拉起顶层影院浮窗，不打断当前筛选上下文（偏好设置中也可切回新标签页播放）。

### 2. 多源自动刮削 & 站外热评聚合
- **番号与院线双引擎**：自动识别并分流番号视频（`JavBus` / `AVBASE` / `JavDB` / `JavLibrary` / `MGStage` / `FANZA`）与院线电影/剧集（`TMDB` / `豆瓣`），支持自定义影视目录隔离与手动改绑番号。
- **站外热评聚合 & 自定义封面**：详情页并发聚合多源热门短评（去重、综合/高赞/最新排序与来源筛选）；支持多源切换封面/演员头像或上传本地图片自动压缩持久化。

### 3. 演员图片墙、个人资料与演员合并
- **独立演员墙与多源资料兜底**：按作品数与收藏权重聚合，支持男女演员筛选、性别手动标注、收藏置顶、演员备注名及 `JavBus → AVBASE → MINNANO-AV` 多源个人资料兜底。
- **曾用名合并与单演员去重**：框选或勾选多位演员一键合并为同一人（曾用名展示在资料侧栏与详情页，支持随时拆出），并支持针对单个演员快速发起重复影片清理。

### 4. 全局超级搜索（`Alt + K`）
- 在任意页面按下 `Alt + K` 唤醒全局超级搜索：即时检索已索引影片、番号、片名备注、演员/备注名、题材、文件夹与网盘文件。

### 5. 去重中心、广告视频清理与非垃圾白名单
- **多维度重复画质评分**：自动识别同番号/同作品多版本文件，按分辨率、编码（H.265/4K）、中字/LTX 与体积智能推荐保留最优版本。
- **疑似广告与垃圾视频过滤**：结合时长上限、体积上限与广告关键词自动识别清理，**文件体积上限同时作用于广告词匹配**减少误杀；支持将单个文件或整个文件夹永久加入**非垃圾白名单**。

### 6. MASTER 播放器出入点打点、只播片段与云同步
- **日常打点（入点）与出点区间**：播放时按 `B` 日常打点（同时作为入点，未设出点直接作为单打点可用），按 `N` 标记出点闭合区间；进度条实时渲染打点刻度、区间高亮与悬停预览，按 `,` / `.` 上下跳转。
- **只播放打点片段（Switch 开关）**：在播放器打点面板或作品详情页一键开启（不设快捷键）：单打点默认播放**打点位置 + 后 5 分钟**，出入点区间则**完整播放对应区间**，片段间自动无缝跳转。
- **轻量分段截图与一键清空**：本地时间分段截图以 `480px @ 0.75` WebP 轻量缓存，支持在偏好设置中开关与**一键清空历史**。

| 操作 | 默认快捷键 | 说明 |
|---|---|---|
| 日常打点（入点） | `B` | 在当前位置打点并作为入点（不设出点即单点可用） |
| 标记出点 | `N` | 标记区间终点，闭合最近入点 |
| 上一个 / 下一个打点 | `,` / `.` | 在打点之间快速前后跳转 |
| 只播放打点片段 | 无快捷键 | 通过播放器打点面板 Switch 开关或详情页开启/关闭 |
| 全局超级搜索 | `Alt + K` | 在任意界面呼出全局搜索面板 |
| 滑动框选 / 多段加选 | `拖动` / `Shift + 拖动` | 海报墙、演员墙、清理页快速多选 |

### 7. 跨设备复用：云端备注与 `.115bak` 备份

| 数据类型 | 同步 / 备份方式 | 跨设备复用说明 |
|---|---|---|
| **片名备注** | 写入 115 文件原生备注顶部 | 换设备装好脚本打开详情自动回填，115 官方端可直接查看 |
| **播放器打点（单点/出入点/备注）** | 以 `[115M:MARKERS:v1]...[/115M]` 无损附加至 115 文件备注 | 与片名备注、手写备注互不覆盖，换设备自动恢复并支持多版本合并 |
| **星标收藏 & 115 标签** | 115 官方原生云端字段 | 跟随 115 账号天然跨设备同步 |
| **本地索引、刮削缓存、片单、白名单、演员备注** | 偏好设置「缓存与数据同步」导出 `.115bak` | 单个二进制归档文件，在新设备一键安全合并导入 |

---

## 三个界面的编号

脚本在三个界面中协同工作：

| 编号 | 界面 | 说明 | 代码位置 |
|---|---|---|---|
| **U1** | 115 旧版 | 115 官方旧版网盘页面注入增强 | `apps/monkey/src/pages/home` |
| **U2** | 115 新版 | 115 官方新版网盘页面注入增强 | `apps/monkey/src/pages/official` |
| **U3** | 影院模式 | 独立影视库海报墙与文件管理界面 | `apps/monkey/src/app`、`apps/monkey/src/pages/library`、`apps/monkey/src/pages/drive` |

## 上游基础功能（概览）

- MASTER 文件管理器：列表/卡片视图、多选、搜索、移动、重命名、番号资料、演员头像
- MASTER 播放器：Ultra 原画、多画质、缩略图预览、外挂字幕搜索与挂载、播放列表、剧院/全屏/画中画、自定义快捷键
- 新版 115 页面接入：视频封面、番号资料、演员头像、播放入口、ED2K 链接生成

---

## 常见问题（FAQ）

<details>
<summary><strong>1. 安装了原版 115Master，可以直接装 115master fusion+ 吗？</strong></summary>
请先在 Tampermonkey 中停用或卸载原版 115Master，两者同时启用会产生页面注入冲突。本脚本使用独立名称与更新源，后续更新不会被原版覆盖。
</details>

<details>
<summary><strong>2. 院线电影/剧集和 AV 番号视频怎么分开管理？</strong></summary>
在侧边栏对「院线影视」右键或点击顶栏「配置院线目录」指定院线文件夹即可自动按 TMDB/豆瓣刮削；也可以在侧边栏下半栏「新建栏目 / 片单」绑定独立物理目录并单独设定刮削模式。
</details>

<details>
<summary><strong>3. 换电脑或重装浏览器后，打点和片单会丢失吗？</strong></summary>
开启「同步打点到 115 文件备注」后，打点与片名备注会直接保存在 115 云端文件备注中；自定义片单、演员合并/备注、非垃圾白名单和刮削缓存可在偏好设置导出 <code>.115bak</code> 单文件归档到新设备合并导入。
</details>

<details>
<summary><strong>4. 为什么部分正常小视频或片段被识别为疑似广告？</strong></summary>
可在「去重与清理」中调整时长与体积上限（体积上限同时约束广告词命中），也可直接在卡片右键或清理列表中将文件或整个文件夹加入「非垃圾白名单」，以后扫描不再列入清理。
</details>

---

## AI Skills 与自动化工具（MCP + 智能压片）

本仓库内置两套标准 Agent Skill（兼容 **Claude Code / Cursor / Codex / Antigravity / OpenCode** 等主流 AI 编程与自动化助手），可直接让 AI 接管网盘整理与 GPU 压片流水线：

### 为什么需要智能压片？

- **网盘空间被“虚胖片”白白吃满**：目前各类视频站普遍存在**码率过剩**（2 小时视频动辄 15–38 GB）、**Topaz AI 放大假 4K**（分辨率虚高但有效细节未增）、**去码二次重压膨胀**与老旧 `H.264 / AVI` 编码等问题。
- **2 小时正片 `2 – 5 GB` 已足够清晰**：借助 **HEVC 10-bit（`p010le` + `hvc1`）** 与 **Netflix VMAF 视觉无损校准**，在压掉 70%–90% 冗余体积的同时，保证成片与大码率原片肉眼观感一致、消除暗部色带。
- **两档封顶 CQ 选择 + 三重自动保护**：
  - **一级 `balanced`（封顶 `CQ 26` · VMAF 95–97 · 视觉无损）**：保留原分辨率，适合收藏、精看作品；**凡带有 115 星标、文字标签或播放器打点的影片，系统强制自动走一级保护**。
  - **二级 `compact`（封顶 `CQ 30` · VMAF 91–94 · 轻存档首选）**：4K 自动降为 1080P，干净片自动降码率、高动态片仍可冲向上限不糊屏，通常控制在 `5 GiB` 以内走免分片高速直传。
- **安全兜底与无感继承**：替换前先过 3 道 `ffprobe` 门禁，原片**仅移入 115 回收站（绝不永久删除）**，并自动迁移云端星标/标签；配合本地 `mcp-115` 桥接，115master 影视库同步时会自动继承**原入库排序（`mtime`）、自定义封面、手动番号绑定、片单与观看历史**。

<p align="center">
  <img src="./docs/assets/video-compressor-workflow.svg" alt="115 智能压片机制与 VMAF 两级工作流" width="100%" />
</p>

#### 院线蓝光实测对比（《X战警：天启》2016 BluRay 1080P · 143.9 分钟）

| 档位 | 编码与规格 | 片段实测码率 | **VMAF（均分 / P5）** | **全片估算体积（含音频）** | 相比原片节省 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **原片** | `H.264` 8-bit（`1920×800`） | `9.22 Mbps` | —（基准 `100`） | **`19.15 GB`**（原片实际） | — |
| **一级 `balanced`** | `HEVC 10-bit`（`4.5M / max 6.8M`） | `4.20 Mbps` | **`96.11` / `93.73`** | **`~4.72 – 5.06 GB`** | **省 ~74%（约 14.1 – 14.4 GB）** |
| **二级 `compact`** | `HEVC 10-bit`（`2.8M / max 4.2M`） | `2.76 Mbps` | **`93.74` / `88.15`** | **`~3.10 – 3.16 GB`** | **省 ~84%（约 16.0 GB）** |

> 15 秒实拍三框并列对比（**左：原片 `19.15 GB` ｜ 中：一级 `balanced` ~`4.9 GB` · VMAF `96.11` ｜ 右：二级 `compact` ~`3.1 GB` · VMAF `93.74`**）：

https://github.com/user-attachments/assets/c6f76147-b0c4-4b7b-ba8b-1959cd8be7b8

### 你应该怎么用？

1. **直接复用独立 Skill 包**：`.agents/skills/115-video-compressor/` 是**完全自包含的独立技能包**（内置 `presets.json` 阈值配置与零依赖 `scripts/*.mjs` 策略模块），支持 **Claude Code / Cursor / Codex / Antigravity / OpenCode** 等主流 AI 工具直接发现，也可单独复制该文件夹到任意设备的全局 Skills 目录（如 `~/.agents/skills/` 或 `~/.claude/skills/`）独立使用。
2. **准备本机或远端运行环境**：保证宿主机装有 `ffmpeg / ffprobe`（自动适配 NVIDIA NVENC / Apple VideoToolbox / QSV / CPU）并配置好 115 登录态即可（如需自动继承原入库排序，可在 115master 设置页开启「本地 MCP 桥接」）。
3. **直接用自然语言让 AI 按规范执行**：
   - 扫描筛选：`「按 115-video-compressor 规范筛选网盘高码率候选，并用远程 ffprobe 查是不是 AI 假 4K」`
   - 批量压制：`「把这几部按二级 CQ 30（4K 降 1080P）压制并安全替换，原片只进回收站」`
   - 样片评估：`「先抽 1 分钟片段做一级 CQ 26 和二级 CQ 30 的 VMAF 对比给我看」`

| Skill | 路径 | 核心能力 |
| :--- | :--- | :--- |
| **115 智能压片（独立 Skill 包）** | [`.agents/skills/115-video-compressor/`](.agents/skills/115-video-compressor/SKILL.md) | 硬件无关通用压片规范（内置 `presets.json` 与 `scripts/*.mjs`）：两级封顶 CQ（`CQ 26` / `CQ 30`）、三重保护、零下载 `ffprobe` 与假 4K 识别、VMAF 质检门禁、断点续传与原子安全替换 |
| **115 网盘 MCP（`mcp-115`）** | [`tools/mcp-115/skill/SKILL.md`](tools/mcp-115/skill/SKILL.md) | 结合 115master 刮削索引（演员/曾用名/番号）安全整理目录、去重清理（仅移入回收站），以及在设置页通过 `mcp115://` 协议一键拉起本机桥接服务 |

---

## 开发

```bash
pnpm install --frozen-lockfile
pnpm type-check
pnpm test
pnpm lint
```

> 本地开发仅执行校验与单测，userscript 产物（`apps/monkey/dist/115master-fusion.user.js`）由 GitHub Actions CI 在推送 `v2` 分支后自动构建并发布 Release。

## 贡献

原作者：[@cbingb666](https://github.com/cbingb666)  
Fusion 维护：[@daoran9](https://github.com/daoran9)  
本仓库维护：[@amasun](https://github.com/amasun)

参与开发请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 赞助支持

如果这个项目对你有帮助，欢迎通过爱发电支持持续维护与优化：

- 爱发电主页：<https://ifdian.net/a/amasun>

## Star History

<a href="https://www.star-history.com/#amasun/115master&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=amasun/115master&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=amasun/115master&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=amasun/115master&type=Date" />
  </picture>
</a>

## 许可

[MIT](LICENSE) 许可证。

## 免责声明

本软件仅供技术研究与学习，使用者须遵守当地法律法规及 115 服务条款，自行承担使用风险。
