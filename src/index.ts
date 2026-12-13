#!/usr/bin/env node
/**
 * employer-based-sponsor-plugin MCP server (stdio).
 *
 * Local / marketplace plugin install path. For remote Cloud Run hosting see
 * `src/http.ts` and `docs/CLOUD_RUN.md`.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { assertConfig, createSponsorServer } from './createServer.js';

async function main(): Promise<void> {
  assertConfig();
  const server = createSponsorServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[employer-based-sponsors] fatal:', err);
  process.exit(1);
});
