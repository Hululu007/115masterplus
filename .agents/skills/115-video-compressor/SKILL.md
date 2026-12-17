---
name: 115-video-compressor
description: Universal video compression principles, bitrate/CQ thresholds, zero-download ffprobe inspection, VMAF visual-lossless quality gates, and safe atomic cloud replacement standards for 115 Cloud Drive. Use when filtering bloated video candidates, selecting Level 1 (balanced) vs Level 2 (compact) HEVC 10-bit presets, running VMAF checks, or safely replacing cloud files with Recycle-Bin protection and original-mtime order preservation.
---

# 115 网盘智能压片规范（通用原则 · 门限 · 质检 · 安全替换）

本 Skill 为**完全独立、硬件无关**的标准压片规范包，内置 [presets.json](./presets.json) 与零外部依赖的策略脚本（[scripts/](./scripts)）。无论执行环境是 NVIDIA GPU（NVENC）、Apple Silicon（VideoToolbox）、Intel/AMD（QSV/VAAPI）还是 CPU（`libx265`），均严格遵循以下原则、门限与审查标准。

## 1. 交互与回复原则（参数不明时先建议后执行）

1. **参数不明不盲压**：当用户仅提出「压片」「省空间」但未明确 **压缩级别（一级 / 二级）**、**目标目录或影片范围**、或 **是否直接替换云端原片** 时，不得擅自开压或替换；先完成只读筛选与零下载探测，再向用户确认方案。
2. **主动提示标准并给出推荐**：
   - 清晰说明可选两档：**一级 `balanced`**（保留原分辨率，视觉无损 VMAF 95–97）vs **二级 `compact`**（4K 自动降 1080P，轻存档 VMAF 91–94，极致省空间）。
   - 结合探测结果主动给出针对性建议：
     - 若发现 `videoai` 标签（Topaz AI 放大假 4K）或老旧高码率 `H.264 / AVI`，**推荐走二级 `compact`**；
     - 若带有 **星标 / 文字标签 / 视频打点**，明确提示已触发**一级保护**（仅可走一级）；
     - 若遇到原生高帧率 4K 新片（如 4K 60fps 且无 AI 放大痕迹），主动提示用户可选「保留不动 / 降 1080P 走一级 / 降 1080P 走二级」，并给出各档预估体积。
3. **开工前亮出收益账单**：用简表展示每部候选的**原体积、推荐级别、预估压后体积、预计净省空间**，以及成片是否超过 `5 GiB` 免分片直传上限。
4. **不确定画质时先建议样片试压**：若用户对新参数或成片观感存疑，主动建议先抽取 **60 秒片段**跑一次 `libvmaf` 与体积对比，再决定是否全量开跑。
5. **收尾汇报规范**：任务完成后用对比表汇报**原体积 → 新体积 → 实省空间与比例 → VMAF 分数（如有）→ 原片已移入回收站及排序映射写入状态**；严禁在任何输出中打印 `Cookie` 明文。

## 2. 核心压片原则与两级标准

- **编码底线**：统一输出 `MP4 + HEVC 10-bit (main10, p010le, hvc1) + -movflags +faststart`，消除暗部色带并确保主流浏览器与网页端原生硬解。
- **硬件自适应**：按宿主机可用算力优先选择硬件编码器（`hevc_nvenc` / `hevc_videotoolbox` / `hevc_qsv` / `hevc_vaapi`），无硬件加速时回退 `libx265`。
- **禁止压前锐化**：保持片源干净压制，不在离线压片阶段做锐化滤镜（锐化会放大噪点、浪费码率并制造不可逆白边）。

