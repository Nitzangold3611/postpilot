import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildComposeInstruction, normaliseCompose, buildImagePrompt } from '../netlify/functions/lib/prompts.mjs';
import { telegram, facebook, instagram } from '../netlify/functions/lib/publishers.mjs';
import { parseDataUrl } from '../netlify/functions/lib/common.mjs';

const brand = { name: 'ITCB', description: 'עמותת הבודקים', audience: ['אנשי מקצוע'], tone: 'מקצועי', style: 'טכנולוגי', colors: ['#112233'] };
const brief = { goal: 'מבצע', description: 'הנחה על קורס', price: '1,990 ₪', cta: 'להירשם' };

test('compose instruction contains brand, brief facts and JSON contract', () => {
  const s = buildComposeInstruction(brand, brief);
  assert.match(s, /ITCB/);
  assert.match(s, /מחיר: 1,990 ₪/);
  assert.match(s, /"imagePrompt"/);
  assert.doesNotMatch(s, /תאריך:/); // empty facts are omitted
});

test('normaliseCompose handles fenced JSON and strips # from hashtags', () => {
  const raw = '```json\n{"headline":"כותרת","imagePrompt":"p","captions":{"facebook":"f"},"hashtags":["#בדיקות","QA"]}\n```';
  const r = normaliseCompose(raw);
  assert.equal(r.headline, 'כותרת');
  assert.equal(r.captions.facebook, 'f');
  assert.equal(r.captions.instagram, '');
  assert.deepEqual(r.hashtags, ['בדיקות', 'QA']);
});

test('image prompt: overlay mode leaves room and forbids drawing the logo', () => {
  const p = buildImagePrompt({ imagePrompt: 'X', aspectRatio: '4:5', hasLogo: true, logoPos: 'top-right' });
  assert.match(p, /Aspect ratio 4:5/);
  assert.match(p, /Do NOT draw any logo/);
  assert.match(p, /top-right corner/);
});

test('image prompt: ai mode sends logo, attachments get numbered roles', () => {
  const p = buildImagePrompt({ imagePrompt: 'X', aspectRatio: '1:1', logoMode: 'ai', hasLogo: true,
    attachments: [{ role: 'include', note: 'the team' }, { role: 'style' }] });
  assert.match(p, /LAST attached image is the brand logo/);
  assert.match(p, /Attached image 1 must appear[\s\S]*the team/);
  assert.match(p, /Attached image 2 is a STYLE REFERENCE/);
  assert.match(buildImagePrompt({ instruction: 'brighter' }), /^Edit the attached/);
});

test('compose instruction: spelling, no repeated brand name, attachments listed', () => {
  const s = buildComposeInstruction(brand, { ...brief, attachments: [{ role: 'style', note: 'פוסטר ישן' }] });
  assert.match(s, /כתיב מלא/);
  assert.match(s, /אל תכתוב אותו שוב/);
  assert.match(s, /אל תמציא שירותים/);
  assert.match(s, /תמונה מצורפת 1: השראה לסגנון בלבד – פוסטר ישן/);
});

test('parseDataUrl', () => {
  assert.deepEqual(parseDataUrl('data:image/png;base64,QUJD'), { mimeType: 'image/png', data: 'QUJD' });
  assert.equal(parseDataUrl('nope'), null);
});

const image = { mimeType: 'image/png', buffer: Buffer.from('png') };
const mockFetch = (responses) => {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts }); return { status: 200, json: async () => responses.shift() }; };
  fn.calls = calls;
  return fn;
};

test('telegram: short caption goes with photo', async () => {
  const f = mockFetch([{ ok: true, result: { message_id: 7 } }]);
  const r = await telegram({ caption: 'hi', image, target: '@ch', cfg: { telegramToken: 'T' }, fetchFn: f });
  assert.equal(r.externalId, '7');
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].url, /botT\/sendPhoto$/);
});

