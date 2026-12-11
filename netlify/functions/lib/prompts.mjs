// Builds the instruction sent to the text model, and the final image prompt.
// Kept free of I/O so it can be unit-tested.

export const NETWORKS = ['facebook', 'instagram', 'telegram', 'linkedin', 'groups'];

const list = (v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : v || '');

export const buildComposeInstruction = (brand = {}, brief = {}) => {
  const facts = [
    brief.date && `תאריך: ${brief.date}`,
    brief.time && `שעה: ${brief.time}`,
    brief.price && `מחיר: ${brief.price}`,
    brief.discount && `הנחה: ${brief.discount}`,
    brief.location && `מיקום: ${brief.location}`,
  ].filter(Boolean).join('\n');

  return `אתה קופירייטר ומעצב שיווקי בכיר שכותב בעברית טבעית.
המשימה: להכין פוסט שיווקי לרשתות חברתיות, ופרומפט עיצובי למחולל תמונות (Nano Banana) שיצור פוסטר.

## המותג
שם: ${brand.name || ''}
תחום: ${brand.description || ''}
קהל יעד: ${list(brand.audience)}
טון: ${brand.tone || ''}
סגנון עיצוב: ${brand.style || ''}
צבעי מותג: ${list(brand.colors)}
פרטי קשר: ${brand.contact || ''}
מילים/נושאים אסורים: ${brand.bannedWords || 'אין'}

## הבריף
מטרה: ${brief.goal || ''}
תיאור: ${brief.description || ''}
${facts ? `פרטים קבועים (חובה להופיע כפי שהם):\n${facts}` : ''}
קריאה לפעולה: ${brief.cta || ''}
כותרת שהמשתמש ביקש: ${brief.headline || '(תציע אתה)'}
${describeAttachments(brief.attachments)}

## כללים
- אל תמציא מחירים, תאריכים או הבטחות שלא מופיעים בבריף.
- אל תמציא שירותים, תחומי התמחות, מוצרים, מחזורים או קורסים שלא מופיעים בתיאור המותג או בבריף.
- כתוב בכתיב מלא תקני (למשל "הירשמו" ולא "הרשמו", "צרו קשר"), ובדוק איות ופיסוק לפני שאתה מחזיר.
- שם המותג כבר מופיע בלוגו. אל תכתוב אותו שוב ככותרת או כטקסט על הפוסטר, אלא אם הבריף מבקש זאת במפורש. בטקסטים לרשתות מותר להזכיר אותו.
- כותרת הפוסטר: עד 6 מילים בעברית, קצרה וחזקה.
- imagePrompt באנגלית, מפורט: קומפוזיציה, תאורה, צבעי המותג, סגנון, ואיזה טקסט עברי בדיוק לכתוב על הפוסטר (כותרת + עד שורת משנה אחת). ציין שהטקסט העברי חייב להיות מדויק ומיושר לימין. אל תתאר את הלוגו – הוא מטופל בנפרד. אם יש תמונות מצורפות, התייחס אליהן לפי המספר שלהן (attached image 1, 2...) ולפי התפקיד שלהן.
- captions לכל רשת:
  facebook: 2-4 פסקאות קצרות, אמוג'י במידה.
  instagram: פתיח חזק, שורות קצרות, בלי לינקים.
  telegram: עד 900 תווים.
  linkedin: מקצועי, ערך לקורא.
  groups: טקסט לפרסום ידני בקבוצות, אישי ולא "פרסומי".
- hashtags: 5-8 בעברית או באנגלית, בלי סימן #.
- backgroundPrompt באנגלית: אותו עיצוב כמו imagePrompt אבל כרקע בלבד – בלי שום טקסט, אותיות או לוגו – עם אזור רגוע ופנוי לכותרת בשליש התחתון. עד 600 תווים.

החזר JSON בלבד במבנה:
{"headline": string, "subheadline": string, "imagePrompt": string, "backgroundPrompt": string, "captions": {"facebook": string, "instagram": string, "telegram": string, "linkedin": string, "groups": string}, "hashtags": string[]}`;
};