| 级别 | 适用场景 | 封顶 CQ（NVENC） | 受控 VBR 参考（VideoToolbox / 通用） | 分辨率策略 | 音频策略 | VMAF 预期 |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **一级 `balanced`** | 收藏 / 精看 / 视觉无损 | **封顶 `CQ 26`**（`-rc vbr -cq 26 -b:v 0`）<br>`maxrate`：4K `13.5M` / 1080P `6.3M` / 720P `3.3M` / SD `2.0M` | `4K 10.0M` / `1080P 4.5M` / `720P 2.5M` / `SD 1.5M`（`maxrate 1.5×`、`bufsize 2×`） | 保持原分辨率 | 立体声 AAC `<=256k` 透传，否则 `192k`（环绕声 `384k`） | **95–97** |
| **二级 `compact`** | 轻存档 / 极致省空间 | **封顶 `CQ 30`**（`-rc vbr -cq 30 -b:v 0`）<br>`maxrate`：4K→1080P `3.8M` / 1080P `3.5M` / 720P `2.0M` / SD `1.3M` | `4K→1080P 3.0M` / `1080P 2.8M` / `720P 1.6M` / `SD 1.0M` | **4K 自动降 1080P**（其余保持） | AAC `<=128k` 透传，否则 `128k` | **91–94** |

- **三重强制保护（不可降级）**：无论目录策略如何，凡带有 **云端星标（`starred`）**、**文字标签（`labels`）** 或 **播放器打点（`hasMarkers` / `markers`）** 的影片，一律强制按**一级 `balanced`** 保护，绝不降分辨率或走高压缩。

## 3. 筛选门限与零下载两层预检

使用 [scripts/probeEngine.mjs](./scripts/probeEngine.mjs) 与 [scripts/remoteProbe.mjs](./scripts/remoteProbe.mjs) 执行两层预检，避免盲目下载与二次有损重压：

1. **第一层：列表元数据粗筛（`evaluateCoarseFilter`）**
   - **时长门限**：`< 300s`（5 分钟以内短片/预告）直接跳过。
   - **收益门限**：预估净节省体积须 `> 原片体积 × 25%`（`maxSizeRatio = 0.75`），否则跳过。
   - **115 `vdi` 清晰度映射**：`1 = SD (<=576p)`、`2 = 720P`、`3/4 = 1080P`、`5/100 = 4K/原画`。
   - **老旧容器优先**：`.avi`、`.wmv`、`.rmvb`、`.mpg`、`.vob` 等老旧容器即使码率不高也进入二层探测确认。
2. **第二层：零下载远程 `ffprobe` 精准决策（`evaluateProbeResult`）**
   - **取链规范**：调用 Pro 下载接口时，POST 字符串表单须显式携带 `Content-Type: application/x-www-form-urlencoded; charset=UTF-8`，否则易触发 `50001` / `50028` 大文件限制；`ffprobe` 与下载请求须与取链使用**完全一致的 `Cookie` 与 `User-Agent`**。
   - **老旧编码强制压制**：`mpeg2video`、`vc1`、`mpeg4`、`wmv1/2/3` 一律重压为 HEVC 10-bit。
   - **HEVC 避重复压制门限**：原片已是 `hevc` 且码率低于 `skipHevcBelowMbps`（4K `12M` / 1080P `4.5M` / 720P `3.0M` / SD `1.8M`）时自动跳过；高于 `encodeAboveMbps`（4K `18M` / 1080P `7.5M` / 720P `4.5M` / SD `2.5M`）才建议压制。
   - **AI 放大假 4K 识别**：检查 `format.tags.videoai`；若含 `Topaz Video AI` 等超分放大记录，说明有效信息量低于原生 4K，可优先按高收益候选处理或降回 1080P。

## 4. 编码与传输硬性约束

- **帧率上限 `30fps`**：仅当源帧率 `> 30.5fps`（如 50/59.94/60fps）时降为 `30fps`；`<= 30.5fps` 保持原帧率不插帧。
- **硬件缩放与回退（`buildNvencScaleArgs`）**：开启 GPU 全链路缩放（如 `scale_cuda=-2:1080:interp_algo=lanczos:format=p010le`）时**不要重复传 `-pix_fmt p010le`**；若因片源像素格式不支持而报错，自动回退 CPU `lanczos` 缩放。
- **音频智能透传**：满足目标声道（`<=2`）与码率上限（一级 `<=256k` / 二级 `<=128k`）的 `aac` 音轨直接 `-c:a copy` 无损透传，避免二次有损重编码。
- **单文件 `5 GiB` 直传边界**：`115` `initUpload`（`/3.0/sampleinitupload.php`）免分片直传上限为 `5 GiB`；单文件成片须控制在此上限内（超限需走分片续传协议）。

