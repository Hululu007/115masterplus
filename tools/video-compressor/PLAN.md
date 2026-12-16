# 实施计划与接口设计（PLAN）

## 统一压制目标

- **目标容器与编码**：`MP4 + H.265 (HEVC 10-bit, hvc1) + AAC`（带 `-movflags +faststart`）
- **预设与筛选阈值**：统一读取 [`presets.json`](./presets.json)（RTX 4090 `hevc_nvenc` 主力 / Mac mini M4 `hevc_videotoolbox` 挂机）

---

## Phase 1：全自动上下行 + 本机 FFmpeg CLI（MVP）

### 目标

用最小复杂度跑通「预检筛选 → 自动下载 → 硬压 → 三关校验 → 分片回传 → 安全替换」全自动闭环。

### 模块拆分

1. **插件端（后续按需接入）**：
   - 在「去重与清理」增加大文件筛选（如按单小时体积或总大小筛选）；
   - 支持勾选导出 `compress-tasks.json` 任务清单。
2. **全自动上下行（直接复用 `packages/drive115`）**：
   - **取链与删除**：复用 `drive115.file` 的直链获取接口与移入回收站接口；
   - **大文件分片回传**：复用 `UploadApiClient` + `MultipartUpload`（已实现 115 STS 凭证 → OSS 分片上传 → `resumeupload` 断点续传协议）；
   - **Node.js 端薄适配**：`Drive115` 基于 `IRequest` 依赖注入，只需在 CLI 中补充：
     - 带本地 `.env` `Cookie` 与固定 `User-Agent` 的 `IRequest`（`fetch`）适配器；
     - 实现 `FileSource` 接口的 ~30 行 `fs` 本地文件流适配器；
   - **下载器**：拿到直链后携带**完全一致的 `User-Agent` 与 `Cookie`** 交给 `aria2c` 或 Node 流式下载（支持断点续传）。
3. **三段异步流水线与并发节流**：
   - **下载队列**：**单并发 + 适当请求间隔**，避免同时拉取多条 115 直链触发风控/验证码；
   - **压制队列**：依据所选预设的 `concurrency` 控制——RTX 4090 默认 **2 并发**（吃满双 NVENC），Mac mini M4 默认 **1 并发**；
   - **上传队列**：**单文件分片断点续传**，实现“边下下一部、边压当前部、边传上一部”。
4. **两层码率 + 清晰度预检与压后三关校验**：
   - **第一层：全盘秒级粗筛（0 额外请求、0 风控）**
     - 直接利用 115 文件列表与本地影视库索引自带的 `size`、`duration`（`play_long`）与 `vdi`（`1=480P / 2=720P / 3=1080P / 4=4K / 5=原画`）；
     - 计算平均总码率：`avgMbps = (size * 8) / (duration * 1e6)`，按 `presets.json` 中 `filter.tiers` 对应清晰度档位筛选（跳过时长 `< minDurationSec` 的短片及低于 `encodeAboveMbps` 的正常码率视频）。
   - **第二层：候选片零下载精准探测（远程 HTTP Range `ffprobe`）**
     - 仅对第一层命中的候选视频取直链，携带**完全一致的 `Cookie` 与 `User-Agent`** 执行远程 `ffprobe`（单并发节流 `remoteProbeThrottleMs = 1500ms`，仅读取头部 metadata，不下载整片）；
     - 精确获取编码格式（`codec_name`）、宽高（`width × height`）、帧率与视频流实际码率，再按规则决策：
       - `alwaysEncodeCodecs`（`mpeg2video` / `vc1` / `mpeg4` / `wmv1` / `wmv2` / `wmv3`）→ 强制压制；
       - 已是 `hevc` 且码率低于对应清晰度 `skipHevcBelowMbps` → 直接标记 `skipped` 不进入下载队列；
       - 其余高码率视频（大于对应清晰度 `encodeAboveMbps`）→ 进入下载与硬压队列。
   - **压后三关校验**：
     1. 输出文件通过 `ffprobe` 校验，含合法视频流（`hevc` / `hvc1`）与音频流（`aac`）；
     2. 输出时长与原视频时长差值 `<= 5s`；
     3. **收益门禁**：新文件体积 `< 原文件体积 × 0.75`（至少节省 25% 空间），否则放弃替换并标记 `skipped`。
