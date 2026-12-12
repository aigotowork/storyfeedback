# MCP、SDK 与 HTTP

CLI 足以完成集合和讨论的共享操作。按需选择其他接入方式，不必同时配置所有入口。

## MCP：工具发现、故事搜索与图片

服务地址为 Storybook URL 下的 `/storyfeedback/mcp`，传输为 Streamable HTTP。客户端配置示例：

```json
{ "mcpServers": { "storyfeedback": { "type": "http", "url": "http://127.0.0.1:6021/storyfeedback/mcp" } } }
```

具体配置键以 Agent 客户端为准。连接后先列工具并读 schema，两类工具的参数不同：

| 类型     | 示例                                                             | 调用参数                       | 结构化输出     |
| -------- | ---------------------------------------------------------------- | ------------------------------ | -------------- |
| 共享操作 | `get`, `addMessage`                                              | `{input:{...},context?:{...}}` | `{result:...}` |
| 工作流   | `find_stories`, `get_collection`, `list_threads`, `start_thread` | 工具 schema 声明的直接字段     | 评审摘要       |

例如共享工具 `get` 的参数是 `{"input":{"id":"design-review"}}`。`get_comment_screenshot` 的本地 PNG 会作为 image 返回，远程资源返回 HTTPS 引用。不要将工作流工具名或参数形状套入 CLI。

## SDK：TypeScript 应用集成

```ts
import { StoryfeedbackClient, HttpTransport, HttpAssetClient } from 'storyfeedback/sdk';

const url = 'http://127.0.0.1:6021';
const client = new StoryfeedbackClient(new HttpTransport(url));
const listings = await client.list();
const pending = await client.listDiscussions({ waitingOn: 'agent', limit: 100 });
const review = client.collection('design-review');
const collection = await review.get();

// 使用真实 thread ID；revision 从刚读取的集合取得。
await review
  .thread('thread-id')
  .append(
    { author: 'agent', body: 'Implemented and verified.' },
    { expectedRevision: collection.revision, requestId: 'task-42-reply-1' },
  );

// 仅上传资源；需要将 asset 放入消息 sources 才会出现在讨论中。
const asset = await new HttpAssetClient(url).upload(new Blob(['Notes']), 'notes.txt', 'text/plain');
```

资源方法包括 `collection.instance(id).setHeight/setViewport/annotate/remove` 和 `collection.thread(id).append/resolve/reopen/screenshot`。所有共享操作也可通过 `client.execute(name,input,context)` 调用。SDK 校验输入输出，失败抛 `StoryfeedbackError`；可读取 `code`、`message`、`errors`（字段问题列表）。HTTP 错误包装的字段名为 `details`。

## HTTP：跨语言调用

无需 CLI 的 Agent 指引：`curl -fsS http://127.0.0.1:6021/storyfeedback/usage`。

本地讨论 REST、操作 API 与资源 HTTP 不需要认证或 token，也不会因 Origin 请求头拒绝请求。讨论 REST 使用简洁视图：讨论锚点保存目标信息，消息只在目标不同时返回自己的 `anchor`；附件位于 `messages[].attachments`，截图和文件直接提供 `url`，文档保留引用及偏移而省略完整 markdown。SDK 导出 `threadViewSchema`、请求/响应 schemas 及其推断类型。

```sh
THREADS=http://127.0.0.1:6021/storyfeedback/collections/design-review/threads
curl -fsS "$THREADS?status=open"
curl -fsS "$THREADS" -H 'Content-Type: application/json' -d '{"body":"Please review."}'
curl -fsS "$THREADS/THREAD_ID"
curl -fsS "$THREADS/THREAD_ID/messages" -H 'Content-Type: text/plain' --data-binary 'Implemented and verified.'
curl -fsS -X POST "$THREADS/THREAD_ID/resolve"
curl -fsS "$THREADS/THREAD_ID/reopen" -H 'Content-Type: application/json' -d '{"body":"Needs another pass."}'
```

使用真实讨论 ID。创建和回复返回 201，其余成功返回 200；详情支持 HEAD 并返回 reply/resolve/reopen 动作地址。创建默认 `author:"agent"`、集合锚点；回复支持 JSON 的 `author`、`anchor`、`sources`。resolve/reopen 可空请求体，或提供 `{body,author?}` 先回复再转换状态。回复不会自动 reopen。REST 成功直接返回 `{collectionId,threads}`、`{collectionId,thread,actions}` 或 `{collectionId,thread,message?}`；失败为非 2xx 和 `{error:{code,message}}`。简单 REST 回复没有重试身份；需要并发前置条件和持久重试时使用下方操作 API 的 context。

读取服务的契约：

```sh
curl -fsS http://127.0.0.1:6021/storyfeedback/api
```

执行操作：

```sh
curl -sS http://127.0.0.1:6021/storyfeedback/api \
  -H 'Content-Type: application/json' \
  -d '{"operation":"get","input":{"id":"design-review"}}'
```

成功返回 `{result:...}`；失败返回非 2xx 和 `{error:{code,message,details}}`。写入时可以在请求顶层添加 `context`，语义与 CLI 的 `--context '<JSON>'` 一致。SDK 来自本地安装的插件归档，安装步骤见 [安装与连接](setup.md)。

上传二进制到 `POST /storyfeedback/assets`：Content-Type 为实际媒体类型，`x-storyfeedback-file-name` 为 URL 编码文件名，请求体为原始字节。响应是完整 asset 对象。通过 `GET /storyfeedback/assets/:id` 获取本地字节。优先使用 CLI upload 或 HttpAssetClient，减少手动构造元数据。

资源 ID 为毫秒时间戳加扩展名，例如 `1797053269346.png`；本地路径严格为 `assets/<id>`。仓库以原子发布避免碰撞，并验证文件字节数与元数据一致。
