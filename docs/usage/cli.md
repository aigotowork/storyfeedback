# CLI 命令参考

## 通用格式

```text
storyfeedback config set url "http://127.0.0.1:6021"
storyfeedback <operation> '<JSON input>' [--url URL] [--context '<JSON context>']
storyfeedback --help
storyfeedback usage [topic]
storyfeedback contract
storyfeedback upload <file> [media-type] [--url URL]
storyfeedback migrate-assets <collection directory>
```

本页的 `storyfeedback` 表示通过 GitHub Release 或源码构建取得的独立 CLI；下载与本地插件归档安装见 [安装与连接](setup.md)。在消费项目根目录的 POSIX shell 中设置：

```sh
storyfeedback() { node /path/to/storyfeedback.cjs "$@"; }
export STORYFEEDBACK_URL=http://127.0.0.1:6021
storyfeedback config set url "$STORYFEEDBACK_URL"
```

配置保存在 `cwd/.local/config/storyfeedback.json`；之后从同一目录运行，使用配置 URL。单次覆盖可用 `storyfeedback list '{}' --url http://127.0.0.1:6022`。URL 和写入上下文不再是位置参数。JSON 外用单引号，动态内容用 `jq -nc --arg` 构造。Windows 用户可以使用 WSL；PowerShell 需要调整引号。

成功时 stdout 输出**操作结果本身**，可直接交给 `jq`；失败时退出码非零，stderr 输出消息。`--help` 是文本，`contract` 是 JSON。CLI 当前不提供 JSON 错误模式；需要错误码时使用 SDK 或 HTTP。

`storyfeedback usage` 返回完整 Agent 快速上手 Markdown，不发网络请求。可选 topic 为 `overview`、`quickstart`、`setup`、`cli`、`scenarios`、`review`、`integrations`、`troubleshooting`、`audit`。例如 `storyfeedback usage audit` 查看全部流程及问题出口，`storyfeedback get --help` 查看单个命令的参数。所有文档内嵌在单文件命令中。

```sh
storyfeedback contract | jq '.operations.addMessage'
storyfeedback get '{"id":"design-review"}' | jq '{id,revision,items,threads}'
storyfeedback upload ./notes.txt text/plain
# 单次覆盖配置 URL；媒体类型在文件之后。
storyfeedback upload ./notes.txt text/plain --url http://127.0.0.1:6022
```

## 30 个共享操作

表中列出输入字段；`?` 表示可选。完整嵌套结构、默认值及限制以 `storyfeedback contract` 为准。

| 操作                    | 输入                                                                                     | 输出关键字段                      |
| ----------------------- | ---------------------------------------------------------------------------------------- | --------------------------------- |
| `list`                  | `{}`                                                                                     | `collections`, `invalid`          |
| `get`                   | `id`                                                                                     | 完整集合                          |
| `create`                | `name`, `id?`, `description?`, `view?`, `viewport?`, `items?`                            | 完整集合                          |
| `rename`                | `id`, `name`                                                                             | 完整集合                          |
| `update`                | `id`, `name?`, `description?`, `view?`, `arrange?`, `order?`, `viewport?`, `applyToAll?` | 完整集合                          |
| `setDescription`        | `id`, `description`                                                                      | 完整集合                          |
| `setView`               | `id`, `view`, `arrange?`, `order?`                                                       | 完整集合                          |
| `setViewport`           | `id`, `viewport`, `applyToAll?`                                                          | 完整集合                          |
| `delete`                | `id`                                                                                     | `id`                              |
| `addItems`              | `collectionId`, `items`, `index?`                                                        | `collection`, `items`             |
| `removeItem`            | `collectionId`, `itemId`                                                                 | `collection`, `item`, `index`     |
| `restoreItem`           | `collectionId`, `item`, `index?`                                                         | `collection`, `item`              |
| `moveItem`              | `collectionId`, `itemId`, `index`                                                        | `collection`, `item`              |
| `reorderItems`          | `collectionId`, `itemIds`                                                                | `collection`                      |
| `setItemNote`           | `collectionId`, `itemId`, `note`                                                         | `collection`, `item`              |
| `setItemViewport`       | `collectionId`, `itemId`, `viewport`                                                     | `collection`, `item`              |
| `setItemHeight`         | `collectionId`, `itemId`, `height`                                                       | `collection`, `item`              |
| `setItemPositions`      | `collectionId`, `positions`                                                              | `collection`, `items`             |
| `listThreads`           | `collectionId?`, `status?`, `author?`, `waitingOn?`, `offset?`, `limit?`                 | `threads`, `total`, `nextOffset?` |
| `addThread`             | `collectionId`, `thread`                                                                 | `collection`, `thread`            |
| `addMessage`            | `collectionId`, `threadId`, `message`                                                    | `collection`, `thread`, `message` |
| `resolveThread`         | `collectionId`, `threadId`                                                               | `collection`, `thread`            |
| `reopenThread`          | `collectionId`, `threadId`                                                               | `collection`, `thread`            |
| `deleteThread`          | `collectionId`, `threadId`                                                               | `collection`                      |
| `restoreThread`         | `collectionId`, `thread`, `index?`                                                       | `collection`, `thread`            |
| `getScreenshot`         | `collectionId`, `threadId`, `messageId?`, `sourceIndex?`                                 | screenshot source                 |
| `getAsset`              | `id`                                                                                     | `asset`, `absolutePath?`          |
| `fillThreadTarget`      | `collectionId`, `threadId`, `facts`                                                      | `collection`, `thread`            |
| `reportThreadMatch`     | `collectionId`, `threadId`, `match`                                                      | `match`                           |
| `reportViewportOptions` | `options`                                                                                | `count`                           |

最后三个操作主要用于预览端观测与目标补全，普通 Agent 处理评论通常无需调用。匹配和视口报告是瞬态数据，不是讨论的持久状态。

## 常用输入结构

```json
{
  "collectionId": "design-review",
  "thread": {
    "anchor": { "type": "collection" },
    "author": "agent",
    "body": "Please review the implemented states."
  }
}
```

这是 `addThread` 输入。`addMessage` 改为 `{collectionId,threadId,message:{author,body,anchor?,sources?}}`。消息和新讨论的 author 为 `agent` 或 `user`。

实例输入示例：

```sh
storyfeedback addItems '{"collectionId":"design-review","items":[{"storyId":"button--primary","note":"Check narrow layout","viewport":{"width":390}}]}'
storyfeedback setItemPositions '{"collectionId":"design-review","positions":[{"itemId":"item-id","position":{"x":40,"y":60}}]}'
storyfeedback setItemHeight '{"collectionId":"design-review","itemId":"item-id","height":600}'
```

示例的 `button--primary`、`item-id` 必须替换为真实 ID。`position:null` 清除指定位置，`height:null` 恢复自动高度，`note:null` 删除注释，`viewport:null` 清除该级视口覆盖。

## 写入上下文

```sh
storyfeedback rename '{"id":"design-review","name":"Checkout review"}' \
  --context '{"expectedRevision":12,"requestId":"task-42-rename-1"}'
```

revision 从最新 `get` 结果读取，不能照抄 12。相同请求重试沿用 requestId 和输入；修改输入或前置 revision 应使用新 requestId。完整并发语义和附件示例见 [快速上手](agent-quickstart.md)。
