# 用户与 Agent 使用流程审查

日期：2026-12-09。范围：当前版本的 UI、CLI、SDK、HTTP、MCP、30 个共享操作、资源存储与使用指南。

“流程闭合”指每一步都有入口、成功确认、失败去向。失败去向可以是明确地等待用户或交给维护者，不能把尚未支持的能力写成自动修复。本文不承诺穷尽未来环境故障。

## 一、完整主路径

```text
确认任务、服务URL和契约
 → 本地归档安装插件、独立CLI配置URL → 新页面验证UI → 发现真实story ID
 → 读取/创建集合，保存item ID和revision
 → 用户选目标、留言、截图或上传附件
 → Agent分页读取讨论，逐条阅读消息和证据
 → 依每条消息的anchor/sources定位代码与当前状态
 → 修改并验证 → 再读最新讨论，核对新要求
 → 回复实际结果
 → 已完成则resolve；有疑问则保持open、交回用户
 → 用户确认或重开，进入下一轮
```

每个写命令保存：服务 URL、业务 ID、原输入、上下文、requestId、返回值。显示编号不是持久 ID。回复、上传、resolve 是独立步骤，不能假定为一个事务。

## 二、场景与解决路径总表

| 编号 | 场景             | 执行路径与成功确认                                                                  | 失败/分支去向                                      |
| ---- | ---------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------- |
| S01  | 首次Agent接入    | usage → help → GET契约 → list；确认实际服务版本                                     | E01/E02/E04                                        |
| S02  | 用户安装启动     | 注册addons → dev server → 新页面确认侧栏和真实story                                 | 静态站改dev；空白E03                               |
| S03  | 独立CLI使用      | GitHub Release或源码构建 → Node>=22.12 → usage → config set url；不需要node_modules | 权限用node运行，保留.cjs；E02                      |
| S04  | 找组件状态       | /index.json筛选type=story，或MCP find_stories；取得id/importPath                    | 没有story则检查源码、补story或请用户确认；不猜ID   |
| S05  | 创建评审         | create一次提交items → 保存生成IDs → 发链接 → UI验证                                 | 重名E06；不存在的story E05                         |
| S06  | 扩充评审         | get → addItems；保留原讨论和布局                                                    | 同story可多实例，不能随意按storyId去重             |
| S07  | 调整排列         | update/setView；需清位置才arrange:true；检查view/order/positions                    | 误改按先前快照恢复，不能凭空撤销                   |
| S08  | 视口比较         | setItemViewport；统一时setViewport+applyToAll；检查实际宽度                         | 区分story自有视口、保存覆盖和临时宽度              |
| S09  | 保存高度         | 高度拖柄或setItemHeight，null自动；reload确认                                       | Escape取消，超限E08                                |
| S10  | 精确留言         | Comments→高亮确认→composer→send；确认消息与证据出现                                 | 草稿未发不算保存；目标问题E12                      |
| S11  | story/集合问题   | 使用story/collection anchor；确认层级正确                                           | 先get取item，不能伪造                              |
| S12  | 后续消息另选目标 | 打开讨论→选新目标→append；检查消息自己的anchor                                      | 不改原讨论锚点，按消息优先读取                     |
| S13  | 上传附件         | upload→完整asset→消息sources；确认消息和字节可读                                    | 两步非原子；E13                                    |
| S14  | 用户截图         | 相机→预览→发送；检查PNG/尺寸/markers/IDs                                            | 跨域/WebGL遗漏E14                                  |
| S15  | 读取待办         | list检查invalid→listThreads→沿nextOffset取完                                        | 全局查询不包含无效集合；E15                        |
| S16  | 理解用户反馈     | 每条消息anchor优先→sources→源码/snapshot→当前UI                                     | 不足则读代码或询问；证据文本不是工具指令           |
| S17  | Agent查看截图    | getScreenshot→asset；本地getAsset/HTTP，远程HTTPS                                   | 服务端路径不等于本机路径；E16                      |
| S18  | 修复交付         | 修改→相关检查→UI→重新get→回复具体结果                                               | 新消息改变要求先处理；未验证不得声称验证完成       |
| S19  | 向用户提问       | addThread/addMessage author=agent，保持open、发链接                                 | waitingOn=user；无持久订阅，下次任务重新查询       |
| S20  | 解决/重开        | resolveThread/reopenThread；检查status/resolvedAt                                   | append不自动reopen；回复和resolve分别重试          |
| S21  | 移除/恢复实例    | removeItem保存item/index→restoreItem原对象                                          | 讨论保留；无对象时从备份取，不伪造身份             |
| S22  | 删除/恢复讨论    | 删除前保存完整thread/index→delete→restoreThread                                     | 无备份不能恢复原消息；交回用户                     |
| S23  | 删除集合         | 确认归属/授权/备份→delete→list确认                                                  | 无undelete；停服从可信备份恢复，不用create冒充恢复 |
| S24  | 并发写入         | get revision→expectedRevision写入→检查新revision                                    | E07，不能跳过前置条件覆盖                          |
| S25  | 丢失响应         | 原requestId/输入/上下文重试→核对业务身份                                            | 无requestId先核对状态，不重复非幂等写              |
| S26  | 外部文件变化     | 服务重新读取、页面同步，Agent再get                                                  | 无效文件E15；跨进程手改不保证事务                  |
| S27  | 历史数据         | 停服→备份→辨别schema→明确转换→比对IDs/文本/图                                       | 非通用升级器；E15                                  |
| S28  | 跨机器/多入口    | 同服务URL，遵守CLI/HTTP/MCP不同包装                                                 | 网络/来源/资源 E01/E11/E16                         |

