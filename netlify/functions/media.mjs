import { getStore } from '@netlify/blobs';

// Serves images stored by /api/publish, so Instagram (which needs a public URL) can fetch them.
export default async (req, context) => {
  const id = context.params?.id || new URL(req.url).pathname.split('/').pop();
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) return new Response('Not found', { status: 404 });
  const store = getStore('postpilot-media');
  const entry = await store.getWithMetadata(id, { type: 'arrayBuffer' });
  if (!entry) return new Response('Not found', { status: 404 });
  return new Response(entry.data, {
    headers: {
      'content-type': entry.metadata?.mimeType || 'image/png',
      'cache-control': 'public, max-age=86400',
    },
  });
};

export const config = { path: '/api/media/:id' };
