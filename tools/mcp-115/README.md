# @115master/mcp-115

115 网盘本地 MCP 服务器：让支持 MCP 的 AI 客户端（Claude Desktop、Cursor、Antigravity、Codex、DSH 等）直接检索、整理 115 网盘文件，并可配合 `115master` 主插件的**刮削索引（演员/曾用名/番号/题材）**实现按作品语义批量管理。

## 组成

| 文件                    | 作用                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `server.mjs`            | MCP 服务器（`stdio`），提供只读检索、刮削索引查询、独立扫码登录与安全写操作工具；同时在 `127.0.0.1:26315` 提供本地 HTTP 桥 |
| `login.mjs`             | **独立终端扫码登录 CLI**（免开浏览器，支持 `--app tv / alipaymini / wechatmini` 等独立槽位，多机同时在线互不踢线）         |
| `qr-login.mjs`          | 115 扫码登录协议与零依赖终端二维码渲染核心模块                                                                               |
| `helpers.mjs`           | 参数校验、安全护栏与刮削索引查询引擎（演员别名扩展、多关键词 AND 搜索）                                                    |
| `cookie-bridge.user.js` | **独立油猴脚本**（未安装 `115master` 主插件时使用）：读取 115 登录 Cookie 并推送到本地桥，支持浏览器代理                   |
| `skill/SKILL.md`        | **配套 Agent Skill**：沉淀多机 Cookie、115 实盘 API 避坑、写操作护栏及视频探测/替换闭环（随包分发）                          |
| `dsh-bundle/`           | DSH 配置 bundle：注册 `@deepseek-ai/dsh-mcp-client`（stdio → server.mjs）                                                    |

## 快速上手（3 步）

### 第 1 步：安装依赖（需 Node.js >= 20）

```sh
cd tools/mcp-115
pnpm install
```

### 第 2 步：在你的 AI 客户端中配置 MCP

在客户端的 MCP 配置中加入（将路径替换为本机实际绝对路径）：

```json
{
  "mcpServers": {
    "drive115": {
      "command": "node",
      "args": ["/你的路径/115master/tools/mcp-115/server.mjs"]
    }
  }
}
```

- 如使用 **DSH**：可直接将 `dsh-bundle/` 作为本地 bundle 安装到 DSH profile（`Plugins > Add plugin`）。
- 如需让 AI 掌握 115 实战避坑与安全规范：将 [`./skill/SKILL.md`](./skill/SKILL.md) 复制或软链到目标 Agent 的全局 `skills/mcp-115/` 目录。

### 第 3 步：获取 Cookie（推荐独立扫码，多机互不踢线）

- **方式 A（推荐，免开浏览器、多机不互踢）**：
  在每台机器本机终端执行扫码命令，分配**不同的 115 客户端槽位**即可长期同时在线，完全不影响日常浏览器的 `web` (`A1`) 会话：
  ```sh
  # Mac 端：绑定 alipaymini 槽位
  node tools/mcp-115/login.mjs --app alipaymini

  # 远端 4090 端：绑定 wechatmini 槽位（若不用 iOS App 也可用 tv）
  node tools/mcp-115/login.mjs --app wechatmini
  ```
  也可直接让 AI 调用 MCP 工具 `start_qr_login` + `poll_qr_login` 完成扫码登录。桌面环境会自动弹出二维码图片窗口并记住本机上次绑定的槽位，后续续期无需重新指定参数；其他可用槽位：`wechatmini`、`harmony`、`ipad`、`qandroid` 等（执行 `--list-apps` 查看完整列表）。

- **方式 B（已安装 `115master` 主插件，需同步刮削索引时）**：
  1. 在 115 页面（U1 / U2）或影视库打开「**偏好设置**」→ 找到「**本地 MCP 桥接**」卡片；
  2. 打开「**启用本地 MCP 桥接**」，点击「**立即同步 Cookie 与索引**」；
  3. 会把演员合并/曾用名/番号索引同步给本机 `mcp-115`（若仅需同步索引，可在同步完后关闭网页）。

- **方式 C（独立主机 / 未装主插件，浏览器桥接）**：
  1. 在目标机器浏览器安装本目录内的 [`./cookie-bridge.user.js`](./cookie-bridge.user.js)（v0.5.0，支持写操作 `POST` 代理）；
  2. 登录并打开任意 `115.com` 页面，脚本会自动将 Cookie 推送至本机 `~/.115-mcp/config.json`。

> **多机 Cookie 规范**：Cookie 仅保存在本机 `~/.115-mcp/config.json`（Windows 为 `%USERPROFILE%\.115-mcp\config.json`，可用 `MCP_115_CONFIG` 覆盖）。每台机器请在本机各自生成，不要跨机直接拷贝。

### 支持的各端名称与代号对照表

