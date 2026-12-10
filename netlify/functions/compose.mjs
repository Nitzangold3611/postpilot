import { handler, readJson, json, fail, env, gemini, partsOf, parseDataUrl } from './lib/common.mjs';
import { buildComposeInstruction, COMPOSE_SCHEMA, normaliseCompose } from './lib/prompts.mjs';

export default handler(async (req) => {
  const { brand, brief } = await readJson(req);
  if (!brand?.name || !brief?.description) return fail('חסרים פרטי מותג או תיאור הפוסט');

  const parts = [{ text: buildComposeInstruction(brand, brief) }];
  const logo = parseDataUrl(brand.logo);
  if (logo) parts.push({ inline_data: { mime_type: logo.mimeType, data: logo.data } });

  const data = await gemini(env('GEMINI_TEXT_MODEL', 'gemini-3.5-flash-lite'), {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.9,
      responseMimeType: 'application/json',
      responseSchema: COMPOSE_SCHEMA,
    },
  });

  const text = partsOf(data).map((p) => p.text || '').join('');
  if (!text) return fail('המודל לא החזיר תשובה', 502);
  return json({ ok: true, ...normaliseCompose(text) });
});

export const config = { path: '/api/compose' };