export const COMPOSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    subheadline: { type: 'STRING' },
    imagePrompt: { type: 'STRING' },
    backgroundPrompt: { type: 'STRING' },
    captions: {
      type: 'OBJECT',
      properties: Object.fromEntries(NETWORKS.map((n) => [n, { type: 'STRING' }])),
      required: NETWORKS,
    },
    hashtags: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['headline', 'imagePrompt', 'captions', 'hashtags'],
};

/** Normalises whatever the model returned into the shape the UI expects. */
export const normaliseCompose = (raw) => {
  const obj = typeof raw === 'string' ? JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')) : raw;
  const captions = {};
  for (const n of NETWORKS) captions[n] = String(obj?.captions?.[n] || '').trim();
  return {
    headline: String(obj?.headline || '').trim(),
    subheadline: String(obj?.subheadline || '').trim(),
    imagePrompt: String(obj?.imagePrompt || '').trim(),
    backgroundPrompt: String(obj?.backgroundPrompt || obj?.imagePrompt || '').trim(),
    captions,
    hashtags: (obj?.hashtags || []).map((h) => String(h).replace(/^#/, '').trim()).filter(Boolean),
  };
};

export const ASPECT_RATIOS = ['1:1', '4:5', '9:16', '16:9', '3:4', '4:3'];

export const ATTACHMENT_ROLES = { include: 'לשלב בפוסטר', style: 'השראה לסגנון בלבד' };
export const MAX_ATTACHMENTS = 3;

function describeAttachments(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const lines = list.slice(0, MAX_ATTACHMENTS).map((a, i) =>
    `תמונה מצורפת ${i + 1}: ${ATTACHMENT_ROLES[a.role] || ATTACHMENT_ROLES.include}${a.note ? ` – ${a.note}` : ''}`);
  return `תמונות שהמשתמש צירף לעיצוב:\n${lines.join('\n')}`;
}

export const LOGO_POSITIONS = {
  'top-center': 'top-center',
  'top-right': 'top-right corner',
  'top-left': 'top-left corner',
  'bottom-center': 'bottom-center',
};

/**
 * logoMode 'overlay' (default): the model leaves room and the browser stamps the original logo file,
 * so the logo is pixel-identical in every post. 'ai': the logo image is sent and blended in by the model.
 */
export const buildImagePrompt = ({ imagePrompt, aspectRatio, logoMode = 'overlay', hasLogo, logoPos = 'top-center', attachments = [], instruction }) => {
  if (instruction) {
    return `Edit the attached marketing poster: ${instruction}. Keep everything else identical, including the exact Hebrew text${logoMode === 'overlay' ? ' and the empty logo area' : ' and the logo'}.`;
  }
  const att = attachments.slice(0, MAX_ATTACHMENTS).map((a, i) => a.role === 'style'
    ? `Attached image ${i + 1} is a STYLE REFERENCE only: match its mood, palette and layout feel, but do not copy its content or text.`
    : `Attached image ${i + 1} must appear in the poster as a key visual${a.note ? ` (${a.note})` : ''}; keep it recognisable and do not distort people or products.`);
  const area = LOGO_POSITIONS[logoPos] || LOGO_POSITIONS['top-center'];
  const logo = logoMode === 'ai' && hasLogo
    ? `The LAST attached image is the brand logo: place it clearly at the ${area}, unaltered — do not redraw, restyle or distort it.`
    : `Do NOT draw any logo, monogram, emblem or brand name. Keep a calm, uncluttered area at the ${area} (about 30% of the width, 18% of the height) with no text or important objects — the real logo will be placed there afterwards.`;
  return [
    imagePrompt,
    ...att,
    logo,
    `Aspect ratio ${aspectRatio}. Social media marketing poster, clean professional layout, legible typography, right-to-left Hebrew text rendered exactly as specified, correct Hebrew spelling.`,
  ].filter(Boolean).join('\n\n');
};

/** Prompt for text-free engines (FLUX): Hebrew text is added later in the browser. Max 2048 chars for Cloudflare. */
export const buildBackgroundPrompt = (backgroundPrompt = '') => {
  const tail = '\n\nBackground artwork only for a social media post. Absolutely no text, no letters, no words, no numbers, no logos, no watermarks. Keep the lower third calm and uncluttered for a headline.';
  return String(backgroundPrompt).slice(0, 2048 - tail.length) + tail;
};

// ---------- video ----------
export const WORDS_PER_SECOND = 2.2; // comfortable Hebrew narration pace
export const VIDEO_MIN_SECONDS = 4;
export const VIDEO_MAX_SECONDS = 40;

export const clampSeconds = (s) => Math.min(VIDEO_MAX_SECONDS, Math.max(VIDEO_MIN_SECONDS, Math.round(Number(s) || 8)));

export const buildVideoScriptInstruction = ({ brand = {}, brief = {}, headline = '', seconds = 8, hasCharacter = false }) => {
  const words = Math.max(6, Math.round(clampSeconds(seconds) * WORDS_PER_SECOND));
  return `אתה במאי ותסריטאי של סרטוני רילס שיווקיים קצרים, וכותב בעברית טבעית בכתיב מלא.
מותג: ${brand.name || ''} – ${brand.description || ''}. טון: ${brand.tone || ''}. סגנון: ${brand.style || ''}. צבעים: ${(brand.colors || []).join(', ')}.
מטרת הסרטון: ${brief.goal || ''}. תיאור: ${brief.description || ''}. קריאה לפעולה: ${brief.cta || ''}. כותרת: ${headline}.
אורך הסרטון: ${clampSeconds(seconds)} שניות.

כללים:
- script: טקסט קריינות בעברית, בערך ${words} מילים (לא יותר), משפטים קצרים, מסתיים בקריאה לפעולה. אל תמציא מחירים, תאריכים, שירותים או הבטחות שלא מופיעים כאן.
- scriptNiqqud: אותו טקסט בדיוק, עם ניקוד מלא ומדויק, כדי שמנוע הקול יבטא נכון.
- scenePrompt: באנגלית, תיאור ויזואלי של הסרטון לפי סדר הזמן (shot by shot), מתאים לסגנון ולצבעי המותג. בלי שום טקסט על המסך, בלי כתוביות, בלי לוגו, ובלי דיבור או דיאלוג – רק מוזיקת רקע ואווירה.${hasCharacter ? ' The main character must be the person shown in <IMAGE_REF_0>: keep their face and look recognisable and natural.' : ''}
- extendPrompt: באנגלית, הוראה קצרה להמשך הסצנה באותו סגנון (בלי טקסט ובלי דיבור).

החזר JSON בלבד: {"script": string, "scriptNiqqud": string, "scenePrompt": string, "extendPrompt": string}`;
};

export const VIDEO_SCRIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    script: { type: 'STRING' }, scriptNiqqud: { type: 'STRING' },
    scenePrompt: { type: 'STRING' }, extendPrompt: { type: 'STRING' },
  },
  required: ['script', 'scriptNiqqud', 'scenePrompt', 'extendPrompt'],
};

/** Splits narration into subtitle chunks timed by word count across the video length. */
export const subtitleChunks = (script, seconds, maxWords = 6) => {
  const words = String(script || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const chunks = [];
  for (let i = 0; i < words.length; i += maxWords) chunks.push(words.slice(i, i + maxWords).join(' '));
  const per = seconds / words.length;
  let t = 0;
  return chunks.map((text) => {
    const n = text.split(' ').length;
    const c = { start: +t.toFixed(2), end: +(t + n * per).toFixed(2), text };
    t += n * per;
    return c;
  });
};
