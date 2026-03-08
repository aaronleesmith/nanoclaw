---
name: add-gwcli
description: Add Google Workspace CLI (gws) integration to NanoClaw. Clones the googleworkspace/cli repo and mounts it into agent containers so agents can use the gws CLI and explore 100+ built-in skill files for Drive, Gmail, Calendar, Sheets, Docs, Chat, Admin SDK, and more. Tool-only — no channel mode.
---

# Add Google Workspace CLI Integration

This skill adds Google Workspace CLI (`gws`) support to NanoClaw by:

1. Installing `gws` globally inside the agent container
2. Cloning the `googleworkspace/cli` repo and mounting it read-only so agents can browse 100+ SKILL.md files for self-guided workflow discovery
3. Mounting `~/.config/gws/` for OAuth credentials

This is a **tool-only** integration — `gws` is a CLI tool agents use when asked, not a message source. No channel code is added.

## Phase 1: Pre-flight

### Check if already applied

Read `.nanoclaw/state.yaml`. If `gwcli` is in `applied_skills`, skip to Phase 3 (Setup). The code changes are already in place.

## Phase 2: Apply Code Changes

### Initialize skills system (if needed)

If `.nanoclaw/` directory doesn't exist yet:

```bash
npx tsx scripts/apply-skill.ts --init
```

### 1. Mount gws credentials and repo in container

Apply the changes described in `modify/src/container-runner.ts.intent.md` to `src/container-runner.ts`:

