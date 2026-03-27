import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf-8');

describe('add-n8n skill', () => {
  it('container-runner includes N8N_MCP_URL in readSecrets', () => {
    expect(read('src/container-runner.ts')).toContain('N8N_MCP_URL');
  });

  it('container-runner includes N8N_MCP_TOKEN in readSecrets', () => {
    expect(read('src/container-runner.ts')).toContain('N8N_MCP_TOKEN');
  });

  it('agent-runner has n8n MCP server with http type', () => {
    const content = read('container/agent-runner/src/index.ts');
    expect(content).toContain('mcp__n8n__*');
    expect(content).toContain("type: 'http'");
    expect(content).toContain('N8N_MCP_URL');
  });

  it('agent-runner passes auth token via Bearer header', () => {
    const content = read('container/agent-runner/src/index.ts');
    expect(content).toContain('N8N_MCP_TOKEN');
    expect(content).toContain('Authorization');
  });
});
