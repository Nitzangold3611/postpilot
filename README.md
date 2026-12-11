# PostPilot

מחולל פוסטים שיווקיים: עונים על שאלות מנחות, מעלים לוגו, ו-PostPilot כותב טקסט לכל רשת (Gemini), מעצב פוסטר (Nano Banana) ומפרסם לטלגרם, לעמוד פייסבוק ולאינסטגרם. לקבוצות, וללינקדאין עד שלב 2, יש כפתור "העתק טקסט".

## מבנה

```
public/                 אפליקציית ה-RTL (HTML/CSS/JS, בלי build)
netlify/functions/
  compose.mjs           /api/compose         בריף ← טקסטים + פרומפט עיצובי (Gemini)
  generate-image.mjs    /api/generate-image  פוסטר / תיקון פוסטר (Nano Banana)
  generate-background.mjs /api/generate-background רקע בלי טקסט (Cloudflare FLUX, חינם)
  video-script.mjs      /api/video-script    תסריט קריינות בעברית + ניקוד + פרומפט סצנה
  video-start.mjs       /api/video-start     קליפ / הארכה ב-Gemini Omni Flash (ברקע)
  video-status.mjs      /api/video-status    בדיקת מצב, שמירת ה-MP4 ב-Netlify Blobs
  tts.mjs               /api/tts             קריינות בעברית (Gemini TTS)
  publish.mjs           /api/publish         פרסום לרשת אחת
  media.mjs             /api/media/:id       מגיש תמונות לאינסטגרם (Netlify Blobs)
  health.mjs            /api/health          אילו חיבורים מוגדרים
  lib/                  prompts, publishers, helpers
tests/                  בדיקות יחידה (npm test)
```

## הקמה

1. יוצרים ריפו ב-GitHub ודוחפים את הענף `dev`.
2. ב-Netlify: Add new site → Import from Git → בוחרים את הריפו ואת הענף לפריסה.
3. מגדירים משתני סביבה (Site configuration → Environment variables), לפי `.env.example`:
   - `GEMINI_API_KEY` – חובה. מפתח בתשלום מ-Google AI Studio (Nano Banana דורש billing).
   - `GEMINI_IMAGE_MODEL` – ברירת מחדל `gemini-nano-banana-2.1` (Nano Banana 2.1). אפשר להחליף ל-Pro.
   - `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` – לא חובה. מנוע חינמי (FLUX, ‏10,000 Neurons ביום). טוקן עם הרשאת **Workers AI – Read**, ב-dash.cloudflare.com → My Profile → API Tokens.
   - `APP_PASSCODE` – מומלץ, כדי שזרים לא ישתמשו בקרדיט שלך. מזינים אותו במסך ההגדרות באפליקציה.
   - `TELEGRAM_BOT_TOKEN` – בוט מ-@BotFather, שמוסיפים כמנהל לערוץ או לקבוצה. את שם הערוץ (`@channel`) מזינים בהגדרות.
   - `FB_PAGE_ID`, `FB_PAGE_TOKEN`, `IG_USER_ID` – מאפליקציית Meta עם ההרשאות `pages_manage_posts`, `instagram_content_publish`.
4. פיתוח מקומי: `npm install` ואז `npx netlify dev`.

## סרטונים

- מודלים (אפשר להחליף במשתני סביבה): `GEMINI_VIDEO_MODEL` (ברירת מחדל `gemini-omni-1.1-flash`), `GEMINI_TTS_MODEL` (`gemini-3.8-flash-tts`).
- המודל לא מקבל משך; הסרטון מוארך בשלבים של 3–10 שניות עד 40 שניות, והדפדפן חותך לאורך שנבחר בסרגל.
- הכתוביות, הלוגו והקריינות מורכבים בדפדפן (בזמן אמת), כך שהעברית מדויקת. הפלט MP4 ב-Chrome/Safari, WebM בדפדפנים אחרים.
- הדמות נוצרת מ-3 פריימים של צילום קצר (דורש אישור הסכמה). הקול לא מסונכרן לשפתיים – הקריינות מושמעת מעל.

## מגבלות ידועות (MVP)

- הנתונים (ערכת מותג, היסטוריה) נשמרים בדפדפן; התמונות המלאות לא נשמרות אחרי רענון – מורידים אותן מהסטודיו.
- יצירת תמונה לוקחת 10–30 שניות. אם מופיעה שגיאת timeout ב-Netlify, צריך להאריך את זמן הריצה של הפונקציות בהגדרות האתר.
- קבוצות פייסבוק: Meta הסירה את ה-Groups API ב-2024, לכן הפרסום בהן ידני.
- תזמון, לינקדאין ו-Supabase – בשלב 2 (ראו מסמך האפיון).
