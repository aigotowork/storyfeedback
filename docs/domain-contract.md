# Storyfeedback domain and contract

## Concepts

- **Collection**: an identified canvas containing ordered story instances and discussions.
- **Story instance**: one placement of a Storybook story; its ID differs from the story ID.
- **Discussion**: an identified target and a nonempty ordered list of messages.
- **Message**: an identified authored contribution; the first message follows the same schema as every later message.
- **Target**: collection, story instance, or precise rendered DOM identity.
- **Evidence**: the selected DOM, its JSX location and nearest local React owner, code references, document quotes, and attachments.
- **Asset**: an immutable binary resource with a timestamp-plus-extension ID (for example `1797053269346.png`), metadata and a local relative path `assets/<id>` or remote HTTPS location. Messages reference assets; they never embed file bytes. Hash-only IDs and hash `.bin` paths are not accepted.

`Discussion` owns message creation and lifecycle transitions. Resolving an already resolved discussion is a no-op; appending a message never implicitly reopens it. Reopening removes the resolution timestamp. `TargetEvidence` owns automatic source capture. `DiscussionNumbering` derives visual numbering from stable identities.

The discussion anchor owns the original target. New messages omit an absent or structurally identical anchor; a different message anchor selects that message's own target. Evidence stays on messages. `Discussion.toView()` produces the concise REST resource: empty element text is omitted, `TargetEvidence.covers()` removes evidence already represented by the effective target (normalizing leading `./` and `/` in code paths), and screenshot/file attachments expose `AssetReference.url`. Document attachments retain the quote and offsets while omitting full markdown. Persistent messages keep their complete sources.

## Layers

`src/domain` contains the collection aggregate, discussion lifecycle and evidence behavior. `Collection` owns instance insertion, removal, ordering, arrangement, notes, viewport and frame dimensions; `Discussion` owns target identification and message lifecycle. `Reference` validates message evidence and `Annotation` binds screenshot markers to stable identities. Browser optimistic edits and application commands use those aggregates. `src/contracts/operations.ts` defines runtime-validated operation inputs, outputs, descriptions and effects. `StoryfeedbackService` validates requests and results; `CollectionCommands` coordinates use cases. `CollectionRepository` exposes reads, insertion, deletion and atomic change callbacks. `PreviewObservations` describes transient target matches and viewport capabilities. Channel, HTTP, SDK, CLI and MCP operations call the application boundary. The JSON repository persists schema version 4 only. Review projections have shared runtime schemas and inferred types in `src/contracts/review.ts`. Specialized MCP workflows adapt Storybook discovery and shorthand inputs to the same operations and return structured JSON results.

Command context, collection listings and collection change events have shared runtime schemas in `src/contracts`. The HTTP contract document includes context and event JSON Schemas; SDK consumers can import the event validator and inferred event types.

## API and clients

`GET /storyfeedback/api` returns the machine-readable JSON Schema operation catalog. `POST /storyfeedback/api` accepts `{ "operation": "get", "input": { "id": "review" } }` and returns `{ "result": ... }` or `{ "error": { "code", "message", "details" } }`.

`ThreadHttpController` exposes local REST resources defined by Zod schemas and inferred types in `src/contracts/threads.ts`, also exported by the SDK. `GET /storyfeedback/collections/:collectionId/threads` returns `{collectionId,threads}` with optional `?status=open|resolved`. POST to that URL creates a thread from `{body,author?,anchor?,sources?}` (author defaults to `agent`, anchor to `collection`). GET/HEAD `/:threadId` returns `{collectionId,thread,actions}`. POST `/:threadId/messages` accepts JSON or plain text and returns `{collectionId,thread,message}` with status 201. POST `/:threadId/resolve` or `/reopen` accepts no body or `{body?,author?}` and returns `{collectionId,thread}`. Optional transition text is appended before the lifecycle change. These thread, operation and asset HTTP routes have no authentication, tokens or Origin blocking. REST replies do not carry retry receipts; use the operation API with command context when retry identity is needed.

```ts
import { StoryfeedbackClient, HttpTransport } from 'storyfeedback/sdk';
const client = new StoryfeedbackClient(new HttpTransport('http://127.0.0.1:6021'));
const collection = client.collection('review');
await collection.get();
await collection.thread('thread-id').append({ author: 'agent', body: 'Implemented.' });
```

`StoryfeedbackClient` provides `list`, `create` and collection resources. A collection resource exposes description, arrangement, viewport, story-instance placement and discussion operations; `instance(id)` exposes movement, note, viewport, height and removal. `thread(id)` exposes message append, lifecycle, target identification and runtime match reporting. Persistent resource commands accept an optional final `{ expectedRevision, requestId }` argument and delegate to the operation catalog.

