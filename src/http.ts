#!/usr/bin/env node
/**
 * Streamable HTTP MCP entry for Cloud Run (and local HTTP smoke).
 *
 * Stateless transport (no session affinity) so Cloud Run can scale horizontally.
 * Stdio remains the local plugin install path (`src/index.ts`).
 *
 * Env: SUPABASE_URL + SUPABASE_ANON_KEY (or REACT_APP_*). Never service-role.
 * PORT defaults to 8080 (Cloud Run injects PORT).
 */
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';

import {
  createSponsorServer,
  SERVER_NAME,
  SERVER_VERSION,
} from './createServer.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

async function handleMcp(req: Request, res: Response): Promise<void> {
  const server = createSponsorServer();
  const transport = new StreamableHTTPServerTransport({
    // Stateless: required for Cloud Run multi-instance / scale-to-zero.
    sessionIdGenerator: undefined,
  });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[employer-based-sponsors] MCP request error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  }
}

async function main(): Promise<void> {
  // No assertConfig() at startup: /health must answer without Supabase keys
  // (Cloud Run probes / local smoke). Each MCP tool asserts config per-call.
  // Bind 0.0.0.0 for Cloud Run; DNS-rebinding protection is for localhost only.
  const app = createMcpExpressApp({ host: HOST });

  app.get('/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      server: SERVER_NAME,
      version: SERVER_VERSION,
      transport: 'streamable-http',
    });
  });

  app.get('/', (_req, res) => {
    res.status(200).json({
      name: SERVER_NAME,
      version: SERVER_VERSION,
      mcp: '/mcp',
      health: '/health',
    });
  });

  app.post('/mcp', (req, res) => {
    void handleMcp(req, res);
  });
  app.get('/mcp', (req, res) => {
    void handleMcp(req, res);
  });
  app.delete('/mcp', (req, res) => {
    void handleMcp(req, res);
  });

  app.listen(PORT, HOST, () => {
    console.error(
      `[employer-based-sponsors] Streamable HTTP listening on http://${HOST}:${PORT}/mcp`
    );
  });
}

main().catch((err) => {
  console.error('[employer-based-sponsors] fatal:', err);
  process.exit(1);
});