| `--app` 代号 | 对应端名称     | `UID` 槽位标识 | 推荐分配 / 使用说明                                               |
| :----------- | :------------- | :------------- | :---------------------------------------------------------------- |
| `web`        | 网页端         | `A1`（实测）   | 留给日常浏览器浏览影视库使用                                      |
| `tv`         | 电视端         | `I1`（实测）   | **推荐**给备用机 / 第三台机器（实测与 iOS 手机端不冲突）          |
| `alipaymini` | 支付宝小程序   | `R2`（实测）   | **推荐**给 Mac 端 MCP（实测稳定，与网页/手机不冲突）              |
| `wechatmini` | 微信小程序     | `R1`（实测）   | **推荐**给远端 4090 MCP（实测稳定，与网页/手机/Mac 不冲突）       |
| `harmony`    | 鸿蒙端         | 待实测         | 无鸿蒙 115 App 时推荐独占                                         |
| `ipad`       | iPad 平板端    | 待实测         | 无 iPad 115 App 时推荐独占                                        |
| `qandroid`   | 安卓轻量/旧端  | 待实测         | 若主力手机为安卓 115 App 请避免占用                               |
| `android`    | 安卓手机端     | 待实测         | 与安卓手机 115 App 同槽位                                         |
| `ios`        | iOS 手机端     | 待实测         | 与 iPhone 115 App 同槽位，常用 iPhone 请避免占用                  |
| `mac`        | macOS 桌面端   | 待实测         | 对应 115 官方 Mac 客户端槽位                                      |
| `windows`    | Windows 桌面端 | 待实测         | 对应 115 官方 Windows 客户端槽位                                  |
| `linux`      | Linux 桌面端   | 待实测         | 对应 115 官方 Linux 客户端槽位                                    |

> 说明：同一槽位后登录会踢掉先登录的会话，**不同槽位可长期同时在线互不踢线**；`UID` 中的端槽位代号由 115 服务端签发（具体归并规则以 115 上游为准）。

## 常见使用示例

配好后，可以直接对 AI 下达指令：

- `「检查一下 115 MCP 连接和索引状态」`（调用 `get_cookie_status`）
- `「列出 115 根目录下的文件夹，找出所有残留的 .html 和 .txt 文件」`（调用 `list_files`）
- `「从刮削索引里查出某演员的全部作品（含曾用名），新建目录并把它们全部归集过去」`（调用 `query_library_by_actor` → `create_folder` → `move_files`）
- `「找出所有已打点且属于某题材的作品列表」`（调用 `search_library_index`）
- `「把筛选出的垃圾文件移入 115 回收站，先预览再确认」`（调用 `trash_files`）

## 已注册工具

| 工具                     | 作用                                                | 安全护栏                                                      |
| :----------------------- | :-------------------------------------------------- | :------------------------------------------------------------ |
| `get_cookie_status`      | 检查本地 Cookie 配置（含槽位 `app`/`uidSlot`）、桥端口与索引 | 不返回 Cookie 明文                                            |
| `start_qr_login`         | 发起指定客户端槽位的独立扫码登录（免开浏览器）              | 仅返回二维码与 `session_id`                                   |
| `poll_qr_login`          | 轮询扫码结果并写入本机 `config.json`                        | 不返回 Cookie 明文                                            |
| `list_files`             | 列出目录或全局搜索（`cid`、`search_value`）         | 只读                                                          |
| `query_library_by_actor` | 按演员（含曾用名/合并别名）查询已同步刮削索引       | 只读（需在 115master 设置开启 MCP 桥接并同步索引）            |
| `search_library_index`   | 多关键词（空格 AND）搜索已同步刮削索引              | 只读（支持题材、年份、星标、打点过滤）                        |
| `trash_files`            | 移入 115 回收站（`/rb/delete`）                     | **默认 `dry_run: true`**；仅移入回收站，绝不永久删除；禁根目录 `0` |
| `move_files`             | 移动文件/目录到 `target_cid`（`/files/move`）       | 禁止根目录 `0`、禁止移入自身、支持 `dry_run`                  |
| `rename_files`           | 批量重命名（`/files/batch_rename`）                 | 禁止根目录 `0`、过滤 `/ \ \0` 非法字符、支持 `dry_run`        |
| `create_folder`          | 新建目录（`/files/add`）                            | 校验目录名合法性                                              |
| `star_files`             | 批量加/取消星标（`/files/star`）                    | 禁止根目录 `0`                                                |

## 安全边界

- 删除仅支持**移入回收站**（`/rb/delete`），无永久删除或清空回收站工具；`trash_files` 默认 `dry_run: true` 先预览。
- 本地 HTTP 桥仅绑定 `127.0.0.1`，不对外网暴露；Cookie 与刮削索引只落盘在本机用户目录（`0600` 权限），绝不通过 MCP 工具返回 Cookie 明文。

## 一键注册 `mcp115://` 网页唤起协议（可选）

如果希望在 115master 设置页直接点击「一键拉起本地 MCP」从浏览器拉起本机桥接服务（无需每次手动打开终端）：

- **macOS**：双击或运行 `tools/mcp-115/install-protocol-macos.command`（会在 `~/Applications/MCP115Launcher.app` 注册 `mcp115://`）。
- **Windows**：双击 `tools/mcp-115/install-protocol-windows.cmd`（无需管理员权限，写入当前用户 `HKCU\Software\Classes\mcp115`）。

独立后台启动命令：`node tools/mcp-115/server.mjs --bridge-only`
