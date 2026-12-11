import { getStore } from '@netlify/blobs';
import { handler, json, fail, env } from './lib/common.mjs';
import { getInteraction, findOutput } from './lib/interactions.mjs';

// Polls a background video interaction. When done, copies the MP4 into Netlify Blobs and returns a local URL.
export default handler(async (req) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return fail('חסר מזהה');
  const it = await getInteraction(id);
  if (['failed', 'cancelled', 'incomplete'].includes(it.status)) return fail('יצירת הסרטון נכשלה. נסה לנסח אחרת או לקצר.', 502);
  if (it.status !== 'completed') return json({ ok: true, status: it.status || 'in_progress' });

  const video = findOutput(it, 'video');
  if (!video) return fail('הסרטון לא הוחזר מהמודל', 502);
  let bytes;
  if (video.data) bytes = Buffer.from(video.data, 'base64');
  else {
    const res = await fetch(video.uri, { headers: { 'x-goog-api-key': env('GEMINI_API_KEY') } });
    if (!res.ok) return fail(`הורדת הסרטון נכשלה (${res.status})`, 502);
    bytes = Buffer.from(await res.arrayBuffer());
  }
  const key = crypto.randomUUID();
  await getStore('postpilot-media').set(key, bytes, { metadata: { mimeType: video.mime_type || 'video/mp4' } });
  return json({ ok: true, status: 'completed', url: `/api/media/${key}`, fileUri: video.uri || null });
});

export const config = { path: '/api/video-status' };
