import { json, env } from './lib/common.mjs';

// Tells the UI which integrations are configured on the server (never returns the secrets).
export default async () =>
  json({
    ok: true,
    passcodeRequired: !!env('APP_PASSCODE'),
    gemini: !!env('GEMINI_API_KEY'),
    cloudflare: !!(env('CLOUDFLARE_ACCOUNT_ID') && env('CLOUDFLARE_API_TOKEN')),
    textModel: env('GEMINI_TEXT_MODEL', 'gemini-3.5-flash-lite'),
    imageModel: env('GEMINI_IMAGE_MODEL', 'gemini-nano-banana-2.1'),
    videoModel: env('GEMINI_VIDEO_MODEL', 'gemini-omni-1.1-flash'),
    ttsModel: env('GEMINI_TTS_MODEL', 'gemini-3.8-flash-tts'),
    networks: {
      telegram: !!env('TELEGRAM_BOT_TOKEN'),
      facebook: !!(env('FB_PAGE_ID') && env('FB_PAGE_TOKEN')),
      instagram: !!(env('IG_USER_ID') && env('FB_PAGE_TOKEN')),
      linkedin: false,
    },
  });

export const config = { path: '/api/health' };
