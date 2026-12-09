// One publisher per network. Each gets { caption, image: {mimeType, buffer}, target, publicUrl, cfg, fetchFn }
// and returns { externalId } or throws.

const err = (msg) => Object.assign(new Error(msg), { status: 502 });

const blobOf = (image) => new Blob([image.buffer], { type: image.mimeType });

export const TELEGRAM_CAPTION_LIMIT = 1024;

export const telegram = async ({ caption, image, target, cfg, fetchFn = fetch }) => {
  if (!cfg.telegramToken) throw err('טלגרם לא מוגדר (TELEGRAM_BOT_TOKEN)');
  if (!target) throw err('חסר מזהה ערוץ/קבוצה בטלגרם (למשל @mychannel)');
  const form = new FormData();
  form.append('chat_id', target);
  form.append('photo', blobOf(image), 'poster.png');
  const short = caption.length <= TELEGRAM_CAPTION_LIMIT;
  if (short) form.append('caption', caption);
  const base = `https://api.telegram.org/bot${cfg.telegramToken}`;
  const res = await fetchFn(`${base}/sendPhoto`, { method: 'POST', body: form });
  const data = await res.json();
  if (!data.ok) throw err(`טלגרם: ${data.description || res.status}`);
  if (!short) {
    // Caption too long for a photo: send the text as a reply right after it.
    const r2 = await fetchFn(`${base}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: target, text: caption, reply_to_message_id: data.result.message_id }),
    });
    const d2 = await r2.json();
    if (!d2.ok) throw err(`טלגרם (טקסט): ${d2.description || r2.status}`);
  }
  return { externalId: String(data.result.message_id) };
};

export const facebook = async ({ caption, image, cfg, fetchFn = fetch }) => {
  if (!cfg.fbPageId || !cfg.fbPageToken) throw err('עמוד פייסבוק לא מוגדר (FB_PAGE_ID, FB_PAGE_TOKEN)');
  const form = new FormData();
  form.append('source', blobOf(image), 'poster.png');
  form.append('message', caption);
  form.append('access_token', cfg.fbPageToken);
  const res = await fetchFn(`https://graph.facebook.com/${cfg.fbVersion}/${cfg.fbPageId}/photos`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json();
  if (data.error) throw err(`פייסבוק: ${data.error.message}`);
  return { externalId: data.post_id || data.id };
};

export const instagram = async ({ caption, publicUrl, cfg, fetchFn = fetch }) => {
  if (!cfg.igUserId || !cfg.fbPageToken) throw err('אינסטגרם לא מוגדר (IG_USER_ID, FB_PAGE_TOKEN)');
  if (!publicUrl) throw err('אינסטגרם צריך כתובת ציבורית לתמונה');
  const graph = `https://graph.facebook.com/${cfg.fbVersion}/${cfg.igUserId}`;
  const post = async (url, params) => {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, access_token: cfg.fbPageToken }),
    });
    const data = await res.json();
    if (data.error) throw err(`אינסטגרם: ${data.error.message}`);
    return data;
  };
  const container = await post(`${graph}/media`, { image_url: publicUrl, caption });
  const published = await post(`${graph}/media_publish`, { creation_id: container.id });
  return { externalId: published.id };
};

export const PUBLISHERS = { telegram, facebook, instagram };