5. **断点续跑与默认安全策略**：
   - 状态持久化至 `state.json`（位于外部临时目录），支持中断续跑；
   - 默认启用 `--keep-original`（**只传不删**，回传为 `原名.[HEVC].mp4`）；仅在显式指定 `--trash-original` 且校验通过后，才将原文件移入 115 回收站并迁移元数据。

---

## Phase 2：本机轻量 Helper 服务

### 目标

让插件页面内可直接一键入队、实时查看进度并自动闭环替换。

### 通信流程

1. 插件 → Helper：`POST http://127.0.0.1:<port>/jobs`（提交下载直链、目标 `cid`、预设名与元信息）；
2. 插件 ← Helper：`GET /jobs` 或 SSE 实时推送状态（`queued` / `downloading` / `encoding` / `verifying` / `uploading` / `completed` / `skipped` / `failed`）；
3. 上传完成后回调：插件将原文件移入 115 回收站，迁移打点/星标/标签，并刷新本地索引。

---

## 任务清单 JSON Schema（草案）

```json
{
  "version": 1,
  "preset": "hevc-nvenc-balanced",
  "createdAt": "2026-12-14T02:30:00+08:00",
  "tasks": [
    {
      "fid": "1234567890",
      "pickCode": "abcdef123456",
      "cid": "9876543210",
      "name": "EXAMPLE-001.[4K].mkv",
      "size": 38343000000,
      "duration": 13134,
      "vdi": 4,
      "starred": true,
      "labels": ["4K", "收藏"],
      "markers": [
        { "id": "m1", "time": 120, "label": "高光" }
      ]
    }
  ]
}
```

---

## 编码参数设计原则与统一甜点标准（Constrained VBR + ≤30fps + VMAF）

### 1. 统一固定码率 + 帧率上限标准（已实测标定）

为保证全库压缩后拥有**统一的清晰度与每小时体积**，主推 **Constrained VBR（受限可变码率）+ 帧率上限 30fps**：

- **码控方式**：按分辨率从 `presets.json` 注入 `-b:v <目标> -maxrate <1.5×目标> -bufsize <2×目标>`（4090 配合 `-multipass fullres`），既保证全片体积高度可预期，又允许暗部与动态场景短时上浮 1.5 倍码率不糊屏。
- **帧率上限 `30fps`**：原片 `> 30fps`（如 50/60fps）统一降至 `30fps`；原片 `<= 30fps`（如 23.976/24/25/29.97fps）**保持原帧率不插帧**。
- **压前不提前锐化**：离线提前锐化会消耗码率且制造不可逆白边；保持片源干净压制，观影时按需开启 **XPlayer 独立 WebGL CAS 锐化** 或 4090 RTX VSR。

| 分辨率档位      | 帧率上限 | Mac (`hevc-vt-balanced`) `-b:v` / `maxrate` | **RTX 4090 (`hevc-nvenc-balanced`, 封顶 CQ 26) `cq` / `maxrate`** | **每小时体积（Mac / 4090 预估）** |
| :-------------- | :------- | :------------------------------------------ | :---------------------------------------------------------------- | :--------------------------------- |
| **4K / 2160P**  | ≤ 30fps  | **10.0 Mbps** / 15.0 Mbps                   | **CQ 26** / `max 13.5M` (`buf 18.0M`，均值 ~7.2M)                 | **~4.25 GB/h / ~3.25 GB/h**        |
| **1080P**       | ≤ 30fps  | **4.5 Mbps** / 6.8 Mbps                     | **CQ 26** / `max 6.3M` (`buf 8.4M`，均值 ~3.4M)                   | **~1.9 GB/h / ~1.60 GB/h**         |
| **720P**        | ≤ 30fps  | **2.5 Mbps** / 3.8 Mbps                     | **CQ 26** / `max 3.3M` (`buf 4.4M`，均值 ~1.8M)                   | **~1.1 GB/h / ~0.85 GB/h**         |
| **480P 及以下** | ≤ 30fps  | **1.5 Mbps** / 2.3 Mbps                     | **CQ 26** / `max 2.0M` (`buf 2.6M`，均值 ~1.0M)                   | **~0.7 GB/h / ~0.50 GB/h**         |

