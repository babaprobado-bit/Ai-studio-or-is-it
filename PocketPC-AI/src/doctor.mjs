import { HopToDeskMcpClient } from './hoptodesk-mcp.mjs';

const minimumMajor = 22;
const currentMajor = Number(process.versions.node.split('.')[0]);

process.stdout.write('PocketPC AI - environment check\n\n');
process.stdout.write('Node.js: ' + process.versions.node + ' ');
if (currentMajor < minimumMajor) {
  process.stdout.write('(requires Node.js ' + minimumMajor + '+)\n');
  process.exitCode = 1;
  process.exit();
}
process.stdout.write('(OK)\n');

const client = new HopToDeskMcpClient();
try {
  const result = await client.connect();
  process.stdout.write('HopToDesk MCP: connected\n');
  process.stdout.write('Endpoint: ' + result.endpoint + '\n');
  process.stdout.write('Available tools: ' + (result.tools.join(', ') || 'none') + '\n');
  for (const required of ['screenshot', 'mouse_click', 'type_text', 'key_press']) {
    if (!result.tools.includes(required)) {
      process.stdout.write('Missing tool: ' + required + '\n');
      process.exitCode = 1;
    }
  }
} catch (error) {
  process.stderr.write('HopToDesk MCP: ' + error.message + '\n');
  process.exitCode = 1;
} finally {
  await client.disconnect();
}