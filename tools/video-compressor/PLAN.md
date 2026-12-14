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

## 安全与回滚清单

- [ ] 临时目录与输出文件严禁写入 git 仓库内，统一走 `~/Library/Caches/dev-builds/video-compressor/`
- [ ] 本地 115 `Cookie` 仅存放于未入库的 `.env` 文件，严禁提交到 git
- [ ] 取直链与下载请求使用完全一致的 `User-Agent`，下载保持单并发 + 间隔节流防风控
- [ ] 压前先通过本地索引（`size` / `duration` / `vdi`）按清晰度分档码率粗筛，再对候选片执行单并发节流的远程 `ffprobe` 零下载精准探测，跳过正常码率或低码率 HEVC
- [ ] 压后 `ffprobe` 校验输出文件含合法 `hevc` (`hvc1`) 视频流与 `aac` 音频流
- [ ] 输出时长与原视频时长差值 `<= 5s`
- [ ] 压缩收益门禁：新文件体积 `< 原文件体积 * 0.75`（至少节省 25%），否则标记 `skipped` 并保留原文件
- [ ] 默认 `--keep-original`（只传不删）；开启 `--trash-original` 时须先校验新文件 `fid` 与文件大小有效，再将原文件**移入 115 回收站**（绝不永久删除）
- [ ] 原文件星标、网盘标签、115 文件备注打点全部迁移到新文件
- [ ] 任意步骤失败时清理残留临时文件，保留原文件不动并记录失败原因