> **为什么 4090 改为封顶 CQ 26？** 实测干净棚拍 1080P 在 `CQ 28` 仅 `3.0M` 即达 VMAF 95.27；一级切到封顶 `CQ 26` 后，干净片自动回落省出 20%–30% 体积，暗光/手持高动态片仍可冲向 `maxrate` 保底不糊。

### 1.1 两级压片机制（一级常规 `balanced` vs 二级高压缩轻存档 `compact`）

针对不同重视程度的影片，系统提供两级压缩标准（`presets.json` 的 `profiles` + `ledger.mjs` 的 `cidProfiles` / `protectStarred`）：

| 原片分辨率 | **一级：常规均衡 (`balanced`，4090 封顶 CQ 26，VMAF 95–97)** | **二级：高压缩轻存档 (`compact`，4090 封顶 CQ 30，VMAF 91–94)** | 二级每小时体积 | 二级音频策略 |
| :--- | :--- | :--- | :--- | :--- |
| **4K / 2160P** | 保持 4K，4090 **`cq 26 / max 13.5M`** / Mac `10.0M` | **降为 1080P** (`scale=-2:1080`) + 4090 **`cq 30 / max 3.8M`**（均值 ~2.0M）/ Mac `3.0M` | **~0.95 / 1.35 GB/h** | ≤128k 透传，否则 `128k` |
| **1080P** | 保持 1080P，4090 **`cq 26 / max 6.3M`** / Mac `4.5M` | 保持 1080P，4090 **`cq 30 / max 3.5M`**（均值 ~1.8M）/ Mac `2.8M` | **~0.85 / 1.25 GB/h** | ≤128k 透传，否则 `128k` |
| **720P** | 保持 720P，4090 **`cq 26 / max 3.3M`** / Mac `2.5M` | 保持 720P，4090 **`cq 30 / max 2.0M`**（均值 ~1.0M）/ Mac `1.6M` | **~0.50 / 0.75 GB/h** | ≤128k 透传，否则 `128k` |
| **480P 及以下** | 保持原分辨率，4090 **`cq 26 / max 2.0M`** / Mac `1.5M` | 保持原分辨率，4090 **`cq 30 / max 1.3M`**（均值 ~0.65M）/ Mac `1.0M` | **~0.32 / 0.48 GB/h** | ≤128k 透传，否则 `128k` |

> **二级封顶 CQ 30 实测校准依据（2026-12-16）**：在 `home4090` 实测两部 1080P 对比片（60s 抽样 `libvmaf`）：① 棚拍干净片（`Nubiles`）：`CQ 30` 降至 `2.12M`（比旧 `2.5M` 省 `18.7%` 体积），VMAF 仍达 `94.18`（Min `91.39`）；② 手持高动态片（`FC2PPV` 59.94→30fps）：`CQ 30` 跑出 `2.64M`（体积与旧 `2.5M` 持平），但 VMAF Mean 提升至 `93.43`、最差 5% 帧 P5 从 `86.21` 提升至 `89.37`。Mac 端无 NVENC CQ 对应参数，维持受限 VBR。

