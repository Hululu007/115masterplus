# @115master/mcp-115

115 网盘本地 MCP 通道（方案 A）：本地 MCP 服务器直连 115 Web API，让 Agent 查看文件目录。

**安装 Cookie 桥油猴脚本（独立脚本，与 115master 主插件无关）：**

```
https://github.com/amasun/115master/releases/download/mcp-cookie-bridge-v0.2.0/115-mcp-cookie-bridge.user.js
```

## 组成

| 文件                    | 作用                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `server.mjs`            | MCP 服务器（stdio），提供只读与安全写操作工具；同时监听 `127.0.0.1:26315` 接收 Cookie 与代理任务                             |
| `cookie-bridge.user.js` | **独立油猴脚本**（与 115master 主插件无任何关系）：读取 115 登录 Cookie 并推送到本地桥；菜单支持手动推送、改端口，带页面提示 |
| `dsh-bundle/`           | DSH 配置 bundle：注册 `@deepseek-ai/dsh-mcp-client`（stdio → server.mjs）                                                    |

## Cookie

- 存储位置：`%USERPROFILE%\.115-mcp\config.json`（可用环境变量 `MCP_115_CONFIG` 覆盖）
- 仅保存在本机，绝不外传；Agent 侧工具只读文件列表，不返回 Cookie 内容

## 使用

```sh
pnpm install            # 本目录内
pnpm start              # 手动调试（stdio 模式下一般由 DSH 拉起）
```

1. 将 `dsh-bundle/` 作为本地 bundle 安装到 DSH profile（Plugins > Add plugin）
2. 浏览器安装 `cookie-bridge.user.js`，登录 115 并打开任意 115 页面
3. Agent 即可调用 `mcp__drive115__list_files { cid: 0 }` 列根目录

## 已注册工具

| 工具                | 作用                                          | 安全护栏                                                             |
| :------------------ | :-------------------------------------------- | :------------------------------------------------------------------- |
| `list_files`        | 列出目录或全局搜索（`cid`、`search_value`）   | 只读                                                                 |
| `get_cookie_status` | 检查本地 Cookie 配置与桥端口                  | 不返回 Cookie 明文                                                   |
| `trash_files`       | 移入 115 回收站（`/rb/delete`）               | **默认 `dry_run: true`**；仅移入回收站，绝不永久删除；禁止根目录 `0` |
| `move_files`        | 移动文件/目录到 `target_cid`（`/files/move`） | 禁止根目录 `0`、禁止移入自身、支持 `dry_run`                         |
| `rename_files`      | 批量重命名（`/files/batch_rename`）           | 禁止根目录 `0`、过滤 `/ \\ \0` 非法字符、支持 `dry_run`              |
| `create_folder`     | 新建目录（`/files/add`）                      | 校验目录名合法性                                                     |
| `star_files`        | 批量加/取消星标（`/files/star`）              | 禁止根目录 `0`                                                       |

## 安全边界

- 删除仅支持**移入回收站**（`/rb/delete`），无永久删除或清空回收站工具；`trash_files` 默认 `dry_run: true` 预览
- HTTP 桥仅绑定 `127.0.0.1`，不对外网暴露
