# 按场景使用

以下示例假设已按 [安装与连接](setup.md) 准备独立 `storyfeedback`，并在当前项目目录用 `config set url` 保存服务 URL。`$STORYFEEDBACK_URL` 用于生成浏览器链接；CLI 默认读取配置，需要单次覆盖时用 `--url URL`。`design-review`、`thread-id` 等是占位标识，请用 API 返回的真实 ID 替换。

## 场景一：把本次改动的多个状态交给用户评审

1. 从 `/index.json` 查出相关 stories 的 ID 和源文件。
2. 创建集合时一次传入相关 states 和评审说明。
3. 返回集合链接，用户可直接选元素留言。

```sh
storyfeedback create '{"id":"design-review","name":"Checkout review","description":"Review desktop and narrow states","view":"rows","items":[{"storyId":"checkout--desktop"},{"storyId":"checkout--mobile","viewport":{"width":390}}]}'
printf '%s/?path=/story/storyfeedback-collection-design-review--collection\n' "$STORYFEEDBACK_URL"
```

如果集合已存在，先读取它，再用 `addItems` 补充相关实例；不要删除用户已有评审。

## 场景二：处理用户指出的问题

```sh
storyfeedback listThreads '{"collectionId":"design-review","waitingOn":"agent","limit":100}'
storyfeedback get '{"id":"design-review"}'
```

查看每条消息自己的 anchor/sources，定位源码和当前状态，修改并验证，然后：

```sh
storyfeedback addMessage '{"collectionId":"design-review","threadId":"thread-id","message":{"author":"agent","body":"Adjusted the narrow-layout spacing in Checkout.tsx and verified the 390px story."}}' --context '{"requestId":"task-42-feedback-1"}'
storyfeedback resolveThread '{"collectionId":"design-review","threadId":"thread-id"}'
```

正文必须反映实际工作，不能照抄未经执行的验证结论。列表有 `nextOffset` 时继续取下一页。

## 场景三：不确定设计意图，需要用户决定

```sh
storyfeedback addThread '{"collectionId":"design-review","thread":{"anchor":{"type":"collection"},"author":"agent","body":"Should the empty state show a create action or only explanatory text?"}}'
```

如果针对具体 story，使用 `{type:"story",itemId,storyId}` 锚点。保持 open，把链接发给用户；等待 `listThreads` 显示用户的新回复。不要为“等回复”而 resolve。

## 场景四：确认用户截图与代码引用

从 `get` 结果选择截图所在的真实 message ID，调用 `getScreenshot` 和 `getAsset`。同机 Agent 可读取 `absolutePath`，跨机器通过 `/storyfeedback/assets/:id` 下载。

截图上的数字是阅读辅助；通过 markers 的稳定 thread/message ID 回到讨论。源代码证据可以附于回复：

```sh
storyfeedback addMessage '{"collectionId":"design-review","threadId":"thread-id","message":{"author":"agent","body":"The layout rule is defined here.","sources":[{"type":"code","file":"src/Checkout.tsx","line":42}]}}'
```

文件和行号应来自实际阅读。完整上传步骤见 [快速上手：附件](agent-quickstart.md#6-读取截图和上传附件)。

## 场景五：批量调整集合以比较响应式状态

```sh
storyfeedback update '{"id":"design-review","view":"grid","arrange":true,"viewport":{"width":390},"applyToAll":true}'
```

这是一次原子修改：重新排列并清除实例覆盖，使集合统一使用新视口。会改变用户已保存的布局；只有任务需要时才执行。单个实例使用 `setItemViewport`、`setItemHeight`，保留其他实例设置。

## 场景六：修改后仍需讨论，或重新打开问题

```sh
storyfeedback reopenThread '{"collectionId":"design-review","threadId":"thread-id"}'
storyfeedback addMessage '{"collectionId":"design-review","threadId":"thread-id","message":{"author":"agent","body":"The updated state exposes a second issue; please review the new result."}}'
```

追加消息不会自动重开讨论。删除实例也不会删除对应讨论；用户反馈仍可以通过 story 和源文件定位。
