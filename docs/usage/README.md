# Storyfeedback 使用指南

Storyfeedback 把 Storybook stories 组织为可视化评审集合。用户在界面中选中元素、留言或附图；Agent 读取定位信息、修改代码、回复验证结果，形成同一个评审闭环。

已有集合时可直接使用本地零认证 REST：`GET /storyfeedback/collections/:collectionId/threads?status=open` 列出讨论，`GET /:threadId` 获取详情及动作地址，`POST /:threadId/messages` 用文本或 JSON 回复，`POST /:threadId/resolve` 或 `/reopen` 转换状态。完整路径均接在 threads 后。无需 token，无 Origin 拦截；简洁视图使用 `attachments[].url`，目标信息由讨论 anchor 提供。资源使用毫秒时间戳加扩展名 ID，例如 `1797053269346.png`，路径为 `assets/<id>`。完整示例见 [HTTP 集成](integrations.md#http跨语言调用)。

从 [GitHub Releases](https://github.com/aigotowork/storyfeedback/releases) 取得可用的 `storyfeedback.cjs` 和插件归档 `storyfeedback-<version>.tgz`；尚无对应发布时使用 [源码构建](setup.md)。独立命令只需 Node.js >= 22.12，依赖和本文档已内嵌。直接运行 `node /path/to/storyfeedback.cjs usage` 阅读完整快速上手，或加 `usage scenarios` 查看场景。

## 我应该读哪篇？

| 你的目标                                         | 从这里开始                                        |
| ------------------------------------------------ | ------------------------------------------------- |
| Agent 第一次接入，读一篇就开始工作               | [Agent 快速上手（CLI 优先）](agent-quickstart.md) |
| 安装插件、启动服务、确认连接正常                 | [安装与连接](setup.md)                            |
| 复制命令、查命令格式与返回值                     | [CLI 命令参考](cli.md)                            |
| 按任务选择操作：建评审、处理评论、询问用户、附图 | [场景手册](scenarios.md)                          |
| 用鼠标评审、选元素、评论、截图                   | [界面使用](review-ui.md)                          |
| 接 MCP、写 SDK 集成或直接调用 HTTP               | [MCP、SDK 与 HTTP](integrations.md)               |
| 空白页、连接失败、冲突、旧数据                   | [故障处理与数据管理](troubleshooting.md)          |

## 推荐的 Agent 工作顺序

完整场景、30个接口衔接、错误恢复和人工交接路径见 [用户与 Agent 使用流程审查](workflow-audit.md)，也可运行 `storyfeedback usage audit`。

1. 安装本地插件归档并启动 Storybook dev server，在项目根目录用 `storyfeedback config set url "http://127.0.0.1:6021"` 保存实际服务 URL，调用 `list` 确认连接。
2. 从 `/index.json` 找真实 story ID，建立或读取任务相关集合。
3. 用 `listThreads` 获取等待 Agent 的讨论，读取全部消息和证据。
4. 根据锚点和源文件定位代码，完成改动并验证界面。
5. 用 `addMessage` 回复实际结果；问题完成后调用 `resolveThread`。
6. 给用户集合链接，等待下一轮反馈。

## 一段可放入 Agent 项目指引的说明

> 本项目使用 Storyfeedback 做 Storybook 评审。先运行独立 CLI 的 `storyfeedback usage`，或阅读 `docs/usage/agent-quickstart.md`。在项目根目录用 `config set url` 保存实际服务 URL，再查询契约、stories 和等待 Agent 的讨论。URL 单次覆盖用 `--url`，写上下文用 `--context '<JSON>'`。不要直接编辑集合 JSON。读取消息自己的 anchor 和 sources，回复具体改动及验证结果，完成后才 resolve。网络重试保留 requestId；冲突后重新读取状态。

消费项目安装后，指南位于 `node_modules/storyfeedback/docs/usage/`。开发源码中的架构与持久化说明位于 [领域契约](../domain-contract.md)，无需先读架构文档才能使用。
