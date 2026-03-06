import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');

describe('add-ynab skill', () => {
  it('container-runner includes YNAB_API_KEY in readSecrets', () => {
    expect(read('src/container-runner.ts')).toContain('YNAB_API_KEY');
  });

  it('agent-runner has ynab MCP server', () => {
    const content = read('container/agent-runner/src/index.ts');
    expect(content).toContain('mcp__ynab__*');
    expect(content).toContain('@stephendolan/ynab-cli');
  });

  it('agent-runner passes YNAB_API_KEY env to ynab MCP server', () => {
    const content = read('container/agent-runner/src/index.ts');
    expect(content).toContain("YNAB_API_KEY: sdkEnv.YNAB_API_KEY || ''");
  });
});
