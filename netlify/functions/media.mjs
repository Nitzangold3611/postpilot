import { getStore } from '@netlify/blobs';

// Serves stored images/videos (Instagram needs a public URL; videos are streamed to stay under response limits).
export default async (req, context) => {
  const id = context.params?.id || new URL(req.url).pathname.split('/').pop();
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) return new Response('Not found', { status: 404 });
  const store = getStore('postpilot-media');
  const meta = await store.getMetadata(id);
  if (!meta) return new Response('Not found', { status: 404 });
  const stream = await store.get(id, { type: 'stream' });
  return new Response(stream, {
    headers: {
      'content-type': meta.metadata?.mimeType || 'application/octet-stream',
      'cache-control': 'public, max-age=86400',
    },
  });
};

export const config = { path: '/api/media/:id' };
