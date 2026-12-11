// Gemini Interactions API helpers (video with Omni Flash, speech with the TTS models).
import { env } from './common.mjs';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

const err = (msg, status = 502) => Object.assign(new Error(msg), { status });

const friendly = (status, raw) => {
  const t = String(raw || '');
  if (status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(t)) return 'נגמרה המכסה של Gemini לסרטונים או לקול. בדוק את החיוב ב-Google AI Studio, או נסה שוב בעוד דקה.';
  if (status === 404 || /not found|no longer available/i.test(t)) return 'המודל לא זמין. בדוק את GEMINI_VIDEO_MODEL / GEMINI_TTS_MODEL ב-Netlify.';
  if (/safety|blocked|policy/i.test(t)) return 'Gemini חסם את הבקשה מטעמי בטיחות תוכן. נסה לנסח אחרת.';
  return `שגיאה מ-Gemini: ${t.slice(0, 160)}`;
};

export const call = async (path, { method = 'POST', body, fetchFn = fetch } = {}) => {
  const key = env('GEMINI_API_KEY');
  if (!key) throw err('GEMINI_API_KEY לא מוגדר בשרת', 500);
  const res = await fetchFn(`${BASE}/${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Interactions error', res.status, data?.error?.message);
    throw err(friendly(res.status, data?.error?.message));
  }
  return data;
};

/** Flattens all model_output content items of an Interaction. */
export const outputsOf = (interaction) => {
  const items = [];
  for (const step of interaction?.steps || []) {
    if (step.type !== 'model_output') continue;
    if (Array.isArray(step.content)) items.push(...step.content);
    else items.push(step); // some responses put type/data directly on the step
  }
  return items;
};

export const findOutput = (interaction, type) => outputsOf(interaction).find((x) => x.type === type);

export const VIDEO_MODEL = () => env('GEMINI_VIDEO_MODEL', 'gemini-omni-1.1-flash');
export const TTS_MODEL = () => env('GEMINI_TTS_MODEL', 'gemini-3.8-flash-tts');

/** Starts a video generation (or extension) in the background. Returns the interaction. */
export const startVideo = ({ prompt, aspectRatio = '9:16', refs = [], extendUri, fetchFn }) => {
  const input = [];
  if (extendUri) input.push({ type: 'video', uri: extendUri });
  for (const r of refs) input.push({ type: 'image', data: r.data, mime_type: r.mimeType });
  input.push({ type: 'text', text: prompt });
  return call('interactions', {
    fetchFn,
    body: {
      model: VIDEO_MODEL(),
      input,
      background: true,
      store: true,
      response_format: { type: 'video', aspect_ratio: aspectRatio, resolution: '720p', delivery: 'uri' },
      ...(extendUri ? { generation_config: { video_config: { task: 'extend' } } } : {}),
    },
  });
};

export const getInteraction = (id, fetchFn) => call(`interactions/${encodeURIComponent(id)}`, { method: 'GET', fetchFn });

/** Hebrew text → WAV data URL. */
export const speak = async ({ text, voice = 'Kore', fetchFn }) => {
  const data = await call('interactions', {
    fetchFn,
    body: {
      model: TTS_MODEL(),
      input: text,
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
    },
  });
  const audio = findOutput(data, 'audio');
  if (!audio?.data) throw err('לא נוצר קול. נסה טקסט קצר יותר.');
  return `data:${audio.mime_type || 'audio/wav'};base64,${audio.data}`;
};
