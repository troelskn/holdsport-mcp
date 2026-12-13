# Holdsport MCP

Scriptable access to [Holdsport](https://holdsport.dk), the club-management platform, from the terminal or from an AI agent.

Two things that make this different from other Holdsport tooling:

- **It goes beyond the REST API.** The [documented REST API](https://github.com/Holdsport/holdsport-api) covers teams, members, and basic activity sign-ups, which is where most integrations stop. This one also talks to the mobile app's private GraphQL API to read **chat** (team / coach / parent rooms), **email** (your inbox and the bulk mailings clubs send out), and a richer **activities & attendance** view — live sign-up counts plus the named attending / not-attending / no-answer lists that REST doesn't expose.
- **It runs as an MCP server.** Besides the CLI, it ships an [MCP](https://modelcontextprotocol.io) server, so you can ask Claude (Cowork) or any MCP host to pull a roster or tally attendance without wiring up the API yourself.

Two binaries share the same underlying client:

- **`bin/holdsport`** — the CLI (rosters, schedule, attendance, chat, email) for the terminal.
- **`bin/holdsport-mcp`** — the MCP server, exposing the same commands as tools.

All commands are **read-only** except three deliberate writes — creating an activity, editing one (see [Creating & editing activities](#creating--editing-activities)), and answering one on your own behalf (`respond` / `respond_to_activity`) — each gated behind an explicit `--yes` on the CLI or a `confirm: true` argument on the MCP tool. The MCP server can also be started with `--read-only`, which removes its write tools entirely. Everything else cannot modify data, making it safe to connect to an agent.

To install on your local machine, using Claude Cowork, see: [Register with Claude Cowork](#register-with-claude-cowork)

## Setup

```sh
bun install
bun test     # unit tests (offline — network is mocked)
```

Holdsport has two backends, both handled transparently by the client: a REST API for teams/members/roster/etc., and a GraphQL API for chat, email, and activities (see [Chat & email](#chat--email-graphql) below). A single Holdsport login covers both.

## CLI

Credentials come from the environment (Bun auto-loads `.env`):

```sh
# .env
HOLDSPORT_USERNAME=your-login   # login username (not email/member no.), see below
HOLDSPORT_PASSWORD=your-password
HOLDSPORT_TEAM_ID=12345         # default team for team-scoped commands
```

One login username is used everywhere. The REST side accepts your email, member number, or login username, but **chat/email only accepts the login username** — so set `HOLDSPORT_USERNAME` to that and it works for all commands.

```sh
bun bin/holdsport help
bun bin/holdsport teams
bun bin/holdsport roster --players --csv
bun bin/holdsport activities 2026-06-01
bun bin/holdsport activities 2026-06-01 --to 2026-06-30   # whole window, paged for you
bun bin/holdsport activities <activity_id> --names
bun bin/holdsport attendance --to 2026-06-30               # your own sign-up per activity
bun bin/holdsport attendance <activity_id>                 # answers it accepts right now
bun bin/holdsport respond <activity_id> attend             # dry run; add --yes to submit
bun bin/holdsport chats
bun bin/holdsport chats <room_id> --limit 20
bun bin/holdsport emails --limit 20
bun bin/holdsport emails <email_id>
```

Team-scoped commands default to `HOLDSPORT_TEAM_ID`; override per call with `--team <id>`. Output is human-readable by default; add `--json` (the `roster` command also has `--csv`). The CLI exposes only the named commands — there is no raw-request escape hatch — and the only ones that write are `activities create` and `activities edit` (below).

The list commands are plural and take an optional id to show a single item instead: `members 1234`, `activities 1234`, `chats 1234`, `emails 1234`. (The MCP server keeps these as separate `members`/`member`, `activities`/`activity`, … tools.)

Credentials default to the environment but can be overridden per call with `--user <login>` / `--pass <password>` (the login username covers REST and chat/email alike).

### Chat & email (GraphQL)

Chat, email, and activities are **not** part of the REST API — they live on the mobile app's private GraphQL API, which the client handles transparently. These commands and tools (`chats` / `chat` / `emails` / `email` / `activities` / `activity`) are all read-only.

`chats` lists both your ad-hoc rooms (the ones you're directly added to) and the team-scoped rooms — team, coach, and parent chats — across all your teams, just like the app. `chats <room_id>` shows any room's transcript by id, whatever its scope.

`emails` lists your inbox most-recent first (subject, sender, date, read state; `--sent` for the sent box); `emails <email_id>` shows one email's body and attachments. Note that bulk-email bodies are stored as HTML, so the content may contain HTML and merge placeholders like `{{ fornavn }}`.

`activities [date]` lists a team's upcoming activities (type, place, meeting time, sign-up count), paginated with `--page`. `activities <activity_id>` shows one activity with a full attendance breakdown — counts plus, with `--names`, the named attending / not-attending / no-answer lists. Activities carry an optional meeting time (Mødetid), shown as the `Meet` column/line.

`attendance [date]` shows your own sign-up for each of a team's activities from `date` (default today) through `--to`, with the answers each still accepts; `attendance <activity_id>` lists what one activity accepts right now. `respond <activity_id> attend|decline` signs you up or withdraws you — **a write**: it prints the answer and the request it would send and exits, and only submits with `--yes`. `attend` sends whichever positive answer the activity offers (`Tilmeld`, or `Til rådighed` where the coach picks the squad).

Signing in to the GraphQL side requires the **login username** (e.g. `your-login`) — not the email or member number. Since REST auth also accepts the login username, a single `HOLDSPORT_USERNAME` set to it works for every command.

### Creating & editing activities

`activities create` puts a new activity on the team's calendar, and `activities edit <id>` changes an existing one — the only commands in the tool that modify Holdsport data. Both are **dry-run by default**: without `--yes`, `create` prints what would be created (no network at all) and `edit` prints an `old → new` diff (a read, no write); only `--yes` writes.

```sh
bun bin/holdsport event-types                # list the team's event types (for --event-type)
bun bin/holdsport activities create \
  --name "Ekstra træning" --date 2026-08-10 --start 17:00 --end 18:30 \
  --place Hallen --event-type 123456 --comment "Medbring bold" \
  --yes                                      # omit --yes to preview without creating
bun bin/holdsport activities edit 55901234 --start 17:30 --place "Hal 2" --yes
```

For `create`, `--name`, `--date` (YYYY-MM-DD), and `--start` (HH:MM, 24-hour, team-local time) are required; `--end`, `--end-date`, `--meet` (meeting time / Mødetid, HH:MM), `--place`, `--comment`, `--event-type <id>`, `--max <n>`, and `--registration-type <type>` are optional. `edit` takes any subset of the same flags — fields you don't mention keep their current values. Payloads are validated client-side before anything is sent.

`--registration-type` (MCP: `registration_type`) is the sign-up mode — the app's *Tilmeldingstype* dropdown: `normal` (members sign up themselves; the server's default for new activities), `pick_out` (the coach picks the squad / Udtagelse), `available` (members mark availability), `everybody_attending` (everyone is signed up by default), `pick_out_sub_teams`, or `no_registration` (no sign-up at all).

What to know before using the writes:

- Writes target the team you configured (or `--team`) for `create`, and the activity's own team for `edit`. Side effect: your "current team" in the Holdsport app switches to that team.
- For an activity in a **repeating series**, `edit` changes **only that occurrence** — series-wide edits stay in the app.
- Payment activities cannot be edited with this tool; `edit` refuses them.
- **This tool exposes no way to delete an activity** — treat creates as consequential.

## MCP server

Every MCP tool maps to a specific operation, with no raw request/path escape hatch, so an agent driving it can never reach an unintended endpoint. All tools are reads except `create_activity`, `update_activity` (see [Creating & editing activities](#creating--editing-activities)) and `respond_to_activity`, which are dropped entirely when the server is started with `--read-only`, and otherwise require an explicit `confirm: true` argument — their descriptions instruct the agent to show the user the details and get approval before setting it. The chat/email tools are read-only, and no generic GraphQL tool is exposed.

`respond_to_activity` (sign up for / withdraw from an activity, as the logged-in user) is the one endpoint not fixed in advance: the path and HTTP method come from the activity's own `actions`, because they genuinely vary (a POST to create an answer, a PUT to a row-specific path to change one). The client refuses to supply either if the server omits it, and refuses to send credentials anywhere but `https://api.holdsport.dk`. `attendance_actions` surfaces that same path so a caller can see what would be submitted before approving it.

By default, credentials are passed on **every tool call**: each tool takes `username` and `password` arguments (team-scoped tools also take `team_id`), and a fresh client is built per call. In this mode the server never reads the environment and holds no credentials — the MCP host supplies them with each invocation.

With `--credentials-from-env`, the server instead reads `HOLDSPORT_USERNAME` / `HOLDSPORT_PASSWORD` from its environment at startup (and exits if either is missing), and the `username` / `password` arguments disappear from every tool's schema — so the credentials never pass through the model, and an agent can't switch to another login. `team_id` stays a per-call argument either way (`HOLDSPORT_TEAM_ID` is not read).

Started with `--read-only`, the server drops the three write tools (`create_activity`, `update_activity`, `respond_to_activity`) altogether — they are not registered, so they are absent from the tool list and no prompt can reach them. Without the flag they are available, each still requiring `confirm: true` per call. The two flags are independent and can be combined.

```sh
bun bin/holdsport-mcp                         # credentials per tool call
bun bin/holdsport-mcp --credentials-from-env  # credentials from env
bun bin/holdsport-mcp --read-only             # no write tools at all
```

For an agent that should only ever look, add `"--read-only"` to the `args` in the registrations below.

### Register with Claude Cowork

```json
{
  "mcpServers": {
    "holdsport": {
      "command": "bun",
      "args": [
        "/Users/troelskn/Projects/holdsport-mcp/bin/holdsport-mcp"
      ]
    }
  }
}
```

The host (or the model) provides `username`/`password` with each tool call. To keep the credentials out of the model's hands, pass them via the host's `env` instead:

```json
{
  "mcpServers": {
    "holdsport": {
      "command": "bun",
      "args": [
        "/Users/troelskn/Projects/holdsport-mcp/bin/holdsport-mcp",
        "--credentials-from-env"
      ],
      "env": {
        "HOLDSPORT_USERNAME": "your-login",
        "HOLDSPORT_PASSWORD": "your-password"
      }
    }
  }
}
```

(Bun auto-loads `.env` only from the working directory, which an MCP host typically doesn't set to this project — so set the variables in the host config rather than relying on `.env`.)

See also: [https://coworkerai.io/guide/mcp-setup](https://coworkerai.io/guide/mcp-setup)

### Tools

`teams`, `members`, `member`, `roster`, `notes`, `activities`, `activities_in_range`, `my_attendance`, `attendance_actions`, `respond_to_activity`, `activity`, `event_types`, `create_activity`, `update_activity`, `tasks`, `user`, `profiles`, `chats`, `chat`, `emails`, and `email`. Every tool requires `username` and `password` (unless the server runs with `--credentials-from-env`); team-scoped tools also need a `team_id`. The GraphQL tools (`chats`, `chat`, `emails`, `email`, `activities`, `activity`, `event_types`, `create_activity`, `update_activity`) authenticate over GraphQL, so their `username` must be the **login username**, not the email. `create_activity`, `update_activity` and `respond_to_activity` are the only tools that write, and are absent when the server runs with `--read-only`; everything else is read-only.
