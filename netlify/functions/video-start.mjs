import { handler, readJson, json, fail, parseDataUrl } from './lib/common.mjs';
import { startVideo } from './lib/interactions.mjs';

// Starts Omni Flash in the background (new clip, or an extension of the previous clip). The client polls /api/video-status.
export default handler(async (req) => {
  const { prompt, aspectRatio = '9:16', refs = [], extendUri } = await readJson(req);
  if (!prompt) return fail('חסר תיאור לסרטון');
  if (!['9:16', '16:9'].includes(aspectRatio)) return fail('יחס לא נתמך לסרטון');
  if (refs.length > 3) return fail('אפשר עד 3 תמונות של הדמות');
  const images = refs.map(parseDataUrl).filter(Boolean);
  const it = await startVideo({ prompt, aspectRatio, refs: images, extendUri });
  return json({ ok: true, id: it.id, status: it.status });
});

export const config = { path: '/api/video-start' };
