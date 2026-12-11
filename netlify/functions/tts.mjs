import { handler, readJson, json, fail } from './lib/common.mjs';
import { speak } from './lib/interactions.mjs';

const VOICES = ['Kore', 'Puck', 'Zephyr', 'Charon', 'Aoede', 'Fenrir'];

// Hebrew text (ideally with niqqud) → speech (WAV) with Gemini TTS.
export default handler(async (req) => {
  const { text, voice = 'Kore' } = await readJson(req);
  if (!text || text.length > 2000) return fail('הטקסט לקריינות ריק או ארוך מדי');
  if (!VOICES.includes(voice)) return fail('קול לא מוכר');
  const audio = await speak({ text, voice });
  return json({ ok: true, audio });
});

export const config = { path: '/api/tts' };