- **一级自动保护（`protectStarred` / `protectLabeled` / `protectMarked`）**：账本默认开启三重保护，**无论星级如何**，凡是带 **115 星标 (`starred`)**、**文字标签 (`labels`)** 或 **视频打点 (`hasMarkers` / `markers`)** 的影片，即使所在目录被设为 `compact`，仍强制按一级 `balanced` 保护；`ledger sync` 与 `set-profile` 会自动读取 `~/.115-mcp/library-index.json` 同步打点状态。
- **分级命令**：通过 `pnpm --filter @115master/video-compressor ledger set-profile --profile compact --cid <目录ID>`（或 `--fid <文件ID>`）按目录/单文件切换，离线即时重算账本收益。

### 2. 甜点编码细节与音频透传

- **10-bit HEVC + `hvc1`**：`-profile:v main10 -pix_fmt p010le -tag:v hvc1` 消除暗部色带且同观感更省体积，确保 Chrome / Safari / 115 网页端原生硬解。
- **RTX 4090 (`hevc_nvenc`)**：`-preset p6 -rc vbr -spatial-aq 1 -temporal-aq 1 -rc-lookahead 32 -bf 3 -b_ref_mode middle -multipass fullres` + 上表档位码率。
- **Mac mini M4 (`hevc_videotoolbox`)**：`hevc_videotoolbox -profile:v main10 -pix_fmt p010le -tag:v hvc1` + 上表档位码率。
- **音频智能透传（`audioPolicy`）**：原片已是立体声 `aac` 且码率 `<= 256 kbps` 直接 **`-c:a copy`** 避免二次有损重编码；6 声道及以上环绕声转 `aac 384k`，其余转为 `aac 192k` 立体声。

### 3. 实片 30 秒 HTTP Range 截取 + Netflix VMAF 实测记录

已从用户 115 网盘真实影片按 HTTP Range 无损截取 30 秒片段，在本机 `hevc_videotoolbox`（10-bit `hvc1`）实测 `libvmaf`（`n_subsample=5`）：

| 测试样本                | 原片规格                   | 测试目标码率  | 实测每小时体积 | 节省体积     | **VMAF 均分 / P5 / P1**   | 边缘清晰度 (`ADM2`) |
| :---------------------- | :------------------------- | :------------ | :------------- | :----------- | :------------------------ | :------------------ |
| **4K (`ABW-340-U`)**    | 4K 29.97fps HEVC 24.52M    | **10.0 Mbps** | **4.25 GB/h**  | **省 58.7%** | **96.38** / 94.50 / 93.73 | 0.9797              |
| **1080P (`pgd498U`)**   | 1080P 30fps HEVC 10.53M    | **4.5 Mbps**  | **1.86 GB/h**  | **省 57.8%** | **96.11** / 94.74 / 94.00 | 0.9916              |
| **720P (`Karla Kush`)** | 720P 23.976fps H.264 9.37M | **2.5 Mbps**  | **1.08 GB/h**  | **省 72.4%** | **97.18** / 93.43 / 91.25 | 0.9772              |

- **可选压后抽样 VMAF 门禁**：压制执行器支持按 `validation.vmaf` 配置抽取 **片头 / 片中 / 片尾各 10 秒**（约耗时 10–15 秒）跑 `libvmaf`，均分 `< 94` 或单段 `< 90` 时自动拒绝替换。
- **同片段 Apple M5 vs RTX 4090 横向实测（2026-12-15，1080P `Karla Kush Vixen.com` 60s 片段，原片 `84.97 MB / 11.88 Mbps`）**：
  - **Apple M5 (`hevc-vt-balanced` `4.5M`)**：成片 `32.60 MB`（`4.56 Mbps`，省 `61.6%`），耗时 `5.71s`（`10.51x` 实时），VMAF Mean `96.34` / P5 `92.99` / P1 `89.74` / Min `87.09`（`99.0% ≥ 90`）。
  - **RTX 4090 (`hevc-nvenc-balanced` `4.2M`)**：成片 `33.06 MB`（`4.62 Mbps`，省 `61.1%`），耗时 `9.00s`（`6.67x` 实时），VMAF Mean `96.53` / P5 `93.32` / P1 `92.02` / Min `89.42`（`99.7% ≥ 90`）。
  - **RTX 4090 (`hevc-nvenc-balanced` `4.5M`)**：成片 `35.46 MB`（`4.96 Mbps`，省 `58.3%`），耗时 `9.12s`（`6.58x` 实时），VMAF Mean `96.78` / P5 `93.50` / P1 `92.43` / Min `90.08`（`100.0% ≥ 90`）。

