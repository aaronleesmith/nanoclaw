# Intent: container/agent-runner/src/index.ts modifications

## What changed
Added n8n MCP server using HTTP transport so the agent can access n8n workflows via the built-in MCP Server trigger node.

## Key sections

### allowedTools (inside runQuery -> query() call)
- Added: `'mcp__n8n__*'` after existing MCP wildcards to allow all n8n MCP tools

### mcpServers (inside runQuery -> query() call)
- Added: `n8n` MCP server using HTTP transport (not stdio):
  ```typescript
  n8n: {
    type: 'http',
    url: sdkEnv.N8N_MCP_URL || '',
    headers: {
      Authorization: `Bearer ${sdkEnv.N8N_MCP_TOKEN || ''}`,
    },
  },
  ```

### Why HTTP transport instead of stdio
n8n's MCP Server trigger node exposes a remote HTTP endpoint. The SDK connects directly to it — no local subprocess needed. Auth is via Bearer token in the Authorization header.

### Why sdkEnv is used
The `sdkEnv` object contains secrets merged from `containerInput.secrets` but is NOT set on `process.env`. This keeps credentials isolated from Bash subprocesses. The MCP HTTP config reads from `sdkEnv` at construction time, before the query starts.

## Invariants
- The `nanoclaw` and `ynab` MCP server configurations are unchanged
- All existing allowed tools are preserved
- The query loop, IPC handling, MessageStream, and all other logic is untouched
- Hooks (PreCompact, sanitize Bash) are unchanged
- Output protocol (markers) is unchanged

## Must-keep
- The `nanoclaw` MCP server with its environment variables
- The `ynab` MCP server with its environment variables
- All existing allowedTools entries
- The hook system (PreCompact, PreToolUse sanitize)
- The IPC input/close sentinel handling
- The MessageStream class and query loop
