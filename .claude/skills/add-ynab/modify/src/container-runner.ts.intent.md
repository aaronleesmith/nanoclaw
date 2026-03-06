# Intent: src/container-runner.ts modifications

## What changed
Added `YNAB_API_KEY` to the `readSecrets()` allowlist so the YNAB Personal Access Token is passed to the container via stdin.

## Key sections

### readSecrets()
- Added: `'YNAB_API_KEY'` to the `readEnvFile()` array:
  ```typescript
  function readSecrets(): Record<string, string> {
    return readEnvFile([
      'CLAUDE_CODE_OAUTH_TOKEN',
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_BASE_URL',
      'ANTHROPIC_AUTH_TOKEN',
      'YNAB_API_KEY',
    ]);
  }
  ```
- No new imports needed — YNAB uses env var auth, not file-based credentials
- No volume mounts needed — the API key is passed via the existing stdin secret pipeline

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
