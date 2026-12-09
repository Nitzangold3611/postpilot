import { json, env } from './lib/common.mjs';

// Tells the UI which integrations are configured on the server (never returns the secrets).
export default async () =>
  json({
    ok: true,
    passcodeRequired: !!env('APP_PASSCODE'),
    gemini: !!env('GEMINI_API_KEY'),
    textModel: env('GEMINI_TEXT_MODEL', 'gemini-2.5-flash'),
    imageModel: env('GEMINI_IMAGE_MODEL', 'gemini-3.1-flash-image'),
    networks: {
      telegram: !!env('TELEGRAM_BOT_TOKEN'),
      facebook: !!(env('FB_PAGE_ID') && env('FB_PAGE_TOKEN')),
      instagram: !!(env('IG_USER_ID') && env('FB_PAGE_TOKEN')),
      linkedin: false,
    },
  });

export const config = { path: '/api/health' };
