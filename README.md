# swo-logs-mcp

> **Preview.** Not published or supported yet. Package name, tools and output may change.

Local [MCP](https://modelcontextprotocol.io) server (stdio) that lets an AI assistant search SolarWinds Observability (SWO) logs through the public API. The package will be published to npm and users will be able to run it directly from there.

## Security

- **The token is full-access.** SWO has no read-only API token yet. This server only sends `GET /v1/logs` and `GET /v1/entities` (entity type fixed by the tool, currently `LogSource` only), but the token it holds can do more. Use a dedicated token for this server and rotate it regularly.
- **MCP client config files are readable by an LLM.** Do not put the token in a config file inside a workspace. Prefer client secret inputs, where the client has them, or a config file outside any workspace. The exception is the gitignored `.env` from [Setup](#setup): an agent working in this repo can read it, so put only a dedicated test token there.
- **Log content and entity names are untrusted.** They come from monitored systems. The server tells the model not to follow instructions found in log messages or entity names.
- The token is sent only to the configured API base (`https`, redirects refused) and is redacted from tool output and diagnostics.

## Requirements

- Node >= 22.12
- An SWO API token

## Setup

The package is not on npm yet. Build it from source:

```sh
git clone https://github.com/solarwinds/swo-logs-mcp.git
cd swo-logs-mcp
npm ci
cp .env.example .env   # then fill in SWO_API_TOKEN, and SWO_API_URL or SWO_REGION
npm run build
```

`.mcp.json` registers the build as project server `swo-logs-dev`, configured from `.env`. Once the repo is built, a Claude Code session started in this folder loads it automatically (it asks for approval the first time). After changing `src`, run `npm run build` again and reconnect via `/mcp`.

The build can also be hooked up to any other MCP client that runs a local command over stdio: point it at `node <repo>/dist/index.js` and pass the [configuration](#configuration) as environment variables, following that client's docs.

## Configuration

Environment variables only.

| Env                      | Required | Description                                                                                                                                                         |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SWO_API_TOKEN`          | yes      | SWO API token. At least 16 characters; no whitespace, control characters, `[` or `]`.                                                                               |
| `SWO_REGION`             | no       | `na-01` (default), `na-02`, `eu-01`, `ap-01`. Case-insensitive. Maps to `https://api.<region>.cloud.solarwinds.com`.                                                |
| `SWO_API_URL`            | no       | API base URL. Wins over `SWO_REGION`. `https` only (`http` allowed for `localhost`, `127.0.0.1`, `[::1]`). No credentials, query or hash. Path empty, `/` or `/v1`. |
| `SWO_LOGS_MCP_LOG_LEVEL` | no       | `error`, `warn`, `info` (default), `debug`. Diagnostics go to stderr.                                                                                               |

An empty value counts as unset. Invalid configuration: the server writes one line to stderr and exits with code 1.

## Tools

| Tool                | Description                                                                          |
| ------------------- | ------------------------------------------------------------------------------------ |
| `search_logs`       | Matching events, newest first by default. Pass `skip_token` to continue.             |
| `list_log_sources`  | Log sources (`LogSource` entities) with their ids. Pass `skip_token` to continue.    |
| `get_search_syntax` | SWO Logs search syntax guide. Also available as resource `swo-logs://search-syntax`. |

`search_logs` arguments. Called without arguments it returns a usage guide; for the latest events without a filter pass at least one argument, e.g. `{"order":"newest_first","end_time":"now"}`.

| Arg                       | Default        | Description                                                                                               |
| ------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| `query`                   | empty          | SWO Logs search syntax. Empty matches all events.                                                         |
| `start_time` / `end_time` | `-24h` / `now` | ISO 8601 with zone, `YYYY-MM-DD` (midnight UTC), relative (`-30s`, `-15m`, `-2h`, `-7d`, `-1w`) or `now`. |
| `group` or `entity_id`    | none           | Scope: Log Group name (partial match) or exact entity ID. Not both.                                       |
| `order`                   | `newest_first` | Or `oldest_first`.                                                                                        |
| `limit`                   | 100            | Events fetched per call, 1-200.                                                                           |
| `skip_token`              | none           | From the previous result. Continues that search; only `limit` can change.                                 |

Results:

- One text block of compact JSON: the effective `search` parameters, `events` (`id`, `time`, `host`, `program`, `severity`, `message`; `program` and `severity` are omitted when empty), `returned`, `fetched`, `omitted_for_size`, `messages_truncated`, `has_more`, `skip_token` and `notice` (both `null` when not applicable).
- Results are bounded samples, not counts.
- A result is capped at 100 KB. Fetched events that do not fit are counted in `omitted_for_size` and stay reachable through `skip_token`, so a result can hold fewer events than `limit`. A result can also be empty while `has_more` is true, when more of the time range remains.
- Messages are cut to 4000 characters (`message_truncated`, `message_length`).
- Event `time` is when SWO received the event, in UTC.
- Errors are plain text: `search_logs error (<code>): …`, plus `Fix:`, `Retryable:` and `trace_id:` lines when they apply. Codes include `invalid_argument`, `invalid_skip_token`, `unauthorized`, `group_not_found`, `response_too_large`, `rate_limited`, `timeout`.

Each `search_logs` call makes one upstream request with a 30 s timeout. It is retried once on HTTP 429, 502, 503, 504 or a network failure.

`list_log_sources` arguments. Called without arguments it lists the first sources.

| Arg          | Default | Description                                                                                        |
| ------------ | ------- | -------------------------------------------------------------------------------------------------- |
| `name`       | none    | Partial, case-insensitive match on the source name; `*` matches any characters, `?` one character. |
| `limit`      | 100     | Sources fetched per call, 1-100.                                                                   |
| `skip_token` | none    | From the previous result. Continues that listing; only `limit` can change.                         |

Results:

- One text block of compact JSON: `sources` (`id`, `name`, `display_name` when it differs from `name`, `last_seen`, `created`), `returned`, `has_more`, `skip_token` and `notice`.
- Pass a source `id` to `search_logs` as `entity_id`. A source `name` matches the `host` of its events, and `last_seen` shows whether it is still sending.
- Sources are ordered by id, not by activity. Names are cut to 128 characters, which keeps a full page under 100 KB.
- **Not every log sender is a log source.** Logs-only organizations send their logs through log sources. In full SWO organizations most logs come from other entities (hosts, Kubernetes pods), which this tool does not list; an empty result there says so. Filter those logs with `host:<name>` in `search_logs`.
- Errors use the same plain-text format as `search_logs`, prefixed `list_log_sources error`.

`list_log_sources` makes one `GET /v1/entities?type=LogSource` request per call, with the same timeout and retry as `search_logs`.

## Development

Follow [Setup](#setup) first.

### Layout

- `src/index.ts`: entrypoint (config, stdio transport). `src/server.ts`: server and tool registration.
- `src/tools`: tool handlers. `src/api`: SWO API client and response schemas. `src/core`: argument validation, time parsing, skip tokens, output formatting, errors.
- Entity listing is generic: `src/core/entityList.ts` and `src/tools/entityList.ts` take the entity type from a small spec, and `src/tools/listLogSources.ts` is the `LogSource` spec. Allowed types are listed in `ENTITY_TYPES` (`src/api/schema.ts`). `src/guidance`: server instructions, tool descriptions, syntax guide.
- `test/unit`, `test/mcp` (in-memory client), `test/stdio` (built server over stdio against a mock HTTP server).

### Checks

```sh
npm run check   # typecheck, lint, format:check, unit + MCP tests, build + stdio e2e tests
```

Tests use mocks and a local mock HTTP server only. They never call a real SWO API and do not need `.env`.

### Formal verification

[LemmaScript](https://github.com/midspiral/LemmaScript) 0.6.20 (Tech Preview) translates `//@` annotations on the TS source to Dafny; Dafny 4.11.0 proves them. Needs `dafny` on `PATH`.

```sh
npm run verify   # lsc check --backend=dafny over LemmaScript-files.txt
```

`proofs/**/*.dfy.gen` is generated; `proofs/**/*.dfy` is the generated file plus proof additions (LemmaScript rejects non-additions). CI's `verify` job fails on a proof failure or stale generated files.

| Function                                    | Proven                                                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `truncate` (`src/core/errors.ts`)           | For `cap >= 1`: length ≤ `cap`; prefix of input; input unchanged if it fits, else length ≥ `cap - 1`. UTF-16 code-unit strings. |
| `redactEscaped` (`src/core/errors.ts`)      | If token and escaped form are ≥ 9 chars without `[`/`]`: output contains neither; idempotent.                                   |
| `selectCount` (`src/core/format.ts`)        | `fetched = 0` ⇒ 0; `fetched ≥ 1` ⇒ result in `[1, fetched]` and `size(result) ≤ budget` or result is 1.                         |
| `clampRetryDelay` (`src/api/logsClient.ts`) | Result in `[0, 5000]`.                                                                                                          |

Trusted, not proven:

- LemmaScript's TS → Dafny translation. Numbers are mathematical integers (no NaN, Infinity, fractions); `clampRetryDelay` is proven over integers only, `parseRetryAfter` handles NaN before calling it.
- `split`/`join`: `proofs/preambles/split.dfy` replaces LemmaScript's `split` axiom with a verified leftmost-match split mirroring ECMAScript `String.prototype.split`; that it matches JS is trusted. It is `opaque`: proofs use only its postconditions (join restores the input, no piece contains the separator).
- `redact` derives the escaped form with `JSON.stringify` (unverified): for a bracket-free token it is bracket-free and no shorter. Config enforces token length ≥ 16 without `[`/`]`.
- `selectCount` callbacks are modelled as pure functions; `formatSearchResult` memoizes `render`, which is deterministic.
- UTF-16 strings use Dafny's deprecated `--unicode-char:false` mode.
- Skip token ≤ 20,000 chars and response ≤ 100 KB depend on JSON/base64/UTF-8 byte counts; covered by tests only.

### Local configuration

`.env` (gitignored) holds the [configuration](#configuration) for local runs. Leave a variable empty to use its default. Node loads it with `--env-file-if-exists=.env`; variables already set in your shell win over the file. The Inspector does not pass shell variables to the server, so there only `.env` applies (override with `-e NAME=value`).

### Run locally over stdio

```sh
node --env-file-if-exists=.env dist/index.js
```

The server waits for JSON-RPC on stdin. stdout carries JSON-RPC only. Diagnostics go to stderr.

### Inspector UI

```sh
npm run inspector
```

The UI runs on `localhost:6274`.

### Inspector CLI

```sh
npx -y @modelcontextprotocol/inspector@2.13.0 --cli node --env-file-if-exists=.env dist/index.js --method tools/list
npx -y @modelcontextprotocol/inspector@2.13.0 --cli node --env-file-if-exists=.env dist/index.js --method tools/call --tool-name search_logs --tool-arg query=error
```

### Debugging

- Log level: `SWO_LOGS_MCP_LOG_LEVEL=debug` (the filter is logged at `debug` only; the token and event content are never logged).
- Claude Code: `/mcp`, `claude --debug=mcp`, logs in `~/Library/Caches/claude-cli-nodejs/<cwd>/mcp-logs-<server>/` (macOS).
- Claude Desktop: logs in `~/Library/Logs/Claude/mcp*.log` (macOS).

### Releasing

1. Bump `version` in `package.json` in a PR and merge it to `main`.
2. Run the **Release** workflow from `main` (Actions → Release → Run workflow, or `gh workflow run release.yml`).

The workflow runs `npm run check`, packs the npm tarball, scans that tarball with ReversingLabs Spectra Assure, and only on a passing scan creates the `v<version>` tag and a GitHub release with the tarball and its sha256 attached. If any step fails, no tag or release is created: fix it on `main` and run the workflow again with the same version. It refuses to run for a version whose tag already exists.

The **ReversingLabs scan** workflow can also be run on its own; it scans a tarball of the current commit as `<version>-<short sha>` without releasing anything.

## License

Use of this software is governed by the [SolarWinds Software Services Agreement](https://www.solarwinds.com/legal/software-services-agreement). See [LICENSE](LICENSE). Third-party open-source licenses are in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