test('telegram: long caption is sent as a follow-up message', async () => {
  const f = mockFetch([{ ok: true, result: { message_id: 9 } }, { ok: true, result: {} }]);
  await telegram({ caption: 'א'.repeat(1500), image, target: '@ch', cfg: { telegramToken: 'T' }, fetchFn: f });
  assert.equal(f.calls.length, 2);
  assert.match(f.calls[1].url, /sendMessage$/);
  assert.equal(JSON.parse(f.calls[1].opts.body).reply_to_message_id, 9);
});

test('telegram: API error surfaces in Hebrew', async () => {
  const f = mockFetch([{ ok: false, description: 'chat not found' }]);
  await assert.rejects(telegram({ caption: 'x', image, target: '@x', cfg: { telegramToken: 'T' }, fetchFn: f }), /טלגרם: chat not found/);
});

test('facebook: posts photo to page', async () => {
  const f = mockFetch([{ id: '1', post_id: '123_456' }]);
  const r = await facebook({ caption: 'x', image, cfg: { fbPageId: '123', fbPageToken: 'tok', fbVersion: 'v21.0' }, fetchFn: f });
  assert.equal(r.externalId, '123_456');
  assert.match(f.calls[0].url, /graph\.facebook\.com\/v21\.0\/123\/photos/);
});

test('facebook: missing config fails fast', async () => {
  await assert.rejects(facebook({ caption: 'x', image, cfg: {} }), /לא מוגדר/);
});

test('instagram: container then publish', async () => {
  const f = mockFetch([{ id: 'c1' }, { id: 'm1' }]);
  const r = await instagram({ caption: 'x', publicUrl: 'https://s/a.png', cfg: { igUserId: '9', fbPageToken: 't', fbVersion: 'v21.0' }, fetchFn: f });
  assert.equal(r.externalId, 'm1');
  assert.match(f.calls[0].url, /\/9\/media$/);
  assert.match(f.calls[1].url, /\/9\/media_publish$/);
  assert.equal(new URLSearchParams(f.calls[1].opts.body).get('creation_id'), 'c1');
});

import { friendlyGeminiError } from '../netlify/functions/lib/common.mjs';
test('friendly Gemini errors', () => {
  const freeTier = 'You exceeded your current quota... generate_content_free_tier_requests, limit: 0, model: x';
  assert.match(friendlyGeminiError(429, freeTier), /להפעיל חיוב/);
  assert.match(friendlyGeminiError(429, 'Quota exceeded ... per minute'), /בעוד דקה/);
  assert.match(friendlyGeminiError(429, 'Generate content requests per day limit exceeded, limit: 50'), /המכסה היומית/);
  assert.match(friendlyGeminiError(404, 'models/x is no longer available', 'x'), /המודל x לא זמין/);
  assert.match(friendlyGeminiError(400, 'API key not valid'), /GEMINI_API_KEY/);
});

import { cloudflareImage, friendlyCloudflareError } from '../netlify/functions/lib/cloudflare.mjs';
import { buildBackgroundPrompt } from '../netlify/functions/lib/prompts.mjs';
test('cloudflare: returns jpeg data url and calls the FLUX endpoint', async () => {
  const f = mockFetch([{ success: true, result: { image: 'QUJD' } }]);
  f.okStatus = true;
  const fetchFn = async (url, opts) => { const r = await f(url, opts); return { ...r, ok: true }; };
  const img = await cloudflareImage({ prompt: 'p', seed: 1, cfg: { accountId: 'acc', token: 't' }, fetchFn });
  assert.equal(img, 'data:image/jpeg;base64,QUJD');
  assert.match(f.calls[0].url, /accounts\/acc\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell$/);
  assert.equal(f.calls[0].opts.headers.authorization, 'Bearer t');
});
test('cloudflare: friendly errors + missing config', async () => {
  assert.match(friendlyCloudflareError(429, 'daily free allocation exceeded'), /02:00/);
  assert.match(friendlyCloudflareError(401, 'Authentication error'), /CLOUDFLARE_API_TOKEN/);
  await assert.rejects(cloudflareImage({ prompt: 'p', cfg: {} }), /לא מוגדר/);
});
test('background prompt forbids text and fits 2048 chars', () => {
  const p = buildBackgroundPrompt('x'.repeat(5000));
  assert.ok(p.length <= 2048);
  assert.match(p, /no text/);
});
test('normaliseCompose falls back to imagePrompt for backgroundPrompt', () => {
  assert.equal(normaliseCompose({ imagePrompt: 'IP', captions: {}, hashtags: [] }).backgroundPrompt, 'IP');
});

