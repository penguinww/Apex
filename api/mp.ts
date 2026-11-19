import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleMpAction, handleMpGet } from '../src/multiplayer/roomStore';
import type { MpApiRequest } from '../src/multiplayer/types';

interface VercelLikeRequest extends IncomingMessage {
  query?: Record<string, unknown>;
  body?: unknown;
}

interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
}

function sendJson(res: VercelLikeResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: VercelLikeRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    return req.body;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return;
  }

  try {
    if (req.method === 'GET') {
      const urlObj = new URL(req.url || '/api/mp', 'http://localhost');
      const roomParam =
        (typeof req.query?.room === 'string' ? req.query.room : null) ||
        urlObj.searchParams.get('room') ||
        '';
      const result = await handleMpGet(roomParam);
      sendJson(res, result.ok ? 200 : 404, result);
      return;
    }

    if (req.method === 'POST') {
      const body = (await readJsonBody(req)) as MpApiRequest;
      const result = await handleMpAction(body);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    sendJson(res, 500, { ok: false, error: message, serverTimeMs: Date.now() });
  }
}
