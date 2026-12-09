import { handler, readJson, json, fail, env, gemini, partsOf, parseDataUrl } from './lib/common.mjs';
import { buildImagePrompt, ASPECT_RATIOS } from './lib/prompts.mjs';

// Creates a poster with Nano Banana, or edits an existing one when `baseImage` + `instruction` are sent.
export default handler(async (req) => {
  const { imagePrompt, logo, aspectRatio = '1:1', baseImage, instruction } = await readJson(req);
  if (!ASPECT_RATIOS.includes(aspectRatio)) return fail('יחס תמונה לא נתמך');
  if (!imagePrompt && !(baseImage && instruction)) return fail('חסר פרומפט לתמונה');

  const parts = [];
  const base = parseDataUrl(baseImage);
  const logoImg = parseDataUrl(logo);
  if (base && instruction) {
    parts.push({ inline_data: { mime_type: base.mimeType, data: base.data } });
  } else if (logoImg) {
    parts.push({ inline_data: { mime_type: logoImg.mimeType, data: logoImg.data } });
  }
  parts.push({
    text: buildImagePrompt({ imagePrompt, aspectRatio, hasLogo: !!logoImg, instruction: base ? instruction : '' }),
  });

  const data = await gemini(env('GEMINI_IMAGE_MODEL', 'gemini-3.1-flash-image'), {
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
