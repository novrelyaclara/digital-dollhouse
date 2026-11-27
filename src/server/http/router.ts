import type { IncomingMessage, ServerResponse } from 'node:http';
import { ZodError, type ZodTypeAny, type infer as ZodInfer } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const badRequest = (message: string, details?: unknown) => new HttpError(400, 'BAD_REQUEST', message, details);

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  user: AuthUser | null;
  ip: string;
  /** Validated body. Throws a 400 with field details if invalid. */
  parse<S extends ZodTypeAny>(schema: S, value?: unknown): ZodInfer<S>;
  /** The authenticated user, or a 401. */
  requireUser(): AuthUser;
  setCookie(cookie: string): void;
}

export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

interface Route {
  method: string;
  parts: string[];
  handler: Handler;
  auth: boolean;
  limit?: string;
}

export interface RouteOptions {
  auth?: boolean;
  /** Rate-limit bucket name. */
  limit?: string;
}

export class Router {
  private readonly routes: Route[] = [];

  add(method: string, path: string, handler: Handler, opts: RouteOptions = {}): this {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), handler, auth: opts.auth ?? true, limit: opts.limit });
    return this;
  }
  get(path: string, h: Handler, o?: RouteOptions) { return this.add('GET', path, h, o); }
  post(path: string, h: Handler, o?: RouteOptions) { return this.add('POST', path, h, o); }
  patch(path: string, h: Handler, o?: RouteOptions) { return this.add('PATCH', path, h, o); }
  put(path: string, h: Handler, o?: RouteOptions) { return this.add('PUT', path, h, o); }
  delete(path: string, h: Handler, o?: RouteOptions) { return this.add('DELETE', path, h, o); }

  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    const parts = pathname.split('/').filter(Boolean);
    let methodMismatch = false;
    for (const route of this.routes) {
      if (route.parts.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < parts.length; i++) {
        const rp = route.parts[i]!;
        const p = parts[i]!;
        if (rp.startsWith(':')) params[rp.slice(1)] = decodeURIComponent(p);
        else if (rp !== p) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (route.method !== method) {
        methodMismatch = true;
        continue;
      }
      return { route, params };
    }
    if (methodMismatch) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
    return null;
  }
}

export function parseWith<S extends ZodTypeAny>(schema: S, value: unknown): ZodInfer<S> {
  try {
    return schema.parse(value);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Some fields are invalid', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    }
    throw err;
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(json);
}

const MAX_BODY = 100 * 1024;

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  const ct = req.headers['content-type'] ?? '';
  if (!ct.includes('application/json')) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('Malformed JSON');
  }
}
