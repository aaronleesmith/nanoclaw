---
name: add-ynab
description: Add YNAB (You Need A Budget) integration to NanoClaw. The agent gets MCP tools to query and manage budgets, accounts, categories, transactions, payees, and scheduled transactions. Tool-only — no channel mode (YNAB has no inbound message concept).
---

# Add YNAB Integration

This skill adds YNAB (You Need A Budget) tools to NanoClaw via the `@stephendolan/ynab-cli` MCP server. The agent gets 17 tools: `list_budgets`, `get_budget`, `list_accounts`, `get_account`, `list_categories`, `get_category`, `update_category`, `list_transactions`, `get_transaction`, `list_transactions_by_account`, `list_transactions_by_category`, `list_payees`, `get_budget_month`, `list_scheduled_transactions`, `get_user`, `check_auth`, and `search_tools`.

This is always tool-only — YNAB has no inbound message concept, so no channel class is needed.

## Phase 1: Pre-flight

### Check if already applied

Read `.nanoclaw/state.yaml`. If `ynab` is in `applied_skills`, skip to Phase 3 (Setup). The code changes are already in place.

## Phase 2: Apply Code Changes

### Initialize skills system (if needed)

If `.nanoclaw/` directory doesn't exist yet:

```bash
npx tsx scripts/apply-skill.ts --init
```

### 1. Pass YNAB API key to container

Apply the changes described in `modify/src/container-runner.ts.intent.md` to `src/container-runner.ts`: add `'YNAB_API_KEY'` to the `readEnvFile()` array inside `readSecrets()`.

### 2. Add YNAB MCP server to agent runner

Apply the changes described in `modify/container/agent-runner/src/index.ts.intent.md` to `container/agent-runner/src/index.ts`:

- Add `'mcp__ynab__*'` to `allowedTools` (after `'mcp__nanoclaw__*'`)
- Add `ynab` MCP server to `mcpServers`:
  ```typescript
  ynab: {
    command: 'npx',
    args: ['-y', '@stephendolan/ynab-cli', 'mcp'],
    env: {
      YNAB_API_KEY: sdkEnv.YNAB_API_KEY || '',
    },
  },
  ```

**Important**: The explicit `env` block is required because `sdkEnv` is NOT set on `process.env` — secrets are kept isolated so Bash subprocesses can't see them. Without the explicit env pass-through, the MCP server subprocess wouldn't have the API key.

### 3. Ensure `bun` and `unzip` are in the container Dockerfile

The `@stephendolan/ynab-cli` package requires `bun` as its runtime (`#!/usr/bin/env bun`). If `bun` is not already installed in `container/Dockerfile`:

- Add `unzip` to the `apt-get install` list (bun's installer requires it)
- Add these lines after the apt-get block and before the npm global install:
  ```dockerfile
  # Install bun (needed by @stephendolan/ynab-cli and other MCP servers)
  RUN curl -fsSL https://bun.sh/install | BUN_INSTALL=/usr/local bash
  ENV PATH="/usr/local/bin:${PATH}"
  ```

`BUN_INSTALL=/usr/local` is required so bun lands in a shared path accessible to the `node` user at runtime (the Dockerfile builds as root but runs as `node`).

### 4. Record in state

Add `ynab` to `.nanoclaw/state.yaml` under `applied_skills`.

### 5. Validate

```bash
npm run build
```

Build must be clean before proceeding.

## Phase 3: Setup

### Get YNAB Personal Access Token

Tell the user:

> I need your YNAB Personal Access Token to connect:
>
> 1. Open https://app.ynab.com/settings/developer
> 2. Click **New Token**
> 3. Enter your YNAB password, then copy the token
>
> Paste the token here (it starts with a long string of characters).

### Save to .env

Once the user provides the token:

```bash
# Append to .env (create if missing)
echo 'YNAB_API_KEY=<token>' >> .env
```

### Clear stale agent-runner copies

Existing per-group agent-runner copies won't have the new YNAB server. Remove them so they get re-created from the updated source:

```bash
rm -r data/sessions/*/agent-runner-src 2>/dev/null || true
```

### Rebuild and restart

Rebuild the container (Dockerfile changed for bun, agent-runner changed for YNAB MCP server):

```bash
cd container && ./build.sh
```

Then compile and restart:

```bash
npm run build
launchctl kickstart -k gui/$(id -u)/com.nanoclaw  # macOS
# Linux: systemctl --user restart nanoclaw
```

## Phase 4: Verify

Tell the user:

> YNAB is connected! Send this in your main channel to test:
>
> `@Andy list my YNAB budgets`

The agent should respond with a list of budgets from the user's YNAB account.

### Check logs if needed

```bash
tail -f logs/nanoclaw.log
```

## Troubleshooting

### YNAB MCP server not responding

Test directly:

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | YNAB_API_KEY=your-token-here npx -y @stephendolan/ynab-cli mcp
```

### Auth errors (401/403)

- Verify the token is correct: `grep YNAB_API_KEY .env`
- Generate a new token at https://app.ynab.com/settings/developer
- Update `.env` and restart

### Container can't access YNAB tools

- Verify `YNAB_API_KEY` is in `readSecrets()` in `src/container-runner.ts`
- Verify the `ynab` MCP server is in `container/agent-runner/src/index.ts`
- Check container logs: `cat groups/main/logs/container-*.log | tail -50`

### `bun: No such file or directory` in container

The `@stephendolan/ynab-cli` uses `#!/usr/bin/env bun` as its shebang. If bun isn't installed in the container, the MCP server silently fails and the agent gets "unauthorized" errors (because the server never starts, so no API key is ever used).

Fix: ensure Phase 2 step 3 (bun in Dockerfile) was applied, then rebuild:

```bash
cd container && ./build.sh
```

Verify bun is accessible to the node user:

```bash
docker run --rm --entrypoint bun nanoclaw-agent-aarons:latest --version
```

## Removal

1. Remove `'YNAB_API_KEY'` from `readSecrets()` in `src/container-runner.ts`
2. Remove `ynab` MCP server and `'mcp__ynab__*'` from `container/agent-runner/src/index.ts`
3. Remove `ynab` from `.nanoclaw/state.yaml`
4. Remove `YNAB_API_KEY=...` line from `.env`
5. (Optional) Remove `bun` and `unzip` from `container/Dockerfile` if no other skills need them
6. Clear stale agent-runner copies: `rm -r data/sessions/*/agent-runner-src 2>/dev/null || true`
7. Rebuild: `cd container && ./build.sh && cd .. && npm run build && launchctl kickstart -k gui/$(id -u)/com.nanoclaw` (macOS) or `systemctl --user restart nanoclaw` (Linux)
