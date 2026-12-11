import { handler, readJson, json, fail, env } from './lib/common.mjs';
import { buildBackgroundPrompt } from './lib/prompts.mjs';
import { cloudflareImage } from './lib/cloudflare.mjs';

// Free engine: a text-free square background from Cloudflare FLUX.
// The browser adapts it to each format and adds the Hebrew headline and the logo.
export default handler(async (req) => {
  const { backgroundPrompt } = await readJson(req);
  if (!backgroundPrompt) return fail('חסר פרומפט לרקע');
  const image = await cloudflareImage({
    prompt: buildBackgroundPrompt(backgroundPrompt),
    seed: Math.floor(Math.random() * 1e9),
    cfg: { accountId: env('CLOUDFLARE_ACCOUNT_ID'), token: env('CLOUDFLARE_API_TOKEN') },
  });
  return json({ ok: true, image });
});

export const config = { path: '/api/generate-background' };
