---
name: mcp-115
description: Operate and automate 115 Cloud Drive safely via mcp-115 MCP tools. Use when listing or searching 115 files, cleaning junk or duplicate files, moving/renaming/starring/organizing directories, probing video metadata without downloading, or safely compressing and replacing 115 videos on any host.
---

# 115 网盘 MCP 实战指南

## 1. 认证与多机 Cookie 规范

- **先查状态再操作**：调用任何读写工具前，先调用 `get_cookie_status` 确认本机 Cookie 已就绪且本地桥服务正常。
- **未登录或失效时自动弹码续期**：一旦 `get_cookie_status` 返回 `configured: false` 或任意工具提示需要登录/登录态失效，**立即直接调用 `start_qr_login`**（桌面环境默认 `auto_open: true` 会自动弹出二维码图片窗口，并自动复用本机上次绑定的槽位 `app`，无需让用户手动敲命令），随后调用 `poll_qr_login` 等待用户手机扫码确认即可。
- **单机单槽位（严禁跨机拷贝）**：在每台运行 MCP 的机器上，可通过以下任一方式就地生成 `~/.115-mcp/config.json`（Windows 为 `%USERPROFILE%\.115-mcp\config.json`）：
  1. **独立终端扫码（推荐，免开浏览器且互不踢线）**：运行 `node tools/mcp-115/login.mjs --app <槽位>`（或由 AI 自动调用 `start_qr_login` + `poll_qr_login`）。桌面端会自动弹出二维码并记住本机槽位；为不同机器分配不同槽位（如日常浏览器用 `web`、Mac MCP 用 `alipaymini`、4090 MCP 用 `tv`），可同时在线互不顶号；
  2. 如已安装 115master 主插件：在偏好设置（U1 / U2 / 影视库均可打开）开启「**本地 MCP 桥接**」，会自动同步登录态与刮削索引（无需再装额外脚本）；
  3. 独立机器/未装主插件：使用本机浏览器安装 `cookie-bridge.user.js` 并打开已登录的 `115.com`。
  跨机复用 Cookie 易因出口环境或 `User-Agent` 不一致触发下载失败或互踢掉线。
- **结合刮削语义整理网盘**：若已同步 115master 刮削索引（`library-index.json`），优先用 `query_library_by_actor`（自动匹配曾用名与合并演员）或 `search_library_index`（多关键词 AND + 星标/打点过滤）精确锁定 `fid`/`cid`/`pickCode`，再衔接 `create_folder` / `move_files` / `rename_files` / `trash_files` 执行整理。
- **凭证安全铁律**：严禁在终端输出、日志或回复中打印 `Cookie` 明文，严禁将 `.env` 或 `config.json` 提交到版本库。

## 2. 115 实盘 API 避坑清单

1. **全盘递归列目录**：`/files` 接口必须传 `cur: 0` + `custom_order: 1` 才能递归扫描子目录；`cur: 1` 只会列出当前单层目录。
2. **垃圾文件扫描补漏**：`/files?suffix=...` 按扩展名筛选时可能漏掉 `._*` 等隐藏/点号开头文件；全盘清理时配合 `search_value`（如直接搜 `txt` / `html`）交叉兜底。
3. **Pro 大文件下载直链**：向 `proPostAppChromeDownurl` 发送字符串表单 `body` 时，请求头必须显式带上 `Content-Type: application/x-www-form-urlencoded`，否则 115 会返回 `errno: 50001` 并回退到普通 Web 下载接口触发 `msg_code: 50028`（大文件超出限制）；实际下载请求必须与取链请求使用完全一致的 `Cookie` 与 `User-Agent`。
4. **真实 `vdi` 清晰度枚举**：115 接口实际返回值为 `1=标清(SD)`、`2=高清(720P)`、`3=超清(1080P)`、`4=1080P`、`5=4K`、`100=原画`（`vdi=0` 通常表示未转码或特殊封装文件）。
5. **OSS 上传协议注意**：
   - 115 实盘 `/3.0/getuploadinfo.php` 返回的 `endpoint` 自带 `https://` 前缀且无 `bucket` 字段，直接拼接 `<bucket>.<endpoint>` 会得到非法主机名 `undefined.https`。
   - **实测稳定路径**：`<= 5 GB` 的文件直接调用 `initUpload`（`/3.0/sampleinitupload.php` 返回顶层 `{ host, object, accessid, policy, signature, callback }`）+ `FormData` 直传 `oss.host`，OSS 会自动回调 115 完成入库；如需 `> 5 GB` 分片续传，须剥离 `endpoint` 的协议头并从 `getToken` / `initUpload.host` 解析 `bucket`。

