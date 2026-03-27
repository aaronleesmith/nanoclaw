# Intent: src/container-runner.ts modifications

## What changed
Added `N8N_MCP_URL` and `N8N_MCP_TOKEN` to the `readSecrets()` allowlist so the n8n MCP credentials are passed to the container via stdin.

## Key sections

### readSecrets()
- Added: `'N8N_MCP_URL'` and `'N8N_MCP_TOKEN'` to the `readEnvFile()` array:
  ```typescript
  function readSecrets(): Record<string, string> {
    return readEnvFile([
      'CLAUDE_CODE_OAUTH_TOKEN',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_BASE_URL',
      'ANTHROPIC_AUTH_TOKEN',
      'YNAB_API_KEY',
      'N8N_MCP_URL',
      'N8N_MCP_TOKEN',
    ]);
  }
  ```
- No new imports needed — credentials are passed via the existing stdin secret pipeline
- No volume mounts needed

## Invariants
- All existing mounts are unchanged
- All existing secrets in the allowlist are preserved
- No new imports
- `buildVolumeMounts`, `buildContainerArgs`, `runContainerAgent`, and all other functions are untouched

## Must-keep
- All existing volume mounts (project root, group dir, global, sessions, IPC, agent-runner, additional)
- The mount security model (allowlist validation for additional mounts)
- All existing secrets in `readSecrets()`
- Container lifecycle (spawn, timeout, output parsing)