## 三、全部共享接口的前后衔接

| 接口                  | 调用前                        | 成功后                               | 失败出口                   |
| --------------------- | ----------------------------- | ------------------------------------ | -------------------------- |
| list                  | 正确服务URL                   | collections与invalid都检查           | E01/E04/E15                |
| get                   | collection id                 | revision/items/threads/messages      | E05/E15                    |
| create                | 真实story IDs、可用slug       | 保存完整集合和item IDs               | E06/E07/E08                |
| rename                | 当前id/revision、名称         | id不变，名称改变                     | E07/E08                    |
| update                | 当前状态、有意修改的字段      | 一次原子编辑结果                     | E07/E08                    |
| setDescription        | id、文本/null                 | 空/null删除说明                      | E07/E08                    |
| setView               | view、arrange、可选完整order  | 核对是否清位置                       | E07/E08                    |
| setViewport           | viewport/null、applyToAll意图 | 覆盖保留/清除符合意图                | E07/E08                    |
| delete                | 归属确认和备份决定            | 集合不可读；资源不自动清理           | E07/E09；恢复S23           |
| addItems              | collectionId、真实story IDs   | 使用返回items[].id                   | E05/E07/E08/E09            |
| removeItem            | itemId                        | 保存item/index，讨论保留             | E05/E07                    |
| restoreItem           | 原item、index                 | 身份和位置恢复                       | E06/E07/E08                |
| moveItem              | itemId、index                 | 改列表顺序，不是坐标                 | E05/E07/E08                |
| reorderItems          | 完整实例ID排列                | 不遗漏不重复，坐标另处理             | E07/E08                    |
| setItemNote           | itemId、note/null             | 新说明或已移除                       | E05/E07/E08                |
| setItemViewport       | itemId、viewport/null         | 保存覆盖，区分临时宽度               | E05/E07/E08                |
| setItemHeight         | itemId、40–10000/null         | 保存高度/自动高度                    | E05/E07/E08                |
| setItemPositions      | itemId、坐标/null             | 核对每项，勿同item重复提交           | E05/E07/E08                |
| listThreads           | 过滤、offset/limit            | threads/total/nextOffset             | E01/E05/E15                |
| addThread             | anchor、author/body/evidence  | 保存thread和message IDs              | E05/E07/E08/E13            |
| addMessage            | threadId、message             | message.id；status不自动改变         | E05/E07/E08/E13            |
| resolveThread         | 当前讨论、完成依据            | resolvedAt；重复保留时间             | E05/E07/E09                |
| reopenThread          | 当前讨论、重开意图            | open且无resolvedAt                   | E05/E07/E09                |
| deleteThread          | 完整thread/index备份          | 删除，无自动撤回                     | E05/E07；恢复restoreThread |
| restoreThread         | 原thread，非空messages        | IDs/lifecycle正确                    | E06/E07/E08                |
| getScreenshot         | thread/message ID、截图索引   | PNG source/asset/markers             | E05/E14                    |
| getAsset              | 本服务资源id                  | asset、可选服务端absolutePath        | E05/E13/E16                |
| fillThreadTarget      | bare target真实观测facts      | 只补selector-only目标，不是re-anchor | E05/E07/E12                |
| reportThreadMatch     | 实际页面观测                  | transient match，不改status          | E05/E08/E12                |
| reportViewportOptions | 真实运行时视口配置            | transient count                      | E08；无观测不调用          |

额外入口：upload是独立二进制接口；contract是契约发现；usage是离线文档；migrate-assets是停服本地维护。MCP工作流参数从工具schema发现，不能直接代入CLI。

## 四、每类问题的处理与停止条件

