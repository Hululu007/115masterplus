# 实施计划与接口设计（PLAN）

## Phase 1：任务清单 + 本机 FFmpeg CLI（MVP）

### 目标
用最小复杂度跑通「导出 → 下载 → 硬压 → 校验 → 回传 → 安全替换」闭环。

### 模块拆分
1. **插件端（后续按需接入）**：
   - 在「去重与清理」增加大文件筛选（如 `> 12GB`）；
   - 支持勾选导出 `compress-tasks.json` 任务清单。
2. **本机 CLI 脚本（`tools/video-compressor/`）**：
   - 读取 `compress-tasks.json` 与 [`presets.json`](./presets.json)；
   - 通过 115 直链或挂载目录（如 CloudDrive2 / OpenList）读取源文件；
   - 使用 `ffmpeg` 硬件编码输出 `.mp4` 至外部临时目录 `~/Library/Caches/dev-builds/video-compressor/`；
   - 执行三关校验并记录断点状态文件 `state.json`（支持中断续跑）。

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
  "preset": "hevc-vt-balanced",
  "createdAt": "2026-12-14T02:30:00+08:00",
  "tasks": [
    {
      "fid": "1234567890",
      "pickCode": "abcdef123456",
      "cid": "9876543210",
      "name": "EXAMPLE-001.[4K].mkv",
      "size": 38343000000,
      "duration": 13134,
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
- [ ] `ffprobe` 校验输出文件含合法视频流与音频流
- [ ] 输出时长与原视频时长差值 `<= 5s`
- [ ] 压缩收益门禁：新文件体积 `< 原文件体积 * 0.8`，否则标记 `skipped` 并保留原文件
- [ ] 上传成功后校验新文件 `fid` 与文件大小有效，再将原文件**移入 115 回收站**（绝不永久删除）
- [ ] 原文件星标、网盘标签、115 文件备注打点全部迁移到新文件
- [ ] 任意步骤失败时清理残留临时文件，保留原文件不动并记录失败原因
