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

## כללים
- אל תמציא מחירים, תאריכים או הבטחות שלא מופיעים בבריף.
- כותרת הפוסטר: עד 6 מילים בעברית, קצרה וחזקה.
- imagePrompt באנגלית, מפורט: קומפוזיציה, תאורה, צבעי המותג, סגנון, איפה למקם את הלוגו (שמצורף כתמונה) ואיזה טקסט עברי בדיוק לכתוב על הפוסטר (כותרת + עד שורת משנה אחת). ציין שהטקסט העברי חייב להיות מדויק ומיושר לימין.
- captions לכל רשת:
  facebook: 2-4 פסקאות קצרות, אמוג'י במידה.
  instagram: פתיח חזק, שורות קצרות, בלי לינקים.
  telegram: עד 900 תווים.
  linkedin: מקצועי, ערך לקורא.
  groups: טקסט לפרסום ידני בקבוצות, אישי ולא "פרסומי".
- hashtags: 5-8 בעברית או באנגלית, בלי סימן #.

החזר JSON בלבד במבנה:
{"headline": string, "subheadline": string, "imagePrompt": string, "captions": {"facebook": string, "instagram": string, "telegram": string, "linkedin": string, "groups": string}, "hashtags": string[]}`;
};

export const COMPOSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    subheadline: { type: 'STRING' },
    imagePrompt: { type: 'STRING' },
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
    captions,
    hashtags: (obj?.hashtags || []).map((h) => String(h).replace(/^#/, '').trim()).filter(Boolean),
  };
};

export const ASPECT_RATIOS = ['1:1', '4:5', '9:16', '16:9', '3:4', '4:3'];

export const buildImagePrompt = ({ imagePrompt, aspectRatio, hasLogo, instruction }) => {
  if (instruction) {
    return `Edit the attached marketing poster: ${instruction}. Keep everything else identical, including the logo and the exact Hebrew text.`;
  }
  return [
    imagePrompt,
    hasLogo ? 'Use the attached image as the brand logo: place it clearly and unaltered, do not redraw or distort it.' : '',
    `Aspect ratio ${aspectRatio}. Social media marketing poster, clean professional layout, legible typography, right-to-left Hebrew text rendered exactly as specified.`,
  ].filter(Boolean).join('\n\n');
};
