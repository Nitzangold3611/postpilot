import { handler, readJson, json, fail, env, gemini, partsOf } from './lib/common.mjs';
import { buildVideoScriptInstruction, VIDEO_SCRIPT_SCHEMA, clampSeconds } from './lib/prompts.mjs';

// Hebrew narration (plain + with niqqud for the voice) and an English scene prompt for the video model.
export default handler(async (req) => {
  const { brand, brief, headline, seconds, hasCharacter } = await readJson(req);
  if (!brand?.name) return fail('חסרים פרטי מותג');
  const data = await gemini(env('GEMINI_TEXT_MODEL', 'gemini-3.5-flash-lite'), {
    contents: [{ role: 'user', parts: [{ text: buildVideoScriptInstruction({ brand, brief, headline, seconds, hasCharacter }) }] }],
    generationConfig: { temperature: 0.8, responseMimeType: 'application/json', responseSchema: VIDEO_SCRIPT_SCHEMA },
  });
  const text = partsOf(data).map((p) => p.text || '').join('');
  const out = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  return json({ ok: true, seconds: clampSeconds(seconds), ...out });
});

export const config = { path: '/api/video-script' };