`create` accepts optional initial `items`. The collection and its instances are validated and committed together, producing one change notification.

`listThreads` applies collection, status, initial-author and waiting-on filters before returning an offset-paginated page (`threads`, `total`, optional `nextOffset`). Ordering is creation time, collection ID and discussion ID. SDK clients expose it as `listDiscussions`; the MCP discussion-summary workflow uses the same query. Each request reads the current files, so pagination across concurrent writes is not a snapshot.

`getScreenshot` retrieves one message screenshot with its dimensions, capture time and annotation markers. SDK discussion resources expose `screenshot`; the MCP image tool renders the result of this shared operation as image content.

`POST /storyfeedback/assets` accepts raw bytes, a media type and an encoded `x-storyfeedback-file-name` header. `GET /storyfeedback/assets/:id` serves immutable local bytes. `HttpAssetClient.upload` and `storyfeedback upload <file> [media-type] --url URL` expose binary upload. Upload also uses the configured URL when `--url` is omitted. `getAsset` resolves metadata and the local absolute path for agents. Files live under `assets/` relative to the collection directory, so moving the repository preserves references. Remote references use HTTPS URLs. MCP converts local screenshot bytes to image content only at the protocol boundary.

Before loading collections created with embedded attachments, stop the server and run `storyfeedback migrate-assets <collection directory>`. This explicit, repeatable conversion extracts attachments and retry evidence, preserves message IDs and markers, and atomically replaces each validated collection. Runtime readers accept only asset references. Back up the directory before conversion; partial runs can be resumed.

The same migration converts historical `view: "canvas"` values to `"grid"`. Arrangements are `grid`, `rows` and `columns`; the canvas is always the rendering surface. Runtime readers do not normalize historical arrangements.

Generated MCP tools publish the shared output schema under a `result` envelope and return that envelope as structured content alongside the JSON text result. Specialized screenshot, lifecycle, instance removal, note, position and ordering workflows reuse operation input schemas directly. Agent discussion workflows accept the shared message evidence schema, including per-message anchors on subsequent messages.

`update` edits name, description, arrangement and viewport as one domain transition and one repository commit. Invalid edits leave every field unchanged. SDK collection resources expose it as `update`; the MCP collection-edit workflow uses that same operation with a revision precondition.

The standalone `storyfeedback.cjs` requires Node.js >= 22.12 and embeds dependencies and usage guides. Expected GitHub Release assets are that file, `storyfeedback-<version>.tgz` and `SHA256SUMS`; available releases are listed at https://github.com/aigotowork/storyfeedback/releases. Build from source with `pnpm install`, `pnpm build`, and `pnpm pack` if a matching release is unavailable. Install the local plugin archive with `npm install -D /path/storyfeedback-<version>.tgz`; the release workflow does not publish to the npm registry.

`storyfeedback contract` prints the operation contract. From the consumer project's root, `storyfeedback config set url "http://127.0.0.1:6021"` saves the URL in `cwd/.local/config/storyfeedback.json`; `storyfeedback get '{"id":"review"}'` then executes it. An optional `--url URL` overrides the configured URL for one command. MCP exposes the same operation names, inputs and outputs, with `input` and optional `context` envelopes.

The CLI accepts command context with `--context`, for example `storyfeedback rename '{"id":"review","name":"Updated review"}' --context '{"expectedRevision":2,"requestId":"change-3"}'`. Remote URLs and command context are not positional arguments.

## Consistency

Collections carry a monotonic `revision`. Commands accept `context.expectedRevision` and reject a stale revision with `CONFLICT`. Commands that mutate an existing collection accept `context.requestId`; their receipt is committed with the change. Reusing that ID with different input fails. Message IDs and visual annotation references remain stable.

Creation with a request ID uses a deterministic generated collection ID when the caller supplies no ID, and commits the receipt with the initial instances. Repeating creation returns the existing collection. Deletion with a request ID atomically renames the collection to a hidden deletion receipt, so retrying after a lost response or a server restart does not delete a subsequently recreated collection. Transient reports do not persist retry receipts. Replayed mutations return their recorded operation-specific result with the current collection snapshot. Mutation and creation receipts remain in the collection file; deletion receipts are hidden files in the same directory.

Runtime target-resolution reports and viewport capabilities are transient observations, distinct from persistent discussion status. UI editing, frame loading and domain discussion lifecycles remain separate state domains.

Review pause preserves the story document and input state. It blocks interaction, settles finite animations and pauses running infinite animations, including CSS animations started after the initial pause. Resume removes the input listeners and restarts animations paused by review.

Repository instances for the same absolute collection path share in-process write locks. Request fingerprints canonicalize object key order while preserving array order. External filesystem writers are detected by a pre-commit content check; filesystem replacement and that check are separate operations.
