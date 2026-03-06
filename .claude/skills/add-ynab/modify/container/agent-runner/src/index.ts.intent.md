# Intent: container/agent-runner/src/index.ts modifications

## What changed
Added YNAB MCP server to the agent's available tools so it can query budgets, accounts, categories, transactions, payees, and scheduled transactions.

## Key sections

### allowedTools (inside runQuery -> query() call)
- Added: `'mcp__ynab__*'` after `'mcp__nanoclaw__*'` to allow all YNAB MCP tools

### mcpServers (inside runQuery -> query() call)
- Added: `ynab` MCP server alongside the existing `nanoclaw` server:
  ```typescript
  ynab: {
    command: 'npx',
    args: ['-y', '@stephendolan/ynab-cli', 'mcp'],
    env: {
      YNAB_API_KEY: sdkEnv.YNAB_API_KEY || '',
    },
  },
  ```

### Why explicit env block
The `sdkEnv` object is NOT set on `process.env` — secrets are kept isolated so Bash subprocesses can't see them (lines 511-512 of agent-runner). Without the explicit `env` pass-through, the MCP server subprocess would not have the API key. This is different from the nanoclaw MCP server which only needs non-secret config (JID, folder, isMain).

## Invariants
- The `nanoclaw` MCP server configuration is unchanged
- All existing allowed tools are preserved
- The query loop, IPC handling, MessageStream, and all other logic is untouched
- Hooks (PreCompact, sanitize Bash) are unchanged
- Output protocol (markers) is unchanged

## Must-keep
- The `nanoclaw` MCP server with its environment variables
- All existing allowedTools entries
- The hook system (PreCompact, PreToolUse sanitize)
- The IPC input/close sentinel handling
- The MessageStream class and query loop