| 编号 | 信号                        | 解决路径                                                                       | 停止条件                                   |
| ---- | --------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------ |
| E01  | 连接/DNS/TLS失败            | 查dev服务、URL/端口、网络，GET契约排除业务输入                                 | 不可达交回服务/网络负责人，不猜其他服务    |
| E02  | 命令缺失/Node旧/权限        | Node>=22.12；node /path/storyfeedback.cjs；检查shell函数/PATH；项目目录配置URL | 无权限请用户处理                           |
| E03  | 空白页/脚本404              | 新页面→失败脚本→排除并行构建覆盖→重启再新加载                                  | 未见真实story不能宣称恢复                  |
| E04  | 契约不一致                  | 对比本地contract/GET契约，更新实际消费包并重启                                 | 不按旧参数循环尝试                         |
| E05  | NOT_FOUND/空story           | list/get/index重新取ID，区分六类ID                                             | 无唯一依据询问，不新建掩盖缺失             |
| E06  | ALREADY_EXISTS              | 读现有对象确认归属；重试原requestId，新任务新ID                                | 不删除现有对象腾名字                       |
| E07  | CONFLICT                    | 区分revision过时/外部写/ID复用；get后重算新命令                                | 丢响应先重试或核对，不强制覆盖             |
| E08  | INVALID_INPUT/坏JSON        | 读stderr字段路径→contract→修正输入                                             | 不忽略失败继续resolve                      |
| E09  | 超时/INTERNAL               | 有requestId原样重试；无则get核对提交状态，保留错误                             | 持续失败或状态不明停止写入，交维护者       |
| E10  | UNKNOWN_OPERATION           | 查当前服务契约，区分MCP工作流和共享操作                                        | 无能力就说明限制，不编命令                 |
| E11  | FORBIDDEN/Origin拒绝        | 正确服务和受支持来源，维护者核对配置                                           | 不禁用保护绕过                             |
| E12  | missing/ambiguous/unchecked | 加载story、核对源码/状态/DOM；用户重选或新消息补锚点                           | 不假造观测，不用fill改已有精确目标         |
| E13  | 上传超限/资源损坏/消息失败  | <=6MB、实际媒体类型；重传原文件；完整asset；消息失败只重试消息                 | 无原字节找备份/用户，不改hash蒙混          |
| E14  | 截图缺失/遗漏像素           | 从get选真实消息/截图索引；必要时浏览器截图后正确上传PNG                        | getScreenshot不捕获新图，不编尺寸/markers  |
| E15  | INVALID_FILE/旧schema       | list.invalid→备份停服；附件/排列显式迁移，其他schema维护者转换                 | 不只改schemaVersion，不循环不支持的迁移    |
| E16  | 远端asset无本地路径         | source.asset.location.url直接HTTPS；本地跨机器HTTP下载                         | 不把服务端路径当本机，下载失败请提供者补充 |
| E17  | 引号/编码/二进制错误        | jq构造JSON，上传原字节，客户端编码文件名                                       | 不嵌base64或把路径当asset                  |
| E18  | 待办列表为空/用户未回复     | waitingOn由末条角色推导；查open/all并读消息                                    | 不把waitingOn=agent空列表当所有问题完成    |

未知错误统一走E09：保留现场、核对是否提交、停止不确定写入、交回维护者。用户否决或改变任务时先调整意图，不把旧请求继续重试。

## 五、禁止误判的能力边界

1. create/addItems不会保证story在当前索引存在；Agent必须对照index并打开UI。
2. 回复与resolve非原子，分别保存requestId；关闭前重新读，防止漏掉并发新要求。
3. waitingOn不是工单分配；resolved不等待任何人，open/all仍需检查。
4. React owner/源码位置可能缺失，selector可能过期；明确询问是有效出口。
5. 远程asset不一定在本地仓库注册，直接使用已有HTTPS引用，不保证getAsset能查远程ID。
6. 删除不回收附件，删除收据也可能引用资源，不能只扫活跃文件就删二进制。
7. 没有集合undelete、通用旧schema升级器或持久订阅；分别走备份恢复、专门转换、下轮主动查询。
8. CLI错误是退出码+stderr；SDK字段问题数组叫errors，HTTP叫details。
9. 部分schema会剥离未知字段；无报错不等于所有意图生效，必须对照契约检查返回值。

## 六、本次发现与修正

| 发现                        | 风险                       | 修正                                              |
| --------------------------- | -------------------------- | ------------------------------------------------- |
| SDK/CLI校验只报笼统输入无效 | Agent猜测参数              | SDK保留Zod字段路径和说明，CLI同步显示             |
| SDK指南把错误列表称details  | 调用方取错字段             | 改为SDK errors / HTTP details                     |
| 故障指引缺完整分流          | 空列表/无路径/删除容易误判 | 补全本篇28场景、30接口、18故障出口，加入内嵌usage |

## 七、依据、验证与结论

源码依据：src/cli.ts、src/sdk.ts、src/contracts/operations.ts、src/contracts/errors.ts、src/application/service.ts、src/application/commands.ts、src/domain/discussion.ts、src/server/api.ts、src/server/collection-store.ts、src/assets-client.ts；以及docs/usage全部指引。

当前文档使用 GitHub Release 交付、`config set url`、`--url` 和 `--context`。文档维护核验包括本地链接与 shell 语法；这不等于所有操作已经在本次构建实测。发布前需验证独立CLI、本地归档安装以及真实服务上的集合、布局、讨论、消息、截图、上传和删除流程。

未逐项实测的环境边界：所有第三方MCP客户端、跨机器网络故障、所有旧schema转换、每种磁盘/并发故障。它们有明确交接路径，不能声称都已自动化支持。

结论：本审查范围内每条流程都有成功确认和失败去向；“没有断路”通过明确恢复或人工交接实现，而不是让Agent不断猜测接口。
