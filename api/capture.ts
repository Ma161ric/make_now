/**
 * POST /api/capture   (Kurzbefehl "In DayFlow merken")
 * Header: Authorization: Bearer <Merken-Schlüssel aus den Einstellungen>
 * Body:   { url?: string, note?: string }   (JSON or form fields)
 * ->      text/plain, short enough for the iPhone notification the Kurzbefehl shows
 *
 * Saves a link plus "what do you want to do with it" to users/{uid}/saved. See _lib/capture.ts.
 */
import type { VercelRequest, VercelResponse } from './_lib/vercel.js';
import { HttpError } from './_lib/firebaseAdmin.js';
import { captureFrom, saveCaptured, uidForToken } from './_lib/capture.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (req.method !== 'POST') return res.status(405).send('Nur POST');
  try {
    const uid = await uidForToken(req.headers.authorization);
    let body: unknown = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = { url: body, note: body };
      }
    }
    const item = captureFrom(body, 'shortcut');
    await saveCaptured(uid, item);
    return res.status(200).send(`Gemerkt: ${item.note}`);
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).send(e.message);
    console.error('[capture] failed', e);
    return res.status(500).send('Hat nicht geklappt, versuch es nochmal.');
  }
}
