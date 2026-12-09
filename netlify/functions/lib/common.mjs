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
    const msg = data?.error?.message || `Gemini error ${res.status}`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
  return data;
};

export const partsOf = (data) => data?.candidates?.[0]?.content?.parts || [];
