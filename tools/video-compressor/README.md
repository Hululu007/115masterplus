# 115 大视频硬件压制与安全替换工具（子项目）

> 独立子项目目录，位于 `apps/*`、`packages/*` 之外，**不参与 monorepo 构建与 CI userscript 发版**。

## 1. 背景与统一输出目标

网盘中存在大量 10GB–40GB+ 的高码率视频（如 4K / 原盘 / 老编码 MKV / MPG）。浏览器插件受限于 `ffmpeg.wasm` 的内存上限与纯 CPU 性能瓶颈，无法直接完成大视频压制。

本子项目固定输出目标为：

> **`MP4 + H.265 (HEVC 10-bit, hvc1) + AAC`（带 `-movflags +faststart`）**

实现以下效果：

- **体积显著缩小**：在肉眼基本不可见画质下降（主观无损 / VMAF 94–96+）前提下，显著降低大体积原片占用；
- **画质肉眼几乎无损**：`main10`（10-bit）编码避免暗部色带；
- **播放器原生秒开硬解**：配合 `XPlayer` 优先走浏览器原生 `<video>` 硬解，避免回退 `@libmedia/avplayer` WASM 软解；
- **全自动安全替换**：复用 `packages/drive115` 自动下载、硬压、校验、分片回传；默认只传不删，确认后仅移入 115 回收站并迁移元数据。

### 压制必加的 3 个关键参数

1. **容器统一用 `.mp4`**（不用 `.mkv`）：Chrome 原生 `<video>` 对 `.mp4` 直接硬解。
2. **必须加 `-tag:v hvc1`**：避免默认 `hev1` 导致 macOS Chrome/Safari 拒绝硬解。
3. **必须加 `-movflags +faststart` + 音频转 `AAC`**：确保 115 在线点播秒开、拖动不卡，并避免 DTS/TrueHD/AC3 无声或触发软解。

---

## 2. 硬件选型与耗时参考

> **为何不使用 Google Colab**：Colab 使用海外机房 IP，批量拉取 115 直链与回传大文件容易触发风控、403 或验证码；本机/局域网宽带 IP 更稳定安全。

| 维度                   | RTX 4090（双第 8 代 NVENC，主力批量突击）                                      | Apple Mac mini M4（单 Media Engine，静音挂机） |
| :--------------------- | :----------------------------------------------------------------------------- | :--------------------------------------------- |
| **并发能力**           | **2 路独立 NVENC 并行**                                                        | 1 路硬编                                       |
| **2 小时 1080p 30fps** | 单路约 **7–10 分钟** / 双并发均摊 **4–5 分钟**                                 | 单路约 **10–15 分钟**                          |
| **2 小时 4K 30fps**    | 单路约 **16–25 分钟** / 双并发均摊 **8–13 分钟**                               | 单路约 **25–40 分钟**                          |
| **同体积画质**         | **更优**（支持 Lookahead、空间/时间 AQ，暗部与细节更稳，比 M4 再小约 10%–15%） | 良好（偏固定流水线）                           |
| **功耗与噪音**         | 120–200W+，有风扇声                                                            | **15–25W，几乎无声**                           |
| **推荐场景**           | 集中突击清理大体积旧片库                                                       | 24 小时低功耗挂机日常增量处理                  |

### 本地验证参考命令（统一标准示例：1080P 用 `4.5M/6.8M`，4K 用 `10M/15M`，720P 用 `2.5M/3.8M`，帧率上限 `30fps`）

**RTX 4090（`hevc_nvenc`，推荐主力，以 1080P 为例）**：

```bash
ffmpeg -hwaccel cuda -hwaccel_output_format cuda -i input.mkv \
  -c:v hevc_nvenc -profile:v main10 -pix_fmt p010le \
  -preset p6 -rc vbr -b:v 4.5M -maxrate 6.8M -bufsize 9M \
  -spatial-aq 1 -temporal-aq 1 -rc-lookahead 32 \
  -bf 3 -b_ref_mode middle -multipass fullres \
  -tag:v hvc1 \
  -c:a aac -b:a 192k -ac 2 \
  -movflags +faststart \
  output.mp4
```

**Mac mini M4（`hevc_videotoolbox`，静音挂机，以 1080P 为例）**：

```bash
ffmpeg -i input.mkv \
  -c:v hevc_videotoolbox -profile:v main10 -pix_fmt p010le \
  -b:v 4.5M -maxrate 6.8M -bufsize 9M -tag:v hvc1 \
  -c:a aac -b:a 192k -ac 2 \
  -movflags +faststart \
  output.mp4
```