- Add a conditional read-write mount of `~/.config/gws/` to `/home/node/.config/gws/` in `buildVolumeMounts()` after the Gmail credentials mount (or after the `.claude` sessions mount if Gmail isn't present). Read-write because gws may need to refresh OAuth tokens.
- Add a conditional read-only mount of the cloned repo. Check `GWCLI_REPO_PATH` env var first, fall back to `~/.nanoclaw/gwcli`. Mount to `/workspace/extra/gwcli` so agents can browse skills and docs.

Both mounts are conditional — only added if the directories exist on the host.

### 2. Install gws globally in container image

Add `@googleworkspace/cli` to the global npm install in `container/Dockerfile`. Change the existing line:

```dockerfile
RUN npm install -g agent-browser @anthropic-ai/claude-code
```

to:

```dockerfile
RUN npm install -g agent-browser @anthropic-ai/claude-code @googleworkspace/cli
```

### 3. Add the in-container agent skill

The file `container/skills/gwcli/SKILL.md` is already provided by this skill. It teaches agents how to use `gws` commands and explore the mounted repo's skill files. No action needed — it gets synced into containers automatically by the existing skills sync mechanism in `container-runner.ts`.

### 4. Record in state

Add `gwcli` to `.nanoclaw/state.yaml` under `applied_skills` with `mode: tool-only`.

### 5. Validate

```bash
npm run build
```

Build must be clean before proceeding.

### 6. Rebuild container

```bash
cd container && ./build.sh
```

The container must rebuild to pick up the new `gws` binary.

## Phase 3: Setup

### Clone the googleworkspace/cli repo

```bash
mkdir -p ~/.nanoclaw
git clone https://github.com/googleworkspace/cli.git ~/.nanoclaw/gwcli
```

If the directory already exists, pull latest:

```bash
cd ~/.nanoclaw/gwcli && git pull && cd -
```

### Install gws on the host (for initial auth setup)

```bash
npm install -g @googleworkspace/cli
```

### Check existing gws credentials

```bash
ls -la ~/.config/gws/ 2>/dev/null || echo "No gws config found"
```

If `token.json` already exists, skip to "Clear stale copies and restart" below.

### GCP Project Setup

Tell the user:

> I need you to set up Google Cloud OAuth credentials for the Google Workspace CLI:
>
> 1. Open https://console.cloud.google.com — create a new project or select existing
> 2. Go to **APIs & Services > Library** and enable the APIs you want to use:
>    - **Google Drive API** (files, folders, sharing)
>    - **Google Sheets API** (spreadsheets)
>    - **Google Calendar API** (events, scheduling)
>    - **Gmail API** (email — if not already using the Gmail MCP skill)
>    - **Google Docs API** (documents)
>    - **Google Chat API** (messaging)
>    - **Admin SDK API** (user/group management — Google Workspace admin only)
>    - Enable any others you need — gws supports 50+ Google APIs
> 3. Go to **APIs & Services > Credentials**, click **+ CREATE CREDENTIALS > OAuth client ID**
>    - If prompted for consent screen: choose "External", fill in app name and email, add your email as a test user, save
>    - Application type: **Desktop app**, name: anything (e.g., "NanoClaw GWS")
> 4. Click **DOWNLOAD JSON** and save as `gcp-oauth.keys.json`
>
> Where did you save the file? (Give me the full path, or paste the file contents here)

### Authenticate with gws

If the user has `gcloud` CLI installed, the easiest path:

```bash
gws auth setup
```

Otherwise, configure manually. If user provides a path to their OAuth JSON:

```bash
mkdir -p ~/.config/gws
```

Then run the login flow:

```bash
gws auth login
```

This opens a browser window for OAuth consent. The user signs in and grants access.

Verify credentials exist:

```bash
ls ~/.config/gws/token.json
```

### Clear stale copies and restart

Clear stale per-group agent-runner copies (they only get re-created if missing, so existing copies won't pick up changes):

```bash
rm -r data/sessions/*/agent-runner-src 2>/dev/null || true
```

Compile and restart:

```bash
npm run build
```

Restart the service:

```bash
# macOS
launchctl kickstart -k gui/$(id -u)/com.nanoclaw

# Linux
systemctl --user restart nanoclaw
```

## Phase 4: Verify

### Test on the host

```bash
gws drive files list --params '{"pageSize": 3}'
```

This should return a JSON response with up to 3 files from Google Drive.

### Test via agent

Tell the user:

> Google Workspace CLI is connected! Try sending one of these in your main channel:
>
> - `@Andy list my recent Google Drive files`
> - `@Andy what's on my Google Calendar today?`
> - `@Andy read the contents of my Google Sheet titled "Budget"`
>
> The agent can also discover new capabilities by exploring the skill files. Try:
>
> - `@Andy what Google Workspace tools do you have available?`

### Check logs if needed

```bash
tail -f logs/nanoclaw.log
```

## Updating the gws repo

To pick up new skills and CLI updates:

```bash
cd ~/.nanoclaw/gwcli && git pull
```

No container rebuild needed — the repo is mounted live. For CLI binary updates:

```bash
cd container && ./build.sh
```

## Troubleshooting

### gws command not found in container

Verify the Dockerfile includes `@googleworkspace/cli` in the global npm install line, then rebuild:

```bash
cd container && ./build.sh
```

### OAuth token expired

Re-authenticate:

```bash
gws auth login
```

### Container can't access gws credentials

- Verify `~/.config/gws/` is mounted: check `src/container-runner.ts` for the `.config/gws` mount
- Check container logs: `cat groups/main/logs/container-*.log | tail -50`

### Agent doesn't know about gws

- Verify `container/skills/gwcli/SKILL.md` exists
- Clear stale agent-runner copies: `rm -r data/sessions/*/agent-runner-src 2>/dev/null || true`
- Restart the service

### Skills repo not mounted

- Verify `~/.nanoclaw/gwcli` exists: `ls ~/.nanoclaw/gwcli/skills/`
- Check that `GWCLI_REPO_PATH` isn't set to a wrong path

## Removal

1. Remove `~/.config/gws` mount from `src/container-runner.ts`
2. Remove `~/.nanoclaw/gwcli` (repo) mount from `src/container-runner.ts`
3. Remove `@googleworkspace/cli` from the global npm install in `container/Dockerfile`
4. Delete `container/skills/gwcli/SKILL.md`
5. Remove `gwcli` from `.nanoclaw/state.yaml`
6. Clear stale agent-runner copies: `rm -r data/sessions/*/agent-runner-src 2>/dev/null || true`
7. Rebuild: `cd container && ./build.sh && cd .. && npm run build`
8. Restart: `launchctl kickstart -k gui/$(id -u)/com.nanoclaw` (macOS) or `systemctl --user restart nanoclaw` (Linux)
