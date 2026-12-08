# Storyfeedback for Storybook

<img src="assets/icon.svg" alt="Storyfeedback" width="80" height="80">

Storyfeedback turns Storybook stories into shared visual review collections. Compare component states on a pan-and-zoom canvas, pin feedback to rendered elements, attach screenshots and documents, and let a coding agent work through the same discussions.

Collections are JSON files in your repository. Images and attachments live alongside them in `assets/`, so review context can be committed with the code.

With [OpenCode Composer Bridge](https://github.com/aigotowork/opencode-composer-bridge) installed, icon buttons add a thread, message or attachment to your current OpenCode draft. Nothing is sent automatically. Agents without the CLI can read `http://localhost:6006/storyfeedback/usage` with curl (use your Storybook port).

![Storyfeedback canvas with precise feedback pins](assets/screenshots/review-canvas.png)

## Requirements

- Node.js **22.12 or later**.
- Storybook **11**, with **React + Vite** (`@storybook/react-vite`). Other frameworks and builders are untested.
- A running **Storybook dev server**. Static Storybook builds do not provide collection storage, write APIs or MCP.

## Get Storyfeedback

[GitHub Releases](https://github.com/aigotowork/storyfeedback/releases) are the distribution channel. Each tagged release is intended to include:

| Asset                         | Purpose                                                     |
| ----------------------------- | ----------------------------------------------------------- |
| `storyfeedback.cjs`           | Standalone CLI, with dependencies and usage guides embedded |
| `storyfeedback-<version>.tgz` | Storybook plugin for local installation                     |
| `SHA256SUMS`                  | Checksums for the release files                             |

Use an available release's assets. If no matching release is available, build from source as described below. The release workflow does not publish packages to the npm registry; `npm` below is the client used to install a local archive.

### Install the Storybook plugin

In your Storybook project, install the downloaded archive, substituting its actual version:

```sh
npm install -D /path/storyfeedback-<version>.tgz
```

Add `storyfeedback` to the existing `addons` in `.storybook/main.ts`, preserving your project's other settings:

```ts
import { defineMain } from '@storybook/react-vite/node';

export default defineMain({
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.@(js|jsx|ts|tsx)'],
  addons: ['storyfeedback'],
});
```

Start your project's Storybook dev command and confirm that a real story renders. Collections appear in Storybook's sidebar and toolbar.

### Run the standalone CLI

Download `storyfeedback.cjs` and keep its `.cjs` extension. It runs with Node.js alone, without adjacent files or an npm installation. In a POSIX shell:

```sh
storyfeedback() { node /path/to/storyfeedback.cjs "$@"; }
# Run from your Storybook project's root directory.
storyfeedback config set url "http://127.0.0.1:6021"
storyfeedback --help
storyfeedback usage
storyfeedback list '{}'
```

Replace the example URL with your dev server's address. Configuration is saved to **`cwd/.local/config/storyfeedback.json`**. Run subsequent commands from that same project directory. Use `--url URL` to override the configured URL for one command, and `--context '<JSON>'` for write context:

```sh
storyfeedback get '{"id":"design-review"}'
storyfeedback list '{}' --url http://127.0.0.1:6022
storyfeedback rename '{"id":"design-review","name":"Checkout review"}' \
  --context '{"expectedRevision":12,"requestId":"task-42-rename-1"}'
storyfeedback upload ./notes.txt text/plain
```

Use real collection IDs and the latest revision from `get`. Remote URLs and context are flags, not positional arguments. On Windows, invoke `node C:\path\storyfeedback.cjs` directly and adapt shell quoting.

## Review with a person and an agent

1. **Create a collection.** Ask your agent to collect the stories affected by a change, or use **Collections → New collection…** and drag stories from the sidebar.
2. **Compare states.** Arrange stories in Grid, Rows or Columns; pan and zoom; use saved viewports to compare responsive states. A story can appear multiple times. Stories start paused; switch one to Live to interact with it.
3. **Leave precise feedback.** Turn on **Comments** (or press **C**), confirm the highlighted element, then write a comment. Click a story's empty area for whole-story feedback. Attach files, document quotes or a story screenshot as evidence.
4. **Let the agent act.** It reads every message's anchor and sources, checks the code and current UI, implements the change, verifies it, then replies with the actual result. Resolve only when complete; keep questions open for the user.
5. **Continue in the same thread.** The sidebar filters open, waiting and resolved discussions. Reopen a discussion when more work is needed. Feedback is read when the agent queries it; it is not automatically pushed to the agent.

Start with the [Agent quickstart](docs/usage/agent-quickstart.md) for the full CLI workflow, including story discovery, pagination, attachments, concurrency and retries. For people reviewing in Storybook, see [UI usage](docs/usage/review-ui.md).

![Thread messages and screenshot evidence](assets/screenshots/review-attachment.png)

### Optional MCP connection

The dev server exposes Streamable HTTP at `/storyfeedback/mcp`:

```json
{
  "mcpServers": {
    "storyfeedback": {
      "type": "http",
      "url": "http://127.0.0.1:6021/storyfeedback/mcp"
    }
  }
}
```

Client configuration keys vary. Discover tools and read their schemas after connecting: workflow tools such as `find_stories` and `get_collection` use different input shapes from shared operations such as `get` and `addMessage`. See [MCP, SDK and HTTP](docs/usage/integrations.md).

## Data and configuration

- Collections default to `.storybook/collections/`. Set `addons: [{ name: 'storyfeedback', options: { collectionDir: 'design/collections' } }]` to use another directory; relative paths resolve from the Storybook working directory.
- Commit collection JSON **and its `assets/` directory**. Messages reference binary assets rather than embedding file bytes. Deleting a collection does not garbage-collect uploaded resources.
- Runtime readers accept **schema version 4**. Unsupported files are reported without being rewritten. Back up and stop Storybook before explicit legacy attachment/arrangement migration with `storyfeedback migrate-assets <collection-directory>`; this is not a general old-schema upgrader.
- The dev endpoint has no account authentication. Anyone who can reach it can read and write collections. Storybook host and allowed-origin settings determine network exposure.
- Rendered element identity can change. Stable `data-testid` or `id` attributes help pins remain attached; missing or ambiguous targets require inspection rather than choosing the first match.

## Guides

- [Usage index](docs/usage/README.md)
- [Install and connect](docs/usage/setup.md)
- [CLI reference](docs/usage/cli.md) — also embedded as `storyfeedback usage cli`
- [Task scenarios](docs/usage/scenarios.md)
- [Troubleshooting and data management](docs/usage/troubleshooting.md)
- [Workflow audit and recovery paths](docs/usage/workflow-audit.md) — `storyfeedback usage audit`
- [Domain and operation contract](docs/domain-contract.md)

`storyfeedback contract` prints the local operation catalog; `GET /storyfeedback/api` returns the running server's catalog. Update the plugin and CLI together if those versions differ.

## Build from source

```sh
git clone https://github.com/aigotowork/storyfeedback.git
cd storyfeedback
pnpm install
pnpm build
pnpm pack
```

The standalone CLI is `dist/storyfeedback.cjs`; the archive is `storyfeedback-<version>.tgz`. Install that archive in the consumer project using `npm install -D /absolute/path/storyfeedback-<version>.tgz`, then restart Storybook. Use the newly built standalone file for CLI commands.

For development:

```sh
pnpm storybook
pnpm test
pnpm lint
pnpm typecheck
pnpm check:browser
```

The example Storybook uses port 6006. Browser checks use their own Storybook and temporary collections; see the check scripts for environment options.

## Maintainer releases

The tag workflow in [`.github/workflows/release.yml`](.github/workflows/release.yml) builds GitHub Release assets for tags matching `v*`.

1. Set the intended version in `package.json` and keep the lockfile consistent. Complete the project's lint, typecheck, test and build checks.
2. Commit and push the release changes to `main`.
3. Create a tag exactly matching `v` plus the package version. For version `0.1.0`, run:

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

4. Check the workflow result and the GitHub Release. Verify that `storyfeedback.cjs`, `storyfeedback-0.1.0.tgz` and `SHA256SUMS` are attached, and smoke-test the downloaded standalone CLI and the locally installed archive.

Use the actual package version rather than copying the example tag. This guide describes the release process; it does not assert that a particular release has already been uploaded.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Storyfeedback is source-available under a noncommercial license; it is **not OSI-approved open source**. See the license for its permissions and conditions.

Upstream MIT-licensed portions retain their original rights and notices; see [NOTICE](NOTICE) and [upstream license](licenses/upstream-MIT.txt). The noncommercial terms apply to Storyfeedback additions and modifications, and do not revoke the upstream MIT grant.
