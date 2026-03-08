# Intent: src/container-runner.ts modifications

## What changed
Added two volume mounts for Google Workspace CLI (`gws`):
1. `~/.config/gws/` for OAuth credentials
2. The cloned `googleworkspace/cli` repo for skill files and documentation

## Key sections

### buildVolumeMounts()
- Added: GWS credentials mount after the Gmail credentials mount (or after the `.claude` sessions mount if Gmail isn't present):
  ```
  const gwsConfigDir = path.join(homeDir, '.config', 'gws');
  if (fs.existsSync(gwsConfigDir)) {
    mounts.push({
      hostPath: gwsConfigDir,
      containerPath: '/home/node/.config/gws',
      readonly: false,  // gws may need to refresh OAuth tokens
    });
  }
  ```
- Added: GWS repo mount (read-only) after the credentials mount:
  ```
  const gwsRepoPath = process.env.GWCLI_REPO_PATH || path.join(homeDir, '.nanoclaw', 'gwcli');
  if (fs.existsSync(gwsRepoPath)) {
    mounts.push({
      hostPath: gwsRepoPath,
      containerPath: '/workspace/extra/gwcli',
      readonly: true,
    });
  }
  ```
- Uses `os.homedir()` to resolve the home directory (already imported if Gmail skill is applied; add `os` import if not present)
- Credentials mount is read-write because gws needs to refresh OAuth tokens
- Repo mount is read-only — agents browse skills and docs but don't modify the repo
- Both mounts are conditional — only added if the directories exist on the host
- `GWCLI_REPO_PATH` env var allows overriding the default repo location

## Invariants
- All existing mounts are unchanged
- Mount ordering is preserved (gwcli added after Gmail mount or after sessions mount, before IPC mount)
- The `buildContainerArgs`, `runContainerAgent`, and all other functions are untouched
- Additional mount validation via `validateAdditionalMounts` is unchanged

## Must-keep
- All existing volume mounts (project root, group dir, global, sessions, IPC, agent-runner, additional)
- The mount security model (allowlist validation for additional mounts)
- The `readSecrets` function and stdin-based secret passing
- Container lifecycle (spawn, timeout, output parsing)
- Gmail credentials mount (if present)
