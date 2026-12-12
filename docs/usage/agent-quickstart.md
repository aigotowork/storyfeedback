# Agent 快速上手：以 CLI 完成 Storyfeedback 评审闭环

本文是 Agent 的单篇操作入口：发现 stories、建立评审集合、读取用户反馈及附件、修改代码、回复和关闭讨论。CLI、SDK、HTTP 与 MCP 使用同一套操作契约；默认选择 CLI，只有需要 MCP 的故事搜索或图片返回能力时才连接 MCP。

## 1. 准备与连接

要求 Node.js >= 22.12、Storybook 11、React + Vite。Storyfeedback 需要 **Storybook dev server**，静态 Storybook 没有写入 API 或 MCP 服务。

在消费项目安装并注册插件：

```sh
npm install -D /path/storyfeedback-<version>.tgz
```

```ts
// .storybook/main.ts（保留项目已有配置与插件）
import type { StorybookConfig } from '@storybook/react-vite';
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(js|jsx|ts|tsx)'],
  addons: ['storyfeedback'],
};
export default config;
```

从 [GitHub Releases](https://github.com/aigotowork/storyfeedback/releases) 取得可用版本的 `storyfeedback.cjs` 和 `storyfeedback-<version>.tgz`，并按 `SHA256SUMS` 检查文件。上方安装命令中的版本应替换为实际下载版本。没有对应发布时，在源码目录执行 `pnpm install`、`pnpm build`、`pnpm pack`，使用 `dist/storyfeedback.cjs` 和生成的本地插件归档。完整步骤见 [安装与连接](setup.md)。启动项目已有的 Storybook 命令，确认实际端口；下文以 6021 为例。

以下命令在消费项目根目录使用 POSIX shell、`jq` 和独立 CLI：

独立 `storyfeedback.cjs` 无需安装 CLI 依赖。`storyfeedback usage` 就是本文，`storyfeedback usage scenarios` 是场景手册。`jq` 和 curl 仅用于 shell 编排，不是 CLI 的运行依赖。

```sh
export STORYFEEDBACK_URL=http://127.0.0.1:6021
storyfeedback() { node /path/to/storyfeedback.cjs "$@"; }
storyfeedback config set url "$STORYFEEDBACK_URL"
storyfeedback --help
storyfeedback contract > /tmp/storyfeedback-contract.json
curl -fsS "$STORYFEEDBACK_URL/storyfeedback/api" | jq '.version'
storyfeedback list '{}'
```

配置写入 `cwd/.local/config/storyfeedback.json`。后续从同一项目目录运行，默认使用配置 URL；单次覆盖用 `--url URL`。`storyfeedback contract` 是本地 CLI 契约；`GET /storyfeedback/api` 是运行中服务契约。版本不一致时先更新 CLI 与插件并重启服务。CLI 成功时 stdout 是操作结果 JSON，失败时 stderr 是错误消息且退出码非零；它不输出 HTTP 的 `{result: ...}` 包装。完整语法：

```text
storyfeedback config set url "http://127.0.0.1:6021"
storyfeedback <operation> '<JSON input>' [--url URL] [--context '<JSON context>']
storyfeedback contract
storyfeedback upload <file> [media-type] [--url URL]
storyfeedback migrate-assets <collection directory>
```

## 2. 先掌握五个标识

| 标识                     | 用途                                                     |
| ------------------------ | -------------------------------------------------------- |
| `collectionId`           | 集合 ID，例如 `design-review`；部分集合操作使用字段 `id` |
| `storyId`                | Storybook story ID，从运行中的 `/index.json` 获取        |
| `itemId`                 | story 在集合内的一次放置；同一 story 可放置多次          |
| `threadId` / `messageId` | 讨论和消息的持久 ID                                      |
| `asset.id`               | 独立二进制资源 ID，用于获取图片或附件                    |

界面的 `1.1`、`1.2` 是显示编号，不能作为 API ID。讨论始终有非空 `messages`，首条和后续消息结构相同；不存在单独的 `replies` 数组。

## 3. 发现 stories 并建立集合

CLI 的共享操作不包含故事搜索；使用 Storybook 索引发现准确 ID，不要凭组件名猜测：

```sh
curl -fsS "$STORYFEEDBACK_URL/index.json" > /tmp/storyfeedback-index.json
jq '[.entries[] | select(.type == "story") | {id, title, name, importPath}]' /tmp/storyfeedback-index.json
STORY_ID=$(jq -r '[.entries[] | select(.type == "story")][0].id' /tmp/storyfeedback-index.json)
test -n "$STORY_ID" && test "$STORY_ID" != null
CREATE_INPUT=$(jq -nc --arg story "$STORY_ID" '{id:"agent-quickstart-review",name:"Agent quickstart review",view:"grid",items:[{storyId:$story}]}')
storyfeedback create "$CREATE_INPUT" --context '{"requestId":"quickstart-create-1"}' > /tmp/storyfeedback-created.json
ITEM_ID=$(jq -r '.items[0].id' /tmp/storyfeedback-created.json)
printf '%s/?path=/story/storyfeedback-collection-agent-quickstart-review--collection\n' "$STORYFEEDBACK_URL"
```

实际任务应选择相关的全部 states，而非索引中的第一项。示例使用独立集合 `agent-quickstart-review`；已存在且不是本次任务创建的同名集合时，请改用新的 ID。

排列只有 `grid`、`rows`、`columns`。`view` 决定未定位实例的自动排列；`arrange:true` 才清除保存的位置并重新排列。组合修改使用一次 `update`：

```sh
storyfeedback update '{"id":"agent-quickstart-review","description":"Review implementation and responsive states","view":"rows","arrange":true,"viewport":{"width":390}}'
storyfeedback setItemHeight "$(jq -nc --arg item "$ITEM_ID" '{collectionId:"agent-quickstart-review",itemId:$item,height:600}')"
```

`setItemHeight` 的 `height:null` 恢复自动高度。`setItemViewport` 的 `viewport:null` 删除实例覆盖。`setViewport` 配合 `applyToAll:true` 清除实例视口覆盖。精确字段及限制从契约查询：

```sh
jq '.operations.setItemPositions' /tmp/storyfeedback-contract.json
```

## 4. 读取用户反馈，找到真实代码

```sh
storyfeedback listThreads '{"waitingOn":"agent","limit":100}' > /tmp/storyfeedback-pending.json
jq '.threads[] | {collectionId, thread}' /tmp/storyfeedback-pending.json
```

`waitingOn:"agent"` 表示未解决且最后发言者为 user；`author` 过滤最初发言者。结果有 `total`、可选 `nextOffset`，存在 `nextOffset` 时继续传入该 `offset`，直到没有下一页。分页不是并发写入下的快照；处理前重新读取集合。

```sh
storyfeedback get '{"id":"agent-quickstart-review"}' > /tmp/storyfeedback-current.json
```

逐条读取消息正文、`sources` 和有效锚点（消息 `anchor` 优先，否则使用讨论 `anchor`）：

- `collection`：集合级问题。
- `story`：通过 `itemId`、`storyId` 找对应实例和 story 源文件。
- `element`：读取 `target.storyId`、`importPath`、`selector`、HTML、role/name、文本，以及可选的 `component.source`、`component.usage` 和 `snapshot`。后者记录选择时状态，不是整个 story 的 args。
- `sources` 可包含 DOM、React、代码位置、Markdown 引用、文件和截图。截图 marker 的 `threadId`、`messageId` 是稳定关联。

先检查源文件和当前渲染状态，再改代码并运行相关检查。选择器可能失效或匹配多个元素，不要自动认定第一个匹配就是用户所指。MCP 摘要的 `location.match` 是页面最近观测结果；`unchecked` 代表尚未观测，不代表目标不存在。CLI 原始集合不包含这些瞬态匹配摘要。

## 5. 提问、回复和完成讨论

新建针对 story 的讨论，保存返回的 ID：

```sh
THREAD_INPUT=$(jq -nc --arg item "$ITEM_ID" --arg story "$STORY_ID" '{collectionId:"agent-quickstart-review",thread:{anchor:{type:"story",itemId:$item,storyId:$story},author:"agent",body:"Please review this state. Is the narrow layout correct?"}}')
storyfeedback addThread "$THREAD_INPUT" --context '{"requestId":"quickstart-thread-1"}' > /tmp/storyfeedback-thread.json
THREAD_ID=$(jq -r '.thread.id' /tmp/storyfeedback-thread.json)
MESSAGE_INPUT=$(jq -nc --arg thread "$THREAD_ID" '{collectionId:"agent-quickstart-review",threadId:$thread,message:{author:"agent",body:"Verified the narrow layout and recorded the result."}}')
storyfeedback addMessage "$MESSAGE_INPUT" --context '{"requestId":"quickstart-message-1"}'
LIFECYCLE_INPUT=$(jq -nc --arg thread "$THREAD_ID" '{collectionId:"agent-quickstart-review",threadId:$thread}')
storyfeedback resolveThread "$LIFECYCLE_INPUT"
storyfeedback reopenThread "$LIFECYCLE_INPUT"
```

真实任务中回复具体改动、文件位置、验证结果和剩余疑问；只在问题已完成时 resolve。追加消息不会隐式 reopen。正文上限 10,000 字符。后续消息也可携带自己的 `anchor` 和 `sources`。

### 并发与重试

先 `get` 读取当前 `revision`，通过写操作的 `--context '<JSON>'` 传入上下文：

```json
{ "expectedRevision": 12, "requestId": "task-123-reply-1" }
```

`expectedRevision` 是并发前置条件；冲突后重新读取并理解新状态。`requestId` 是持久重试身份：丢失响应时，使用相同操作、输入和上下文重试，避免重复消息或实例；不能用同一个 ID 提交不同输入。重新读取后改变命令或 revision 时，使用新的 requestId。不要给每次网络重试随机生成新 ID。

## 6. 读取截图和上传附件

```sh
# 使用真实 collection/thread/message ID；messageId 可省略，默认读取首条消息
storyfeedback getScreenshot '{"collectionId":"collection","threadId":"thread-45e6c99ec621","messageId":"reply-b58e772ea18c"}' > /tmp/storyfeedback-screenshot.json
ASSET_ID=$(jq -r '.asset.id' /tmp/storyfeedback-screenshot.json)
storyfeedback getAsset "$(jq -nc --arg id "$ASSET_ID" '{id:$id}')"
```

上面的截图 ID 来自本工作区的试用数据；其他项目需从 `get` 的 `messages[].sources` 选择真实截图。`getScreenshot` 的 `sourceIndex` 是该消息内截图列表的零基索引。`getAsset` 的 `absolutePath` 位于 **Storybook 服务所在机器**；Agent 与服务同机时可用图片/文件工具直接读取。远程资源使用 `asset.location.url`。跨机器读取本地资源使用 HTTP：

```sh
curl -fsS "$STORYFEEDBACK_URL/storyfeedback/assets/$ASSET_ID" -o /tmp/storyfeedback-screenshot.png
```

上传普通附件后，把返回的完整资源对象附到消息，不要嵌入 base64，也不要只传文件路径：

```sh
printf 'Verification notes\n' > /tmp/storyfeedback-notes.txt
storyfeedback upload /tmp/storyfeedback-notes.txt text/plain > /tmp/storyfeedback-upload.json
ATTACH_INPUT=$(jq -nc --arg thread "$THREAD_ID" --slurpfile asset /tmp/storyfeedback-upload.json '{collectionId:"agent-quickstart-review",threadId:$thread,message:{author:"agent",body:"Attached verification notes.",sources:[{type:"file",name:$asset[0].name,mediaType:$asset[0].mediaType,size:$asset[0].size,asset:$asset[0]}]}}')
storyfeedback addMessage "$ATTACH_INPUT" --context '{"requestId":"quickstart-attachment-1"}'
```

文件上限 6,000,000 字节。截图 source 要求 PNG，并需真实 `width`、`height`、`capturedAt`、`markers`；不能把普通文件引用改个 type 就当截图。上传本身不会创建评论。资源保存在集合目录下的 `assets/`，提交集合时一起提交资源。

## 7. SDK、HTTP 和 MCP 的对应入口

### SDK：需要 TypeScript 集成时

```ts
import { StoryfeedbackClient, HttpTransport } from 'storyfeedback/sdk';
const client = new StoryfeedbackClient(new HttpTransport('http://127.0.0.1:6021'));
const pending = await client.listDiscussions({ waitingOn: 'agent' });
const collection = client.collection('agent-quickstart-review');
const current = await collection.get();
// 替换为真实讨论 ID
await collection
  .thread('thread-id')
  .append(
    { author: 'agent', body: 'Implemented and verified.' },
    { expectedRevision: current.revision, requestId: 'task-123-reply-1' },
  );
```

`client.execute(operation,input,context)` 覆盖全部共享操作。资源对象提供 `collection.instance(id)` 和 `collection.thread(id)`；二进制上传使用同一 SDK 导出的 `HttpAssetClient`。

### HTTP：不使用 Node 客户端时

本地 REST 可直接读取和处理讨论，无需认证或 token，也没有 Origin 拦截：

```sh
THREADS="$STORYFEEDBACK_URL/storyfeedback/collections/agent-quickstart-review/threads"
curl -fsS "$THREADS?status=open"
curl -fsS "$THREADS/$THREAD_ID"
curl -fsS "$THREADS/$THREAD_ID/messages" -H 'Content-Type: text/plain' --data-binary 'Implemented and verified.'
curl -fsS -X POST "$THREADS/$THREAD_ID/resolve"
curl -fsS -X POST "$THREADS/$THREAD_ID/reopen"
```

详情返回 `{collectionId,thread,actions}`；读取 `thread.messages[].attachments` 中的文件/截图 URL。目标由讨论 anchor 提供；消息仅在目标不同时返回 anchor，空 text、重复目标证据和文档完整 markdown 会省略。创建讨论可 POST 到 `$THREADS`，JSON 为 `{body,author?,anchor?,sources?}`，默认 Agent 作者和集合锚点。resolve/reopen 可附 JSON `{body,author?}`，先回复再转换状态。REST 回复不提供持久重试身份，网络结果不明时先重新读取；需要 requestId 的操作使用下方操作 API。

资源 ID 形如 `1797053269346.png`，本地文件为 `assets/<id>`；不接受历史哈希 ID 或哈希 `.bin` 路径。

```sh
curl -fsS "$STORYFEEDBACK_URL/storyfeedback/api" -H 'Content-Type: application/json' \
  -d '{"operation":"get","input":{"id":"agent-quickstart-review"}}'
```

HTTP 成功返回 `{result: ...}`，失败返回非 2xx 和 `{error:{code,message,details}}`。CLI 当前仅把错误消息写入 stderr；需要结构化错误码时使用 HTTP 或 SDK 的 `StoryfeedbackError.code`。

### MCP：需要工具发现、摘要和图片时

在支持 Streamable HTTP 的 Agent 客户端注册：

```json
{ "mcpServers": { "storyfeedback": { "type": "http", "url": "http://127.0.0.1:6021/storyfeedback/mcp" } } }
```

不同客户端配置字段可能不同，保持 URL 与传输方式一致。连接后列出工具并阅读其 input/output schema：

- 共享操作工具与 CLI 同名，例如 `get`、`addMessage`，参数为 `{input:{...},context?:{...}}`，结构化结果为 `{result:...}`。
- 工作流工具如 `find_stories`、`get_collection`、`list_threads`、`start_thread`、`get_comment_screenshot` 使用各自公开的直接参数和摘要输出，不套共享操作的 envelope。
- `get_comment_screenshot` 可把本地 PNG 作为 MCP image 返回；远程截图返回 HTTPS 引用。

不要把 MCP 的 `start_thread` 参数直接传给 CLI `addThread`。共享模型一致，但工作流适配器的输入形状不同。

## 8. 故障处理与收尾

先检查 `list` 的 `invalid`，再处理 `listThreads`；无效集合不会出现在全局讨论结果中。`waitingOn:"agent"` 为空也不代表所有问题完成：末条是 Agent 的 open 讨论等待用户，应额外检查 `status:"open"`。关闭前重新读取最新消息，确认没有遗漏并发新要求。

资源为远程 HTTPS 引用时，直接使用 source.asset.location.url；getAsset 用于服务本地资源仓库，不保证可解析未注册的远程 ID。完整错误决策与恢复路径见 [流程审查](workflow-audit.md)，或运行 `storyfeedback usage audit`。

- 连接失败：确认 dev server 与 URL/端口，先请求 `/storyfeedback/api`。
- 页面空白：检查首页引用脚本是否 404。并行 Storybook 任务可能覆盖同一项目的 manager 构建目录；停止冲突任务后重启 dev server。仅 API 成功不足以证明页面可用。
- CLI 非零退出：读取 stderr；通过 contract 检查字段、ID、限制。不要忽略失败后继续 resolve。
- 冲突或超时：按“并发与重试”处理，不直接覆写集合 JSON。
- 无匹配目标：保留讨论，检查代码或请用户重新定位。
- 历史附件/排列：停服、备份目录，运行 `storyfeedback migrate-assets <directory>`。该命令提取嵌入附件并转换历史 canvas 排列；不要用它推断所有旧 schema 都能自动升级。

完成后给用户集合链接、改动摘要和实际验证结果。保留真实评审数据。仅在明确清理本文创建的演示集合时执行：

```sh
storyfeedback delete '{"id":"agent-quickstart-review"}' --context '{"requestId":"quickstart-delete-1"}'
```

删除集合不会自动清理已上传资源。全部操作与字段以 `storyfeedback contract` / `/storyfeedback/api` 为准；更多场景见 [使用入口](README.md)，领域与持久化细节见 [domain-contract.md](../domain-contract.md)。
