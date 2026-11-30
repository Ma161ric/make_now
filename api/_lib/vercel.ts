/**
 * Request/response types of Vercel's Node functions (the runtime adds query, cookies,
 * body and the status/json/send helpers to Node's own objects).
 *
 * Kept here instead of installing @vercel/node only for its types: that package pulls in
 * a whole build toolchain (esbuild, ajv, path-to-regexp …) and with it security alerts for
 * code that never runs in DayFlow. Vercel brings its own runtime when deploying.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export type VercelRequest = IncomingMessage & {
  query: Record<string, string | string[] | undefined>;
  cookies: Record<string, string>;
  body: any;
};

export type VercelResponse = ServerResponse & {
  status(code: number): VercelResponse;
  json(body: unknown): VercelResponse;
  send(body: unknown): VercelResponse;
  redirect(url: string): VercelResponse;
  redirect(status: number, url: string): VercelResponse;
};