> 若原片音频已是立体声 `AAC` 且码率 `<= 256 kbps`，建议改用 `-c:a copy` 避免二次有损重编码；验证画质可用本机 `ffmpeg` 自带的 `libvmaf` 抽样对比（`n_subsample=5`）：
>
> ```bash
> ffmpeg -i output.mp4 -i input.mkv \
>   -lavfi "[0:v][1:v]libvmaf=n_threads=8:n_subsample=5:log_fmt=json:log_path=/tmp/vmaf.json" \
>   -f null -
> ```

预设参数统一维护在 [`presets.json`](./presets.json)。

---

## 3. 预期压缩率与自动筛选线

在肉眼基本不可见画质下降前提下（转为 `HEVC 10-bit`）：

| 原片类型（典型特征）                                             | 压后体积（占原体积） | 节省空间         | 示例（2–3 小时片）                                            |
| :--------------------------------------------------------------- | :------------------- | :--------------- | :------------------------------------------------------------ |
| **老编码 / 原盘 Remux**（`.mpg`/MPEG-2、`.ts`、超高码率 4K MKV） | **25% – 40%**        | **省 60% – 75%** | 35 GB 4K MKV → **10 – 14 GB**；4 GB MPEG-2 → **1.2 – 1.8 GB** |
| **高码率 H.264（AVC）**（1080p > 8 Mbps / 4K > 20 Mbps）         | **35% – 55%**        | **省 45% – 65%** | 12 GB 1080p → **4.5 – 6.5 GB**                                |
| **中等码率 H.264**（1080p 4–7 Mbps）                             | **60% – 75%**        | **省 25% – 40%** | 5 GB 1080p → **3 – 3.7 GB**（性价比一般）                     |
| **低码率 H.264 或已是正常码率 HEVC**                             | **跳过不压**         | 收益 < 20%       | 二次有损压缩易糊暗部，直接跳过                                |

### 自动筛选阈值（详见 [`presets.json`](./presets.json)）

仅对满足以下条件之一的视频执行压制，其余自动跳过：

- **1080p**：单小时体积 **> 3.5 GB**（码率 > 8 Mbps）
- **4K**：单小时体积 **> 9.0 GB**（码率 > 20 Mbps）
- **老编码必压**：原视频编码为 `mpeg2video` / `vc1` / `mpeg4` / `wmv1` / `wmv2` / `wmv3`
- **已是低码率 HEVC 自动跳过**：1080p `< 4 Mbps` 或 4K `< 12 Mbps` 直接跳过

---

## 4. 演进架构

### 方案一：任务清单 + 全自动本机 CLI（Phase 1 · MVP）

- 插件端在大文件筛选中勾选导出压制任务 `JSON`（或直接由 CLI 按规则读取）；
- 本机脚本复用 `packages/drive115` 逐条执行流水线：`预检筛选 → 下载 → 硬压 → 三关校验 → 分片回传原目录 →（可选）原文件移入回收站与元数据迁移`。

### 方案二：插件 + 本机轻量 `localhost` Helper 服务（Phase 2）

- 在方案一基础上增加本机常驻小服务，插件内点击「加入压制队列」即可实时查看下载/压制/上传进度并自动闭环替换。

详细分期规划、上下行复用设计、任务清单 Schema 与安全校验规约见 [`PLAN.md`](./PLAN.md)。

### 已实现：两层预检与远程零下载探测（CLI）

```bash
# 1. 仅执行第一层秒级粗筛（0 直链请求）
pnpm --filter @115master/video-compressor probe --cid 0 --coarse-only

# 2. 对候选片执行单并发节流的远程 ffprobe 精准探测，并导出任务清单到外部目录
pnpm --filter @115master/video-compressor probe --cid 0 --limit 20 --out /tmp/compress-tasks.json

# 3. 探测单个 pickcode
pnpm --filter @115master/video-compressor probe --pickcode <pickcode>
```

> 认证凭据读取顺序：`--cookie` → 环境变量 `COOKIE_115` → `tools/video-compressor/.env` → `~/.115-mcp/config.json`。参考 [`.env.example`](./.env.example)。

---

## 5. 核心防翻车守则

1. **默认只传不删（`--keep-original`）**：压制回传默认保留原文件（如 `原名.[HEVC].mp4`），显式开启 `--trash-original` 后也仅**移入 115 回收站**，绝不永久删除。
2. **三关校验 + ≥ 25% 收益门禁**：`ffprobe` 可读且含合法音视频流、时长误差 `<= 5s`、新体积 `< 原体积 × 0.75`（否则标记 `skipped` 并放弃替换）。
3. **元数据继承**：自动迁移 115 备注打点、星标与网盘标签。
4. **缓存外置 & 凭据隔离**：临时文件放在 `~/Library/Caches/dev-builds/video-compressor/`；115 `Cookie` 仅存本地 `.env`，严禁入库。
