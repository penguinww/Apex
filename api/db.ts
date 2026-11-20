import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDbGet, handleDbPost } from '../src/db/database';
import type { DbApiRequest } from '../src/db/types';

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
      const urlObj = new URL(req.url || '/api/db', 'http://localhost');
      const getParam = (key: string): string | undefined => {
        const qVal = req.query?.[key];
        if (typeof qVal === 'string' && qVal.length > 0) return qVal;
        const sVal = urlObj.searchParams.get(key);
        return sVal !== null && sVal.length > 0 ? sVal : undefined;
      };
      const limitStr = getParam('limit');
      const result = handleDbGet({
        action: getParam('action') ?? 'stats',
        track: getParam('track'),
        series: getParam('series'),
        driverId: getParam('driverId'),
        limit: limitStr ? Number(limitStr) : undefined,
      });
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (req.method === 'POST') {
      const body = (await readJsonBody(req)) as DbApiRequest;
      const result = handleDbPost(body);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed', serverTimeMs: Date.now() });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal database error';
    sendJson(res, 500, { ok: false, error: message, serverTimeMs: Date.now() });
  }
}