### 4. 完整端到端实测与 115 上传避坑经验（2026-12-15）

- **全片端到端闭环实测**：以 `Karla Kush`（720P H.264 `332.19 MB` / `549.5s`）完整跑通「下载 → `hevc-vt-balanced` 10-bit 压缩 → 3 道质检 → 上传同目录 → 原片移入回收站 → 新片恢复原名 → 全片 VMAF 对比」，成片 `94.64 MB`（**省 71.5%**，实际码率 `1.44 Mbps`），全片 `libvmaf`（`n_subsample=10`，1,318 帧）**Mean `94.08`** / Harmonic Mean `94.05` / P5 `91.64` / P1 `91.06` / ADM2 `0.9808`，99.8% 采样帧 `>= 90`。
- **`MultipartUpload` 实盘协议踩坑**：`packages/drive115` 的 `MultipartUpload` 在 Node 环境下调用 `ossHostname(info)` 会拼出非法域名 `undefined.https`（原因：115 实盘 `/3.0/getuploadinfo.php` 返回的 `endpoint` 带 `https://` 前缀且无 `bucket` 字段）。
- **实测可用上传方案**：
  - `<= 5 GB` 的压缩成片直接走 `drive115.upload.initUpload`（`/3.0/sampleinitupload.php` 返回顶层 `{ host, object, accessid, policy, signature, callback }`）+ Node 22 `fs.openAsBlob` + `FormData` 直传 `oss.host`，OSS 自动回调 115 完成入库，实测一次成功。
  - 若后续需要支持 `> 5 GB` 单文件的分片续传，须先修复 `ossHostname` 对 `https://` 前缀的剥离以及 `bucket` 字段来源（从 `getToken` 或 `initUpload.host` 提取）。
- **安全替换顺序**：先以临时后缀（如 `.__hevc_e2e__.mp4`）上传到同 `cid` → `/files` 列表校验新 `fid` 与精确字节数 → 原片仅走 `/rb/delete` 移入回收站 → `/files/batch_rename` 将新文件改回原名 → 二次校验目录。

---

## 实测片库画像与 Topaz Video AI 虚胖片策略

- **全盘零下载探测实测（2026-12-15）**：共扫描 **21,928 部**视频，第一层秒级粗筛命中 **4,672 部候选（21.3%）**，直接跳过 **17,256 部（78.7%）**。
- **Topaz Video AI 放大片特征（以 `ABW-340-U.mp4` 为例）**：
  - 远程 `ffprobe` 实测 `format.tags.videoai` 含 `iris-2` 4K 放大与高锐化参数，导出为 `3840x2160 HEVC Main (8-bit yuv420p) @ 23.97 Mbps`，208.6 分钟体积达 **35.12 GB**。
  - 这类片源实际有效信息量低于原生 4K 原盘且仍为 8-bit，用 4090 `HEVC 10-bit (cq 22)` 重压后码率通常可降至 **10–14 Mbps**（体积约 **15–20 GB**，单片省 15+ GB），且 10-bit 可减少暗部色带。
- **后续探测增强方向**：在 `remoteProbe.mjs` 解析 `format.tags.videoai` 标记「AI 放大虚胖片」为高优先级压制候选；而对非 AI 放大的原生低/中码率 HEVC 可采用更保守的重压阈值（如 1080p `> 12 Mbps`、4K `> 28 Mbps`），避免二次有损重编码。

