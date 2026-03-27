---
name: add-n8n
description: Add n8n workflow automation integration to NanoClaw. The agent gets MCP tools to list, execute, and manage n8n workflows via n8n's built-in MCP Server trigger node (HTTP transport). Tool-only — no channel mode (n8n triggers are handled by n8n itself).
---

# Add n8n Integration

This skill adds n8n workflow automation tools to NanoClaw by connecting directly to n8n's built-in MCP Server trigger node over HTTP. The SDK connects to the remote n8n MCP endpoint — no local npm package or subprocess needed.

This is always tool-only — n8n has its own trigger system, so no channel class is needed.

## Phase 1: Pre-flight

### Check if already applied

Read `.nanoclaw/state.yaml`. If `n8n` is in `applied_skills`, skip to Phase 3 (Setup). The code changes are already in place.

## Phase 2: Apply Code Changes

### Initialize skills system (if needed)

If `.nanoclaw/` directory doesn't exist yet:

```bash
npx tsx scripts/apply-skill.ts --init
```

### 1. Pass n8n credentials to container

Apply the changes described in `modify/src/container-runner.ts.intent.md` to `src/container-runner.ts`: add `'N8N_MCP_URL'` and `'N8N_MCP_TOKEN'` to the `readEnvFile()` array inside `readSecrets()`.

### 2. Add n8n MCP server to agent runner

Apply the changes described in `modify/container/agent-runner/src/index.ts.intent.md` to `container/agent-runner/src/index.ts`:

- Add `'mcp__n8n__*'` to `allowedTools` (after existing MCP wildcards)
- Add `n8n` MCP server to `mcpServers` using HTTP transport:
  ```typescript
  n8n: {
    type: 'http',
    url: sdkEnv.N8N_MCP_URL || '',
    headers: {
      Authorization: `Bearer ${sdkEnv.N8N_MCP_TOKEN || ''}`,
    },
  },
  ```

**Note**: Unlike stdio-based MCP servers, HTTP transport connects directly to the remote n8n instance. Auth is passed via Bearer token in the Authorization header. No local subprocess is spawned.

### 3. No Dockerfile changes needed

HTTP transport is handled by the SDK itself. No additional packages or runtimes needed in the container.

### 4. Record in state

Add `n8n` to `.nanoclaw/state.yaml` under `applied_skills`.

### 5. Validate

```bash
npm run build
```

Build must be clean before proceeding.

## Phase 3: Setup

### Get n8n MCP credentials

The user needs to set up an MCP Server trigger node in n8n first:

> I need your n8n MCP server URL and access token:
>
> 1. In your n8n instance, create a workflow with an **MCP Server Trigger** node
> 2. Connect it to the tools/workflows you want the agent to access
> 3. Activate the workflow
> 4. Copy the **MCP Server URL** (e.g. `https://your-n8n.example.com/mcp-server/http`)
> 5. Copy the **MCP Access Token** from the trigger node settings
>
> Paste both here.

### Save to .env

Once the user provides the credentials:

```bash
# Append to .env (create if missing)
echo 'N8N_MCP_URL=<mcp-server-url>' >> .env
echo 'N8N_MCP_TOKEN=<mcp-access-token>' >> .env
```

### Clear stale agent-runner copies

Existing per-group agent-runner copies won't have the new n8n server. Remove them so they get re-created from the updated source:

```bash
rm -r data/sessions/*/agent-runner-src 2>/dev/null || true
```

### Rebuild and restart

Rebuild the container and compile:

```bash
npm run build
cd container && ./build.sh
```

Then restart:

```bash
# Linux (systemd)
systemctl --user restart nanoclaw

# macOS (launchd)
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```

## Phase 4: Verify

Tell the user:

> n8n is connected! Send this in your main channel to test:
>
> `@Andy list my n8n workflows`

The agent should respond using the tools exposed by your n8n MCP Server trigger node.

### Check logs if needed

```bash
tail -f logs/nanoclaw.log
```

## Troubleshooting

### n8n MCP server not responding

Test the endpoint directly:

```bash
curl -X POST https://your-n8n.example.com/mcp-server/http \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Auth errors (401/403)

- Verify the URL and token are correct: `grep N8N_ .env`
- Ensure the MCP Server trigger workflow is **activated** in n8n
- Regenerate the access token in the MCP Server trigger node settings
- Update `.env` and restart

### Container can't access n8n tools

- Verify `N8N_MCP_URL` and `N8N_MCP_TOKEN` are in `readSecrets()` in `src/container-runner.ts`
- Verify the `n8n` MCP server is in `container/agent-runner/src/index.ts`
- Check container logs: `cat groups/main/logs/container-*.log | tail -50`

### Network issues (n8n is remote)

The SDK connects from inside the container to your n8n instance over HTTPS. If connections fail:

- Verify the container has internet access: `docker run --rm nanoclaw-agent-aarons:latest curl -I https://your-n8n.example.com`
- Check if your n8n instance requires IP allowlisting
- Ensure the URL doesn't have a trailing slash

## Removal

1. Remove `'N8N_MCP_URL'` and `'N8N_MCP_TOKEN'` from `readSecrets()` in `src/container-runner.ts`
2. Remove `n8n` MCP server and `'mcp__n8n__*'` from `container/agent-runner/src/index.ts`
3. Remove `n8n` from `.nanoclaw/state.yaml`
4. Remove `N8N_MCP_URL=...` and `N8N_MCP_TOKEN=...` lines from `.env`
5. Clear stale agent-runner copies: `rm -r data/sessions/*/agent-runner-src 2>/dev/null || true`
6. Rebuild: `npm run build && cd container && ./build.sh` then restart the service
