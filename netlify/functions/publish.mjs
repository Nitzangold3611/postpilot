import { getStore } from '@netlify/blobs';
import { handler, readJson, json, fail, env, parseDataUrl } from './lib/common.mjs';
import { PUBLISHERS } from './lib/publishers.mjs';

// Publishes one post to one network. The UI calls it once per selected network,
// so each network reports its own success or error.
export default handler(async (req) => {
  const { network, caption = '', image, target } = await readJson(req);
  const publish = PUBLISHERS[network];
  if (!publish) return fail(`רשת לא נתמכת לפרסום אוטומטי: ${network}`);
  const parsed = parseDataUrl(image);
  if (!parsed) return fail('חסרה תמונה לפרסום');

  const img = { mimeType: parsed.mimeType, buffer: Buffer.from(parsed.data, 'base64') };
  const cfg = {
    telegramToken: env('TELEGRAM_BOT_TOKEN'),
    fbVersion: env('FB_GRAPH_VERSION', 'v21.0'),
    fbPageId: env('FB_PAGE_ID'),
    fbPageToken: env('FB_PAGE_TOKEN'),
    igUserId: env('IG_USER_ID'),
  };

  let publicUrl = '';
  if (network === 'instagram') {
    // Instagram fetches the image from a URL, so store it in Netlify Blobs and serve it via /api/media/:id.
    const id = crypto.randomUUID();
    await getStore('postpilot-media').set(id, img.buffer, { metadata: { mimeType: img.mimeType } });
    publicUrl = `${new URL(req.url).origin}/api/media/${id}`;
  }

  const result = await publish({ caption, image: img, target, publicUrl, cfg });
  return json({ ok: true, network, ...result });
});

export const config = { path: '/api/publish' };
