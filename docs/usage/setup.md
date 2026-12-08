# 安装与连接

## 前提

- Node.js >= 22.12。
- Storybook 11，React + Vite。
- 可运行的 Storybook **开发服务**。静态导出不提供集合写入 API 或 MCP。

## 取得 CLI 和插件

从 [GitHub Releases](https://github.com/aigotowork/storyfeedback/releases) 中选择可用版本。每个版本预期包含独立命令 `storyfeedback.cjs`、插件 `storyfeedback-<version>.tgz` 和校验文件 `SHA256SUMS`。没有对应发布时，使用下方源码构建路径。发布流程不向 npm registry 发布包；这里使用 npm 客户端安装本地文件。

在消费项目安装实际下载的版本：

```sh
npm install -D /path/storyfeedback-<version>.tgz
```

在 `.storybook/main.ts` 的已有 `addons` 中加入 `'storyfeedback'`，保留项目其他配置。运行项目自己的 Storybook 启动命令。

源码构建生成相同的交付物：

```sh
git clone https://github.com/aigotowork/storyfeedback.git
cd storyfeedback
pnpm install
pnpm build
pnpm pack
```

CLI 位于 `dist/storyfeedback.cjs`。在消费项目安装构建出的 `storyfeedback-<version>.tgz`。更新后确认实际安装的插件和 CLI 都是新版本，并重启 Storybook。

## 配置并确认连接

独立 CLI 的依赖和文档已内嵌，无需 node_modules 或相邻文件。保留 `.cjs` 扩展名。以下使用 POSIX shell；`curl` 和 `jq` 用于流程编排，不是 CLI 依赖。

```sh
storyfeedback() { node /path/to/storyfeedback.cjs "$@"; }
# 在消费项目根目录运行，下列端口替换为实际端口。
export STORYFEEDBACK_URL=http://127.0.0.1:6021
storyfeedback config set url "$STORYFEEDBACK_URL"
storyfeedback --help
storyfeedback usage
storyfeedback list '{}'
curl -fsS "$STORYFEEDBACK_URL/storyfeedback/api"
```

`config set url` 写入当前工作目录的 `.local/config/storyfeedback.json`。之后从同一项目目录运行，CLI 使用配置 URL；单次覆盖用 `--url URL`，不使用位置参数 URL。shell 的 `STORYFEEDBACK_URL` 变量供 curl 和链接示例使用；需通过上述命令保存为 CLI 配置。

```sh
storyfeedback list '{}' --url http://127.0.0.1:6022
```

`list` 返回集合列表与无效文件信息。空列表表示尚未建立集合。通过浏览器打开相同 URL，确认侧栏和真实 story 渲染；API 成功不保证前端脚本完整。

Windows 使用 `node C:\path\storyfeedback.cjs usage`，并按 shell 调整引号。在 macOS/Linux 也可为下载文件赋予执行权限并创建 PATH 中的 `storyfeedback` 符号链接。CLI 可以存放在任何目录；配置按运行时的工作目录读取。

下一步见 [Agent 快速上手](agent-quickstart.md)。MCP 与 SDK 见 [其他接入方式](integrations.md)。