---

## 安全与回滚清单

- [x] **两层预检与零下载远程 `ffprobe` CLI 已实现并实测通过**（`src/drive115Client.mjs` + `src/probeEngine.mjs` + `src/remoteProbe.mjs` + `src/cli.mjs`）
- [x] 本地 `.env` 已加入 `.gitignore` 隔离，`presets.json` 已对齐 115 真实 `vdi`（`1/2/3+4/5+100`）
- [ ] 临时目录与输出文件严禁写入 git 仓库内，统一走 `~/Library/Caches/dev-builds/video-compressor/`
- [ ] 取直链与下载请求使用完全一致的 `User-Agent`，下载保持单并发 + 间隔节流防风控
- [ ] 压后 `ffprobe` 校验输出文件含合法 `hevc` (`hvc1`) 视频流与 `aac` 音频流
- [ ] 输出时长与原视频时长差值 `<= 5s`
- [ ] 压缩收益门禁：新文件体积 `< 原文件体积 * 0.75`（至少节省 25%），否则标记 `skipped` 并保留原文件
- [ ] （可选）压后 3×10s 抽样 `libvmaf` 门禁（均分 `>= 94`、单段 `>= 90`）
- [ ] 满足条件的立体声 AAC（`<= 256 kbps`）走 `-c:a copy` 透传，避免二次有损重编码
- [ ] 默认 `--keep-original`（只传不删）；开启 `--trash-original` 时须先校验新文件 `fid` 与文件大小有效，再将原文件**移入 115 回收站**（绝不永久删除）
- [x] **云端星标/标签迁移与 115master 原排序及本地数据继承**（`src/cloudMetadataMigration.mjs` + `apps/monkey/src/utils/superSearch/replacedFileMigration.ts`）：
  - 压片替换后自动将原文件云端星标与网盘标签迁移至 `newFid`，支持 `ledger export-migrations` 导出精简映射；
  - 115master 全量/增量同步自动识别同目录同名原地替换并继承原 `mtime`、自定义封面、手动番号/演员绑定、片单/合集与观看历史，并支持在侧边栏「导入替换账本」一键补录历史替换记录。
- [x] **断点续跑与按成功清理策略**（`src/resumablePolicy.mjs`）：
  - **阶段 1（下载）**：本地原片字节数等于远端大小时直接跳过；存在部分文件时走 HTTP `Range: bytes=<size>-`（`206` 追加）断点续传。
  - **阶段 2（压制）**：本地已存在成片且通过 3 道 `ffprobe` 质检门禁时直接跳过重压，直接进入上传。
  - **阶段 3（清理）**：**仅在云端替换二次校验通过（`replacedVerified === true`）后才删除本地原片与压缩片缓存**；任何断联、超时或报错退出均**保留本地缓存文件**，防止数十 GB 大片重复下载。
- [x] **GPU 全链路降分辨率缩放规则**：4090 NVENC 降分辨率（如 4K→1080P）强制优先走 `-hwaccel cuda -hwaccel_output_format cuda -vf scale_cuda=-2:<H>:interp_algo=lanczos:format=p010le`（不附加 `-pix_fmt p010le`），若片源像素格式/编码不支持 CUDA 硬解则自动回退 CPU 缩放 `-vf scale=-2:<H>:flags=lanczos`。
- [x] **大文件 OSS 上传规则**：禁止使用 Node.js `fetch` + `fs.openAsBlob` 直接上传大文件（规避 undici 超时/连接重置导致 `fetch failed`）；统一改用 `curl.exe` / `curl` 流式 multipart 上传 + 最多 3 次退避重试（`5s / 15s / 30s`，每次重试重新 `initUpload` 拿新签名），记录 HTTP 状态码与 stderr。