import { startVideo, speak, outputsOf, findOutput } from '../netlify/functions/lib/interactions.mjs';
import { buildVideoScriptInstruction, subtitleChunks, clampSeconds } from '../netlify/functions/lib/prompts.mjs';
process.env.GEMINI_API_KEY ||= 'k';
const okFetch = (responses) => {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, body: opts.body ? JSON.parse(opts.body) : null }); return { ok: true, status: 200, json: async () => responses.shift() }; };
  fn.calls = calls; return fn;
};

test('video: new clip runs in background, 9:16, uri delivery, character image before text', async () => {
  const f = okFetch([{ id: 'i1', status: 'in_progress' }]);
  const it = await startVideo({ prompt: 'p', refs: [{ data: 'QUJD', mimeType: 'image/jpeg' }], fetchFn: f });
  assert.equal(it.id, 'i1');
  const b = f.calls[0].body;
  assert.equal(b.model, 'gemini-omni-1.1-flash');
  assert.equal(b.background, true);
  assert.deepEqual(b.response_format, { type: 'video', aspect_ratio: '9:16', resolution: '720p', delivery: 'uri' });
  assert.deepEqual(b.input.map((x) => x.type), ['image', 'text']);
  assert.equal(b.generation_config, undefined);
});

test('video: extension sends the previous video and task=extend', async () => {
  const f = okFetch([{ id: 'i2' }]);
  await startVideo({ prompt: 'continue', extendUri: 'https://files/abc', fetchFn: f });
  const b = f.calls[0].body;
  assert.deepEqual(b.input[0], { type: 'video', uri: 'https://files/abc' });
  assert.equal(b.generation_config.video_config.task, 'extend');
});

test('tts: returns wav data url from model_output content', async () => {
  const f = okFetch([{ steps: [{ type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: 'UklG' }] }] }]);
  assert.equal(await speak({ text: 'שָׁלוֹם', fetchFn: f }), 'data:audio/wav;base64,UklG');
  assert.deepEqual(f.calls[0].body.generation_config, { speech_config: [{ voice: 'Kore' }] });
});

test('outputsOf handles both step shapes', () => {
  const it = { steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: 'a' }] }, { type: 'model_output', mime_type: 'video/mp4', data: 'x' }] };
  assert.equal(outputsOf(it).length, 2);
  assert.equal(findOutput({ steps: [{ type: 'model_output', content: [{ type: 'video', uri: 'u' }] }] }, 'video').uri, 'u');
});

test('video script: word budget, niqqud field, character tag only with selfie', () => {
  const s = buildVideoScriptInstruction({ brand: { name: 'NGQA' }, seconds: 10, hasCharacter: true });
  assert.match(s, /בערך 22 מילים/);
  assert.match(s, /scriptNiqqud/);
  assert.match(s, /<IMAGE_REF_0>/);
  assert.doesNotMatch(buildVideoScriptInstruction({ brand: { name: 'x' }, seconds: 10 }), /IMAGE_REF/);
  assert.equal(clampSeconds(99), 40);
  assert.equal(clampSeconds(1), 4);
});

test('subtitles split by words and cover the whole duration', () => {
  const c = subtitleChunks('אחת שתיים שלוש ארבע חמש שש שבע שמונה', 8, 3);
  assert.equal(c.length, 3);
  assert.equal(c[0].start, 0);
  assert.equal(c.at(-1).end, 8);
});
