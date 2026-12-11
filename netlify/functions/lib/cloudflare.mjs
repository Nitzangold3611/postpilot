// Cloudflare Workers AI – free daily allocation, used for text-free poster backgrounds (FLUX).

export const CF_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export const friendlyCloudflareError = (status, raw = '') => {
  const text = String(raw);
  if (status === 429 || /limit|quota|neurons/i.test(text)) {
    return 'נגמרה המכסה היומית החינמית של Cloudflare. היא מתאפסת בכל לילה ב-02:00 (שעון ישראל), או שאפשר לעבור ל-Nano Banana.';
  }
  if (status === 401 || status === 403 || /auth/i.test(text)) {
    return 'הטוקן של Cloudflare לא תקין או חסרה לו הרשאת Workers AI. בדוק את CLOUDFLARE_API_TOKEN ב-Netlify.';
  }
  if (status === 404) return 'החשבון או המודל לא נמצאו ב-Cloudflare. בדוק את CLOUDFLARE_ACCOUNT_ID.';
  if (/nsfw|safety|flagged/i.test(text)) return 'Cloudflare חסם את הבקשה מטעמי בטיחות תוכן. נסה לנסח את הבריף אחרת.';
  return `שגיאה מ-Cloudflare: ${text.slice(0, 160)}`;
};

/** Returns a data URL (JPEG) of a square FLUX image. */
export const cloudflareImage = async ({ prompt, seed, cfg, fetchFn = fetch }) => {
  if (!cfg.accountId || !cfg.token) {
    throw Object.assign(new Error('Cloudflare לא מוגדר (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN)'), { status: 500 });
  }
  const res = await fetchFn(`https://api.cloudflare.com/client/v4/accounts/${cfg.accountId}/ai/run/${CF_IMAGE_MODEL}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify({ prompt, steps: 6, seed }),
  });
  const data = await res.json().catch(() => ({}));
  const image = data?.result?.image;
  if (!res.ok || data.success === false || !image) {
    const raw = data?.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`;
    console.error('Cloudflare error', res.status, raw);
    throw Object.assign(new Error(friendlyCloudflareError(res.status, raw)), { status: 502 });
  }
  return `data:image/jpeg;base64,${image}`;
};
