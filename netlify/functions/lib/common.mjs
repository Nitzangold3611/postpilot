// Shared helpers for all PostPilot functions.

export const env = (name, fallback = '') => {
  const v = (globalThis.Netlify?.env?.get?.(name)) ?? process.env[name];
  return v === undefined || v === null || v === '' ? fallback : v;
};

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const fail = (message, status = 400, extra = {}) => json({ ok: false, error: message, ...extra }, status);

/** Returns an error Response when APP_PASSCODE is set and the request doesn't carry it. */
export const checkAccess = (req) => {
  const code = env('APP_PASSCODE');
  if (!code) return null;
  if (req.headers.get('x-app-passcode') === code) return null;
  return fail('קוד גישה שגוי או חסר. הגדר אותו במסך ההגדרות.', 401);
};

export const readJson = async (req) => {
  if (req.method !== 'POST') throw Object.assign(new Error('Method not allowed'), { status: 405 });
  try {
    return await req.json();
  } catch {
    throw Object.assign(new Error('גוף הבקשה אינו JSON תקין'), { status: 400 });
  }
};

/** Wraps a handler with access check + uniform error handling. */
export const handler = (fn) => async (req, context) => {
  const denied = checkAccess(req);
  if (denied) return denied;
  try {
    return await fn(req, context);
  } catch (err) {
    console.error(err);
    return fail(err.message || 'שגיאה לא צפויה', err.status || 500);
  }
};

/** "data:image/png;base64,AAA" -> { mimeType, data } */
export const parseDataUrl = (dataUrl) => {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Low-level call to Gemini generateContent. */
export const gemini = async (model, body) => {
  const key = env('GEMINI_API_KEY');
  if (!key) throw Object.assign(new Error('GEMINI_API_KEY לא מוגדר בשרת'), { status: 500 });
  const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = data?.error?.message || `Gemini error ${res.status}`;
    console.error('Gemini error', res.status, raw);
    throw Object.assign(new Error(friendlyGeminiError(res.status, raw, model)), { status: 502 });
  }
  return data;
};

/** Turns Google's long English errors into a short Hebrew message the user can act on. */
export const friendlyGeminiError = (status, raw = '', model = '') => {
  const text = String(raw);
  if (status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(text)) {
    if (/free_tier/i.test(text) && /limit:\s*0\b/.test(text)) {
      return 'המפתח של Gemini נמצא במסלול החינמי, שלא כולל את המודל הזה. צריך להפעיל חיוב (billing) ב-Google AI Studio.';
    }
    if (/per day|PerDay/i.test(text)) return 'נגמרה המכסה היומית של Gemini. אפשר להגדיל אותה בהגדרות החיוב ב-Google AI Studio, או לנסות מחר.';
    return 'יותר מדי בקשות ל-Gemini ברגע זה. נסה שוב בעוד דקה.';
  }
  if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(text)) return 'מפתח ה-Gemini לא תקין. בדוק את GEMINI_API_KEY ב-Netlify.';
  if (status === 403) return 'אין הרשאה לשימוש ב-Gemini עם המפתח הזה. בדוק שה-API מופעל בפרויקט ב-Google.';
  if (status === 404 || /no longer available|not found/i.test(text)) {
    return `המודל ${model} לא זמין יותר. צריך לעדכן את שם המודל (GEMINI_TEXT_MODEL / GEMINI_IMAGE_MODEL ב-Netlify).`;
  }
  if (/safety|blocked/i.test(text)) return 'Gemini חסם את הבקשה מטעמי בטיחות תוכן. נסה לנסח את הבריף אחרת.';
  if (status >= 500) return 'שירות Gemini לא זמין כרגע. נסה שוב בעוד כמה דקות.';
  return `שגיאה מ-Gemini: ${text.slice(0, 160)}`;
};

export const partsOf =(data) => data?.candidates?.[0]?.content?.parts || [];