## 3. 写操作安全护栏（铁律）

- **只进回收站，绝不永久删除**：删除操作只能使用 `trash_files`（底层 `/rb/delete`）；严禁调用或暴露清空回收站/永久删除接口。
- **用户主动要求清空回收站（`/rb/clean`）**：自动化流程默认只进回收站；若用户明确指令清空回收站，严禁在聊天中索要 6 位安全密钥。应先调用 `GET https://webapi.115.com/rb?aid=7&cid=0&offset=0&limit=1&source=&format=json` 核查当前条目数与体积，随后在 `/tmp/` 生成一次性 `.command` 脚本并用 `open -a Terminal` 唤起终端，由用户在本地以 `read -s` 隐藏输入 6 位密钥并通过 `stdin` 提交 `POST https://webapi.115.com/rb/clean`（表单 `password=<密钥>`），校验剩余条目归零后自动 `rm -f "$0"` 自毁。
- **先 `dry_run` 预览后确认**：执行批量 `trash_files` / `move_files` / `rename_files` 前，先用 `dry_run: true` 输出影响清单、条目数、总体积及样本路径，向用户确认后再执行真实写入。
- **按父目录分组与节流**：`trash_files` 必须按 `pid`（父目录 `cid`）分组提交，单批不超过 100 项，批次间保留短暂间隔以防风控；严禁对根目录 `0` 执行删除、移动或重命名。
- **文件名合法性**：重命名或新建目录前先过滤 `/ \ \0` 等非法字符。

## 4. 视频探测、压制与安全替换通用工作流

1. **零下载两层预检**：先用网盘列表元数据（体积/时长/`vdi`）做秒级粗筛，仅对候选文件用 HTTP Range（配合一致的 `Cookie` 与 `User-Agent`）调用远程 `ffprobe` 获取真实编码、码率、分辨率与帧率（可顺带检查 `format.tags.videoai` 识别 AI 放大高码率片）。
2. **通用画质基准建议**：
   - 封装与编码：`MP4 + HEVC 10-bit (main10, p010le, hvc1) + faststart`
   - 编码器选择：按宿主机硬件优先选用可用硬件编码器（`hevc_nvenc` / `hevc_videotoolbox` / `hevc_qsv` / `hevc_vaapi`），无硬件加速时回退 `libx265`
   - 码率与帧率（受控 VBR，`maxrate=1.5x`、`bufsize=2x`，仅源帧率 `>30.5fps` 时降为 `30fps`）：4K `10.0 Mbps`、1080P `4.5 Mbps`、720P `2.5 Mbps`、480P/SD `1.5 Mbps`
   - 音频：立体声 AAC 且 `<= 256 kbps` 时用 `-c:a copy` 无损透传，其余重编码为 AAC `192k`（多声道 `384k`）
3. **三道质检 + 原子替换闭环**：
   - 成片强制校验：① 合法 `hevc` 视频流；② 与原片时长差 `<= 5s`；③ 成片体积 `< 原片 * 0.75`（不达标直接跳过保留原片）；可选抽样 `libvmaf` 校验（均分 `>= 94`）。
   - 安全替换顺序：**以临时后缀上传同目录 → `/files` 列表校验新 `fid` 与精确字节数 → `trash_files` 移原片入回收站 → `rename_files` 改回原文件名 → 二次校验目录**。
   - **临时缓存隔离**：下载原片、编码成片与日志统一存放于系统临时/缓存目录，严禁写入业务代码仓库。
