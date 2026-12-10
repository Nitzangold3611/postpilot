import { handler, readJson, json, fail, env, gemini, partsOf, parseDataUrl } from './lib/common.mjs';
import { buildImagePrompt, ASPECT_RATIOS, MAX_ATTACHMENTS } from './lib/prompts.mjs';

// Creates a poster with Nano Banana, or edits an existing one when `baseImage` + `instruction` are sent.
// attachments: [{ data: dataUrl, role: 'include'|'style', note }] – user files to feature or use as style reference.
export default handler(async (req) => {
  const {
    imagePrompt, logo, logoMode = 'overlay', logoPos = 'top-center',
    aspectRatio = '1:1', baseImage, instruction, attachments = [],
  } = await readJson(req);
  if (!ASPECT_RATIOS.includes(aspectRatio)) return fail('יחס תמונה לא נתמך');
  if (!imagePrompt && !(baseImage && instruction)) return fail('חסר פרומפט לתמונה');
  if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS) return fail(`אפשר לצרף עד ${MAX_ATTACHMENTS} תמונות`);

  const parts = [];
  const base = parseDataUrl(baseImage);
  const editing = !!(base && instruction);
  const logoImg = parseDataUrl(logo);
  const usable = [];

  if (editing) {
    parts.push({ inline_data: { mime_type: base.mimeType, data: base.data } });
  } else {
    for (const a of attachments) {
      const img = parseDataUrl(a?.data);
      if (!img) continue;
      parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } });
      usable.push({ role: a.role, note: String(a.note || '').slice(0, 200) });
    }
    if (logoMode === 'ai' && logoImg) parts.push({ inline_data: { mime_type: logoImg.mimeType, data: logoImg.data } });
  }
  parts.push({
    text: buildImagePrompt({
      imagePrompt, aspectRatio, logoMode, logoPos,
      hasLogo: !!logoImg, attachments: usable, instruction: editing ? instruction : '',
    }),
  });

  const data = await gemini(env('GEMINI_IMAGE_MODEL', 'gemini-nano-banana-2.1'), {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio },
    },
  });

  const img = partsOf(data).find((p) => p.inlineData || p.inline_data);
  const inline = img?.inlineData || img?.inline_data;
  if (!inline?.data) {
    const reason = data?.candidates?.[0]?.finishReason || 'unknown';
    return fail(`לא נוצרה תמונה (${reason}). נסה לנסח את הבקשה אחרת.`, 502);
  }
  const mime = inline.mimeType || inline.mime_type || 'image/png';
  return json({ ok: true, image: `data:${mime};base64,${inline.data}`, aspectRatio });
});

export const config = { path: '/api/generate-image' };