## 5. 质检门禁与 VMAF 审查标准

所有成片在上传替换前必须通过以下 **3 道强制门禁**，未通过一律中止替换并保留原片：

1. **流格式校验**：`ffprobe` 确认存在合法 `hevc` 视频流（`hvc1`）与 `aac` 音频流。
2. **时长一致性**：`|成片时长 - 原片时长| <= 5s`。
3. **体积收益门禁**：`成片体积 < 原片体积 × 0.75`（至少节省 25%）且 `< 5 GiB`（直传上限）。
4. **Netflix `libvmaf` 视觉无损抽样审查（[presets.json](./presets.json) `validation.vmaf`）**：
   - 推荐抽样策略：片头 / 片中 / 片尾各取 10 秒（或中段 60 秒），`n_subsample=5`；4K 片源使用 `vmaf_4k_v0.6.1`。
   - **一级参考门限**：抽样均分 `>= 94`，最差单段 `>= 90`；**二级参考门限**：均分 `>= 90–94`。
   - **降帧对比对齐铁律**：对 `59.94/60fps → 30fps` 的压片跑 `libvmaf` 时，编码端与参考流滤镜必须统一使用 `-vf fps=30` + `setpts=PTS-STARTPTS` 对齐帧时间戳，禁止编码用 `-r 30` 而对比用 `fps=30`（会导致错帧评分失真）。

## 6. 断点续传、原子替换与安全护栏

使用 [scripts/resumablePolicy.mjs](./scripts/resumablePolicy.mjs) 与 [scripts/cloudMetadataMigration.mjs](./scripts/cloudMetadataMigration.mjs) 执行以下闭环：

1. **断点续传与延迟清理**：
   - 下载前调用 `decideDownloadAction`：本地字节数匹配远端则跳过，部分文件走 HTTP `Range` 续传，超标重下。
   - **仅在云端替换二次校验通过（`replacedVerified === true`）后**，才调用 `decideCleanupAction` 删除本地临时原片与成片。
2. **流式上传**：大文件统一使用 `curl` multipart 流式上传（`buildCurlOssUploadArgs`）配合退避重试（每次重试重新获取上传签名），避免内存缓冲或客户端连接超时。
3. **原子安全替换顺序（绝不永久删除）**：
   1. 以临时后缀（如 `<stem>.__hevc_compressed__.mp4`）上传到原 `cid`；
   2. `/files` 列表核验新 `fid` 存在且字节数精确匹配；
   3. 迁移原片云端星标与文字标签至 `newFid`（`migrateCloudMetadata`）；
   4. **仅通过 `/rb/delete` 将原片移入 115 回收站（严禁清空回收站或永久删除）**；
   5. 通过 `/files/batch_rename` 将新文件还原为目标名（`.avi`/`.mkv` 转码为 MP4 后容器扩展名保持 `.mp4`，校验名须为 `<stem>.mp4`）；
   6. 二次拉取 `/files` 确认 `newFid` 与最终文件名存在（`replacedVerified = true`）。
4. **排序与数据继承**：将 `{ oldFid, newFid, cid, name, utime }` 写入替换映射清单（`replaced-migrations.json`），供 `115master` 在网盘同步时自动继承原入库时间（`mtime`）、自定义封面、手动绑定、片单与观看历史。
5. **凭证与仓库安全**：临时下载/压制缓存严禁写入代码仓库；严禁在日志、终端或回复中打印 `Cookie` 明文。

## 7. 独立包目录结构

```text
115-video-compressor/
├── SKILL.md                          # 本规范文档（原则、门限、质检与替换标准）
├── presets.json                      # 单一事实来源：两级 CQ/码率/音频/VMAF 阈值配置
└── scripts/
    ├── probeEngine.mjs               # 粗筛、vdi 映射与二层精准决策
    ├── remoteProbe.mjs               # ffprobe JSON 解析与远程零下载探测
    ├── resumablePolicy.mjs           # 断点续传、按成功清理、码控与 curl OSS 参数构造
    └── cloudMetadataMigration.mjs    # 云端星标/标签迁移与替换映射导出
```
