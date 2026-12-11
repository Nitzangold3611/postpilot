// PostPilot – single-page app (no build step).
// Data lives in localStorage for the MVP; generated images stay in memory for the session.

const $app = document.getElementById('app');

// ---------- storage ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('pp.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => {
    try { localStorage.setItem('pp.' + k, JSON.stringify(v)); }
    catch { toast('האחסון בדפדפן מלא – מחק פוסטים ישנים', true); }
  },
};

// Session state (images are too big for localStorage)
// images = what the user sees/publishes (with logo stamped); raw = the model output without the logo.
const session = { compose: null, images: {}, raw: {}, format: '1:1', results: {}, health: null };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------- brands (several per browser, one active) ----------
const brands = {
  all() {
    const old = store.get('brand'); // migrate the single-brand format of v0.1
    if (old && !store.get('brands')) {
      const id = uid();
      store.set('brands', [{ ...old, id }]);
      store.set('activeBrandId', id);
      store.set('posts', store.get('posts', []).map((p) => ({ brandId: id, ...p })));
      localStorage.removeItem('pp.brand');
    }
    return store.get('brands', []);
  },
  get(id) { return this.all().find((b) => b.id === id) || null; },
  active() { const list = this.all(); return list.find((b) => b.id === store.get('activeBrandId')) || list[0] || null; },
  setActive(id) { store.set('activeBrandId', id); },
  save(brand) {
    const list = this.all();
    const i = list.findIndex((b) => b.id === brand.id);
    if (i >= 0) list[i] = brand; else list.push(brand);
    store.set('brands', list);
  },
  remove(id) {
    store.set('brands', this.all().filter((b) => b.id !== id));
    store.set('posts', store.get('posts', []).filter((p) => p.brandId !== id));
    localStorage.removeItem('pp.brandDraft:' + id);
    if (store.get('activeBrandId') === id) store.set('activeBrandId', this.all()[0]?.id || null);
  },
};

let toastTimer;
function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 3500);
}

async function api(path, body) {
  const settings = store.get('settings', {});
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-app-passcode': settings.passcode || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data;
  try { data = await res.json(); } catch { data = { ok: false, error: `שגיאת שרת (${res.status})` }; }
  if (!res.ok || data.ok === false) throw new Error(data.error || `שגיאה ${res.status}`);
  return data;
}

async function health() {
  if (session.health) return session.health;
  try { session.health = await api('/api/health'); }
  catch { session.health = { ok: false, networks: {} }; }
  return session.health;
}

// Resize an image file to a PNG data URL (keeps logo transparency).
function fileToDataUrl(file, max = 768, type = 'image/png') {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL(type, 0.85));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('לא הצלחתי לקרוא את התמונה'));
    img.src = URL.createObjectURL(file);
  });
}

function thumbOf(dataUrl, size = 320) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const s = Math.min(1, size / Math.max(img.width, img.height));
      c.width = img.width * s; c.height = img.height * s;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

// Pick up to 3 dominant, distinct colours from the logo.
function extractColors(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 64, 64);
      const px = ctx.getImageData(0, 0, 64, 64).data;
      const buckets = new Map();
      for (let i = 0; i < px.length; i += 4) {
        const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
        if (a < 128 || (r > 235 && g > 235 && b > 235)) continue;
        const key = [r, g, b].map((v) => Math.round(v / 32) * 32).join(',');
        buckets.set(key, (buckets.get(key) || 0) + 1);
      }
      const sorted = [...buckets.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k.split(',').map(Number));
      const picked = [];
      for (const col of sorted) {
        if (picked.every((p) => Math.hypot(p[0] - col[0], p[1] - col[1], p[2] - col[2]) > 70)) picked.push(col);
        if (picked.length === 3) break;
      }
      const hex = (v) => Math.min(255, v).toString(16).padStart(2, '0');
      resolve(picked.map(([r, g, b]) => `#${hex(r)}${hex(g)}${hex(b)}`));
    };
    img.onerror = () => resolve([]);
    img.src = dataUrl;
  });
}

// ---------- question definitions ----------
const BRAND_STEPS = [
  { key: 'name', q: 'מה שם העסק או הארגון?', hint: 'כך הוא יופיע בפוסטים.', type: 'text', required: true, placeholder: 'למשל: עמותת הבודקים' },
  { key: 'logo', q: 'העלה את הלוגו', hint: 'PNG עם רקע שקוף עובד הכי טוב. Nano Banana ישלב אותו בפוסטר.', type: 'logo', required: true },
  { key: 'description', q: 'במה העסק עוסק, במשפט אחד?', hint: 'זה עוזר ל-AI להבין את ההקשר.', type: 'textarea', required: true, placeholder: 'למשל: קהילת בודקי תוכנה בישראל – כנסים, הסמכות ומפגשים מקצועיים' },
  { key: 'audience', q: 'מי הקהל שלך?', hint: 'אפשר לבחור כמה.', type: 'chips', multi: true, custom: true, required: true,
    options: ['הורים', 'ילדים ובני נוער', 'אנשי מקצוע', 'עסקים', 'סטודנטים', 'גיל שלישי', 'קהל רחב'] },
  { key: 'tone', q: 'איך המותג מדבר?', type: 'chips', required: true, custom: true,
    options: [
      { v: 'מקצועי', sub: 'ענייני, אמין' }, { v: 'חברי', sub: 'חם וקליל' }, { v: 'רשמי', sub: 'מכובד ומדויק' },
      { v: 'הומוריסטי', sub: 'שנון ומשעשע' }, { v: 'חגיגי', sub: 'אנרגטי ומלהיב' },
    ] },
  { key: 'colors', q: 'צבעי המותג', hint: 'חילצנו אותם מהלוגו – אפשר לשנות.', type: 'colors' },
  { key: 'style', q: 'איזה סגנון עיצוב מתאים לך?', type: 'chips', required: true, custom: true,
    options: [
      { v: 'מינימליסטי', sub: 'הרבה אוויר, טיפוגרפיה נקייה' }, { v: 'צבעוני ותוסס', sub: 'צבעים חזקים, אנרגיה' },
      { v: 'יוקרתי', sub: 'כהה, זהב, אלגנטי' }, { v: 'ילדותי ושמח', sub: 'איורים, צורות עגולות' },
      { v: 'טכנולוגי', sub: 'גרדיאנטים, קווים, מודרני' }, { v: 'צילומי', sub: 'תמונה אמיתית ברקע' },
    ] },
  { key: 'contact', q: 'פרטי קשר שיופיעו בפוסטים', hint: 'לא חובה. טלפון, אתר או כתובת.', type: 'text', placeholder: 'itcb.org.il | 050-0000000' },
  { key: 'bannedWords', q: 'יש מילים או נושאים שאסור להשתמש בהם?', hint: 'לא חובה.', type: 'text', placeholder: 'למשל: "הכי זול", השוואה למתחרים' },
];

const BRIEF_STEPS = [
  { key: 'goal', q: 'מה מטרת הפוסט?', type: 'chips', required: true, custom: true,
    options: [
      { v: 'מבצע', sub: 'הנחה או הטבה' }, { v: 'אירוע', sub: 'כנס, מפגש, סדנה' }, { v: 'השקה', sub: 'מוצר או שירות חדש' },
      { v: 'טיפ מקצועי', sub: 'ערך לקהל' }, { v: 'גיוס', sub: 'נרשמים, חברים, עובדים' }, { v: 'חג או ברכה', sub: 'פוסט עונתי' },
      { v: 'היכרות עם העסק', sub: 'מי אנחנו ומה אנחנו עושים' }, { v: 'עדכון או חדשה', sub: 'הודעה, אתר חדש, שינוי' },
    ] },
  { key: 'description', q: 'ספר בקצרה על מה הפוסט', hint: 'כתוב כמו שהיית מסביר לחבר. ה-AI ידאג לניסוח.', type: 'textarea', required: true, placeholder: 'למשל: מבצע חנוכה על קורס ISTQB – 20% הנחה לנרשמים עד סוף החודש' },
  { key: 'facts', q: 'יש פרטים קבועים שחייבים להופיע?', hint: 'הם יופיעו בדיוק כפי שכתבת. השאר ריק אם לא רלוונטי.', type: 'facts' },
  { key: 'attachments', q: 'רוצה להוסיף תמונות לעיצוב?', type: 'files',
    hint: 'לא חובה. תמונת מוצר, צילום של הצוות או המקום – או פוסטר שאהבת כהשראה לסגנון. עד 3 תמונות.' },
  { key: 'cta', q: 'מה הקורא צריך לעשות?', hint: 'בחר את מה שמתאים לעסק, או כתוב משלך.', type: 'chips', required: true, custom: true,
    options: ['לקבוע פגישת ייעוץ', 'להשאיר פרטים', 'להתקשר', 'להיכנס לאתר', 'להירשם', 'להגיע', 'לשלוח הודעה', 'לשתף'] },
  { key: 'headline', q: 'איזו כותרת תופיע על הפוסטר?', hint: 'השאר ריק וה-AI יציע כותרת.', type: 'text', placeholder: 'למשל: חנוכה של הסמכות' },
  { key: 'networks', q: 'לאילו רשתות?', hint: 'רשתות שלא חוברו יקבלו טקסט מוכן להעתקה.', type: 'networks', required: true },
  { key: 'when', q: 'מתי לפרסם?', type: 'chips', required: true,
    options: [{ v: 'מיד אחרי האישור', sub: 'מהסטודיו' }, { v: 'רק להכין', sub: 'אפרסם בעצמי' }, { v: 'תזמון', sub: 'בקרוב' }] },
];

const NETWORKS = {
  facebook: { label: 'עמוד פייסבוק', auto: true },
  instagram: { label: 'אינסטגרם', auto: true },
  telegram: { label: 'טלגרם', auto: true },
  linkedin: { label: 'לינקדאין', auto: false },
  groups: { label: 'קבוצות (פייסבוק / וואטסאפ)', auto: false },
};

// ---------- wizard engine ----------
function renderWizard({ steps, data, title, onFinish, storeKey }) {
  let i = data.__step || 0;
  const save = () => storeKey && store.set(storeKey, { ...data, __step: i });

  const draw = async () => {
    const s = steps[i];
    const pct = Math.round((i / steps.length) * 100);
    $app.innerHTML = `
      <section class="wizard">
        <div class="progress"><span style="width:${pct}%"></span></div>
        <div class="card">
          <div class="step-count">${esc(title)} · שאלה ${i + 1} מתוך ${steps.length}</div>
          <div class="question" id="q">${esc(s.q)}</div>
          ${s.hint ? `<p class="hint">${esc(s.hint)}</p>` : ''}
          <div id="input" aria-labelledby="q"></div>
          <div class="wizard-nav">
            <button class="btn btn-ghost" id="back" ${i === 0 ? 'disabled' : ''}>→ הקודם</button>
            <div class="row">
              ${!s.required ? '<button class="btn" id="skip">דלג</button>' : ''}
              <button class="btn btn-primary" id="next">${i === steps.length - 1 ? 'סיום' : 'הבא ←'}</button>
            </div>
          </div>
        </div>
      </section>`;
    await renderInput(s, data, document.getElementById('input'));
    const first = $app.querySelector('#input input, #input textarea');
    if (first && first.type !== 'file' && first.type !== 'color') first.focus();

    const go = (dir) => {
      if (dir > 0 && s.required && isEmpty(data[s.key])) return toast('זו שאלת חובה 🙂', true);
      i += dir;
      if (i >= steps.length) { delete data.__step; storeKey && store.set(storeKey, null); return onFinish(data); }
      save(); draw();
    };
    document.getElementById('next').onclick = () => go(1);
    document.getElementById('back').onclick = () => go(-1);
    const skip = document.getElementById('skip');
    if (skip) skip.onclick = () => go(1);
    $app.querySelector('#input input[type=text]')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(1); });
  };
  draw();
}

const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => !x));

async function renderInput(s, data, el) {
  const val = data[s.key];
  switch (s.type) {
    case 'text':
      el.innerHTML = `<input type="text" value="${esc(val)}" placeholder="${esc(s.placeholder || '')}">`;
      el.querySelector('input').oninput = (e) => (data[s.key] = e.target.value.trim());
      break;
    case 'textarea':
      el.innerHTML = `<textarea placeholder="${esc(s.placeholder || '')}">${esc(val)}</textarea>`;
      el.querySelector('textarea').oninput = (e) => (data[s.key] = e.target.value.trim());
      break;
    case 'logo': {
      el.innerHTML = `
        <label class="dropzone">
          ${val ? `<img src="${val}" alt="הלוגו שהועלה">` : '<b>לחץ לבחירת קובץ</b>'}
          <span class="muted small">${val ? 'לחץ להחלפה' : 'PNG, JPG או SVG'}</span>
          <input type="file" accept="image/*" hidden>
        </label>`;
      el.querySelector('input').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          data.logo = await fileToDataUrl(f);
          const cols = await extractColors(data.logo);
          // Always replace the palette for the new logo; pad with neutral defaults when the logo has few colours.
          data.colors = [...cols, '#1d1b26', '#f4f1ea', '#ffd166'].filter((c, n, a) => a.indexOf(c) === n).slice(0, 3);
          renderInput(s, data, el);
        } catch (err) { toast(err.message, true); }
      };
      break;
    }
    case 'chips': {
      const opts = s.options.map((o) => (typeof o === 'string' ? { v: o } : o));
      const selected = new Set(Array.isArray(val) ? val : val ? [val] : []);
      const customVals = [...selected].filter((v) => !opts.some((o) => o.v === v));
      el.innerHTML = `
        <div class="chips">${opts.map((o) => `
          <button type="button" class="chip ${o.sub ? 'big' : ''}" aria-pressed="${selected.has(o.v)}" data-v="${esc(o.v)}">
            ${esc(o.v)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}
          </button>`).join('')}</div>
        ${s.custom ? `<div class="custom-chip"><input type="text" placeholder="אחר – כתוב כאן" value="${esc(customVals.join(', '))}"></div>` : ''}`;
      const sync = () => {
        const picked = [...el.querySelectorAll('.chip[aria-pressed=true]')].map((b) => b.dataset.v);
        const custom = el.querySelector('.custom-chip input')?.value.split(',').map((x) => x.trim()).filter(Boolean) || [];
        data[s.key] = s.multi ? [...picked, ...custom] : (custom[0] || picked[0] || '');
      };
      el.querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
        if (!s.multi) {
          el.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', 'false'));
          const ci = el.querySelector('.custom-chip input'); if (ci) ci.value = '';
        }
        b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
        sync();
      }));
      el.querySelector('.custom-chip input')?.addEventListener('input', (e) => {
        if (!s.multi && e.target.value) el.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', 'false'));
        sync();
      });
      break;
    }
    case 'colors': {
      const cols = (val && val.length ? val : ['#5b3df5', '#1d1b26', '#ffd166']).slice(0, 3);
      while (cols.length < 3) cols.push('#ffffff');
      data[s.key] = cols;
      el.innerHTML = `<div class="swatches">${cols.map((c, n) => `
        <label class="swatch"><input type="color" value="${esc(c)}" data-n="${n}">${['ראשי', 'משני', 'הדגשה'][n]}</label>`).join('')}</div>`;
      el.querySelectorAll('input').forEach((inp) => (inp.oninput = (e) => { data[s.key][+e.target.dataset.n] = e.target.value; }));
      break;
    }
    case 'facts': {
      const f = (data[s.key] = val || {});
      const fields = [['date', 'תאריך', 'date'], ['time', 'שעה', 'time'], ['price', 'מחיר', 'text'], ['discount', 'הנחה', 'text'], ['location', 'מיקום', 'text']];
      el.innerHTML = `<div class="fields">${fields.map(([k, l, t]) => `
        <label class="field"><span>${l}</span><input type="${t}" data-k="${k}" value="${esc(f[k])}"></label>`).join('')}</div>`;
      el.querySelectorAll('input').forEach((inp) => (inp.oninput = (e) => { f[e.target.dataset.k] = e.target.value.trim(); }));
      break;
    }
    case 'files': {
      const files = (data[s.key] = Array.isArray(val) ? val : []);
      el.innerHTML = `
        <div class="attach-list">${files.map((f, n) => `
          <div class="attach">
            <img src="${f.data}" alt="תמונה מצורפת ${n + 1}">
            <div class="attach-fields">
              <select data-role="${n}" aria-label="תפקיד התמונה">
                <option value="include" ${f.role !== 'style' ? 'selected' : ''}>לשלב בפוסטר</option>
                <option value="style" ${f.role === 'style' ? 'selected' : ''}>השראה לסגנון בלבד</option>
              </select>
              <input type="text" data-note="${n}" value="${esc(f.note)}" placeholder="הערה (לא חובה), למשל: צילום של הצוות">
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-remove="${n}" aria-label="הסר תמונה">✕</button>
          </div>`).join('')}</div>
        ${files.length < 3 ? `<label class="dropzone small-drop"><b>+ הוספת תמונה</b><span class="muted small">JPG או PNG</span><input type="file" accept="image/*" multiple hidden></label>` : ''}`;
      el.querySelector('input[type=file]')?.addEventListener('change', async (e) => {
        for (const f of [...e.target.files].slice(0, 3 - files.length)) {
          try { files.push({ data: await fileToDataUrl(f, 1024, 'image/jpeg'), role: 'include', note: '' }); }
          catch (err) { toast(err.message, true); }
        }
        renderInput(s, data, el);
      });
      el.querySelectorAll('[data-role]').forEach((x) => (x.onchange = () => { files[+x.dataset.role].role = x.value; }));
      el.querySelectorAll('[data-note]').forEach((x) => (x.oninput = () => { files[+x.dataset.note].note = x.value.trim(); }));
      el.querySelectorAll('[data-remove]').forEach((x) => (x.onclick = () => { files.splice(+x.dataset.remove, 1); renderInput(s, data, el); }));
      break;
    }
    case 'networks': {
      const h = await health();
      const selected = new Set(val || ['facebook', 'instagram', 'telegram', 'groups']);
      data[s.key] = [...selected];
      el.innerHTML = `<div class="net-list">${Object.entries(NETWORKS).map(([k, n]) => {
        const connected = n.auto && h.networks?.[k];
        return `<label class="net"><input type="checkbox" value="${k}" ${selected.has(k) ? 'checked' : ''}>
          <span>${n.label}</span>
          <span class="status ${connected ? 'ok' : 'warn'}">${connected ? 'מחובר ✓' : n.auto ? 'לא מחובר – העתקה ידנית' : 'העתקה ידנית'}</span></label>`;
      }).join('')}</div>`;
      el.querySelectorAll('input').forEach((c) => (c.onchange = () => {
        data[s.key] = [...el.querySelectorAll('input:checked')].map((x) => x.value);
      }));
      break;
    }
  }
}

// ---------- views ----------
function viewHome() {
  const brand = brands.active();
  if (!brand) {
    $app.innerHTML = `
      <section class="hero">
        <h1>פוסט שיווקי מעוצב, בכל הרשתות, תוך 2 דקות</h1>
        <p class="muted">עונים על כמה שאלות, מעלים לוגו – ו-PostPilot כותב את הטקסט, מעצב פוסטר עם Nano Banana ומפרסם.</p>
        <div><a href="#/brand/new" class="btn btn-primary">בואו נתחיל ←</a></div>
        <div class="steps3">
          <div class="card"><b>1. ערכת מותג</b><span class="muted">9 שאלות קצרות, פעם אחת בלבד.</span></div>
          <div class="card"><b>2. בריף לפוסט</b><span class="muted">7 שאלות מנחות לכל פוסט חדש.</span></div>
          <div class="card"><b>3. סטודיו ופרסום</b><span class="muted">מתקנים בשיחה, מאשרים ומפרסמים.</span></div>
        </div>
      </section>`;
    return;
  }
  const all = brands.all();
  const posts = store.get('posts', []).filter((p) => !p.brandId || p.brandId === brand.id);
  $app.innerHTML = `
    <div class="stack">
      <div class="card brand-card">
        <img src="${brand.logo}" alt="לוגו ${esc(brand.name)}">
        <div style="flex:1">
          ${all.length > 1 ? `
          <label class="sr-only" for="switch">מותג פעיל</label>
          <select id="switch" class="brand-switch">${all.map((b) => `<option value="${b.id}" ${b.id === brand.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`
          : `<h2>${esc(brand.name)}</h2>`}
          <div class="muted small">${esc(brand.tone)} · ${esc(brand.style)} · ${(brand.colors || []).map((c) => `<span class="dot" style="background:${esc(c)}"></span>`).join(' ')}</div>
          <div class="row small" style="margin-top:.35rem"><a href="#/brands">ניהול מותגים</a><a href="#/brand/new">+ הוספת מותג</a></div>
        </div>
        <a class="btn btn-primary" href="#/new">+ פוסט חדש</a>
      </div>
      <h2>פוסטים אחרונים</h2>
      ${posts.length ? `<div class="posts">${posts.map((p) => `
        <a class="post-tile" href="#/post/${p.id}">
          ${p.thumb ? `<img src="${p.thumb}" alt="">` : '<img alt="">'}
          <div><b>${esc(p.compose?.headline || p.brief?.goal)}</b><br><span class="muted small">${new Date(p.createdAt).toLocaleDateString('he-IL')} · ${Object.keys(p.published || {}).length ? 'פורסם' : 'טיוטה'}</span></div>
        </a>`).join('')}</div>` : '<p class="muted">עוד אין פוסטים למותג הזה. לחץ על "פוסט חדש" כדי להתחיל.</p>'}
    </div>`;
  document.getElementById('switch')?.addEventListener('change', (e) => { brands.setActive(e.target.value); viewHome(); });
}

function viewBrands() {
  const all = brands.all();
  const active = brands.active();
  if (!all.length) { location.hash = '#/brand/new'; return; }
  $app.innerHTML = `
    <div class="row spread" style="margin-bottom:1rem">
      <h1>המותגים שלי</h1>
      <a class="btn btn-primary" href="#/brand/new">+ הוספת מותג</a>
    </div>
    <div class="brand-list">${all.map((b) => `
      <div class="card brand-card">
        <img src="${b.logo}" alt="לוגו ${esc(b.name)}">
        <div style="flex:1">
          <h2>${esc(b.name)} ${b.id === active?.id ? '<span class="badge">פעיל</span>' : ''}</h2>
          <div class="muted small">${esc(b.description)}</div>
          <div class="small" style="margin-top:.25rem">${(b.colors || []).map((c) => `<span class="dot" style="background:${esc(c)}"></span>`).join(' ')}</div>
        </div>
        <div class="row">
          ${b.id !== active?.id ? `<button class="btn btn-sm" data-use="${b.id}">הפוך לפעיל</button>` : ''}
          <a class="btn btn-sm" href="#/brand/edit/${b.id}">עריכה</a>
          <button class="btn btn-sm btn-danger" data-del="${b.id}">מחיקה</button>
        </div>
      </div>`).join('')}</div>`;
  $app.querySelectorAll('[data-use]').forEach((x) => (x.onclick = () => { brands.setActive(x.dataset.use); toast('המותג הפעיל הוחלף'); viewBrands(); }));
  $app.querySelectorAll('[data-del]').forEach((x) => (x.onclick = () => {
    const b = brands.get(x.dataset.del);
    const n = store.get('posts', []).filter((p) => p.brandId === b.id).length;
    if (!confirm(`למחוק את המותג "${b.name}"${n ? ` ואת ${n} הפוסטים שלו` : ''}? אי אפשר לבטל את זה.`)) return;
    brands.remove(b.id);
    toast('המותג נמחק');
    viewBrands();
  }));
}

function viewBrand(mode, id) {
  if (mode !== 'new' && mode !== 'edit') { location.hash = brands.all().length ? '#/brands' : '#/brand/new'; return; }
  const existing = mode === 'edit' ? brands.get(id) : null;
  if (mode === 'edit' && !existing) { location.hash = '#/brands'; return; }
  const key = 'brandDraft:' + (existing ? existing.id : 'new');
  const draft = store.get(key) || (existing ? { ...existing } : { id: uid() });
  renderWizard({
    steps: BRAND_STEPS, data: draft, storeKey: key,
    title: existing ? `עריכת מותג · ${existing.name}` : 'מותג חדש',
    onFinish: (d) => {
      brands.save(d);
      brands.setActive(d.id);
      toast(existing ? 'המותג עודכן ✓' : 'המותג נוסף ✓');
      location.hash = existing ? '#/brands' : '#/new';
    },
  });
}

function viewNew() {
  const active = brands.active();
  if (!active) { location.hash = '#/brand/new'; return; }
  const draft = store.get('briefDraft') || {};
  renderWizard({
    steps: BRIEF_STEPS, data: draft, title: `פוסט חדש · ${active.name}`, storeKey: 'briefDraft',
    onFinish: (d) => { store.set('brief', d); location.hash = '#/review'; },
  });
}

function viewReview() {
  const brief = store.get('brief');
  if (!brief) { location.hash = '#/new'; return; }
  const facts = Object.entries(brief.facts || {}).filter(([, v]) => v).map(([, v]) => v).join(' · ');
  $app.innerHTML = `
    <section class="wizard">
      <div class="card summary stack">
        <h2>סיכום הבריף</h2>
        <dl>
          <dt>מטרה</dt><dd>${esc(brief.goal)}</dd>
          <dt>תיאור</dt><dd>${esc(brief.description)}</dd>
          ${facts ? `<dt>פרטים</dt><dd>${esc(facts)}</dd>` : ''}
          <dt>קריאה לפעולה</dt><dd>${esc(brief.cta)}</dd>
          <dt>כותרת</dt><dd>${esc(brief.headline || 'ה-AI יציע')}</dd>
          ${brief.attachments?.length ? `<dt>תמונות</dt><dd>${brief.attachments.map((a) => `<img src="${a.data}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:6px;margin-inline-end:4px">`).join('')}</dd>` : ''}
          <dt>רשתות</dt><dd>${(brief.networks || []).map((n) => NETWORKS[n]?.label).join(', ')}</dd>
        </dl>
        <div class="row spread">
          <a class="btn" href="#/new" id="edit">→ חזרה לעריכה</a>
          <button class="btn btn-primary" id="go">✨ צור את הפוסט</button>
        </div>
      </div>
    </section>`;
  document.getElementById('edit').onclick = () => store.set('briefDraft', { ...brief, __step: 0 });
  document.getElementById('go').onclick = () => {
    session.compose = null; session.images = {}; session.raw = {}; session.results = {}; session.format = '1:1'; session.thumb = ''; session.texts = null;
    location.hash = '#/studio';
  };
}

async function viewStudio() {
  const brand = brands.active();
  const brief = store.get('brief');
  if (!brand || !brief) { location.hash = '#/'; return; }
  await health(); // engine choice depends on what the server has configured

  if (!session.compose) {
    $app.innerHTML = `<div class="card loading"><div class="spinner"></div><b>כותב את הטקסטים ובונה פרומפט עיצובי…</b><span class="small">Gemini עובד על זה</span></div>`;
    try {
      const attachments = (brief.attachments || []).map(({ role, note }) => ({ role, note })); // text model gets roles only
      session.compose = await api('/api/compose', { brand, brief: { ...brief, ...(brief.facts || {}), attachments } });
      session.postId = uid();
      session.brandId = brand.id;
      savePost();
    } catch (e) {
      $app.innerHTML = `<div class="card stack"><h2 class="bad">לא הצלחתי ליצור את הפוסט</h2><p>${esc(e.message)}</p>
        <div class="row"><button class="btn btn-primary" onclick="location.reload()">נסה שוב</button><a class="btn" href="#/review">חזרה</a></div></div>`;
      return;
    }
  }
  drawStudio();
  if (!session.images[session.format]) generateImage(session.format);
}

function drawStudio() {
  const c = session.compose;
  const brief = store.get('brief');
  const h = session.health || { networks: {} };
  const formats = [['1:1', 'ריבוע · פיד'], ['4:5', 'אינסטגרם'], ['9:16', 'סטורי']];
  const nets = brief.networks || [];
  const capNet = session.capNet && nets.includes(session.capNet) ? session.capNet : nets[0] || 'facebook';
  session.capNet = capNet;
  const img = session.images[session.format];
  const ls = logoSettings();
  const eng = engine();
  const free = eng === 'cloudflare';
  if (free) ls.mode = 'overlay'; // FLUX can't draw the logo, so it is always stamped
  const t = session.texts || (session.texts = { headline: c.headline, sub: c.subheadline });

  $app.innerHTML = `
    <div class="row spread" style="margin-bottom:1rem">
      <h1>${esc(c.headline)}</h1>
      <div class="row"><a class="btn btn-sm btn-primary" href="#/video">🎬 הפוך לסרטון</a><a class="btn btn-sm" href="#/review">→ חזרה לבריף</a></div>
    </div>
    <div class="studio">
      <div class="card stack">
        <div class="logo-controls">
          <span>מנוע עיצוב:</span>
          <select id="engine" aria-label="מנוע עיצוב">
            <option value="nano" ${!free ? 'selected' : ''} ${h.gemini === false ? 'disabled' : ''}>Nano Banana · בתשלום, עברית בתוך העיצוב</option>
            <option value="cloudflare" ${free ? 'selected' : ''} ${!h.cloudflare ? 'disabled' : ''}>Cloudflare FLUX · חינם${h.cloudflare ? '' : ' (לא מוגדר)'}</option>
          </select>
        </div>
        <div class="tabs" role="tablist">${formats.map(([f, l]) => `
          <button class="tab" role="tab" aria-selected="${session.format === f}" data-f="${f}">${f} <span class="small">${l}</span></button>`).join('')}</div>
        <div class="poster-frame" id="poster">
          ${img === 'loading' ? `<div class="loading"><div class="spinner"></div><b>${free ? 'Cloudflare FLUX יוצר רקע…' : 'Nano Banana מעצב את הפוסטר…'}</b><span class="small">${free ? 'בדרך כלל כמה שניות' : 'זה לוקח בדרך כלל 10–30 שניות'}</span></div>`
            : img ? `<img src="${img}" alt="הפוסטר שנוצר">`
            : '<div class="loading"><button class="btn btn-primary" id="gen">צור פוסטר בפורמט הזה</button></div>'}
        </div>
        ${free ? `
        <div class="fields">
          <label class="field"><span>כותרת על הפוסטר</span><input type="text" id="tHead" value="${esc(t.headline)}"></label>
          <label class="field"><span>שורת משנה</span><input type="text" id="tSub" value="${esc(t.sub)}"></label>
        </div>` : `
        <div class="row">
          <input type="text" id="refine" placeholder='תיקון בשיחה, למשל: "הלוגו גדול מדי, רקע בהיר יותר"' style="flex:1" ${!img || img === 'loading' ? 'disabled' : ''}>
          <button class="btn" id="refineBtn" ${!img || img === 'loading' ? 'disabled' : ''}>תקן</button>
        </div>`}
        <div class="logo-controls">
          <span>לוגו:</span>
          ${free ? '' : `<select id="logoMode" aria-label="אופן שילוב הלוגו">
            <option value="overlay" ${ls.mode === 'overlay' ? 'selected' : ''}>קובץ מקורי (מדויק)</option>
            <option value="ai" ${ls.mode === 'ai' ? 'selected' : ''}>משולב בעיצוב (AI)</option>
          </select>`}
          ${ls.mode === 'overlay' ? `
          <select id="logoPos" aria-label="מיקום הלוגו">
            ${[['top-center', 'למעלה במרכז'], ['top-right', 'למעלה מימין'], ['top-left', 'למעלה משמאל'], ['bottom-center', 'למטה במרכז']]
              .map(([v, l]) => `<option value="${v}" ${ls.pos === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <select id="logoSize" aria-label="גודל הלוגו">
            ${[['small', 'קטן'], ['medium', 'בינוני'], ['large', 'גדול']]
              .map(([v, l]) => `<option value="${v}" ${ls.size === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>` : ''}
        </div>
        <p class="muted small" style="margin:0">${free
          ? 'במנוע החינמי הרקע נוצר בלי טקסט, והכותרת והלוגו מתווספים כאן – כך שהעברית תמיד מדויקת. אפשר לערוך את הכותרת ולראות את השינוי מיד.'
          : ls.mode === 'overlay'
          ? 'הלוגו המקורי מודבק על הפוסטר, זהה בכל פוסט. שינוי מיקום קבוע עובד הכי טוב עם "גרסה חדשה".'
          : 'Nano Banana משלב את הלוגו בעיצוב – יפה יותר, אבל הלוגו עלול להשתנות מעט. לחץ "גרסה חדשה" כדי להחיל.'}</p>
        <div class="row">
          <button class="btn btn-sm" id="regen" ${img === 'loading' ? 'disabled' : ''}>🔄 גרסה חדשה</button>
          ${img && img !== 'loading' ? `<a class="btn btn-sm" download="postpilot-${session.format.replace(':', 'x')}.png" href="${img}">⬇ הורדה</a>` : ''}
        </div>
        <details class="prompt"><summary>הפרומפט שנשלח ל-Nano Banana</summary><pre>${esc(c.imagePrompt)}</pre></details>
      </div>

      <div class="card stack">
        <h2>טקסטים לפי רשת</h2>
        <div class="tabs" role="tablist">${nets.map((n) => `
          <button class="tab" role="tab" aria-selected="${n === capNet}" data-n="${n}">${NETWORKS[n]?.label || n}</button>`).join('')}</div>
        <textarea id="caption" style="min-height:220px">${esc(c.captions[capNet === 'groups' ? 'groups' : capNet] || '')}</textarea>
        <div class="hashtags">${c.hashtags.map((t) => `<span>#${esc(t)}</span>`).join('')}</div>

        <h2 style="margin-top:1.5rem">פרסום</h2>
        <div class="net-list">${nets.map((n) => {
          const auto = NETWORKS[n]?.auto && h.networks?.[n];
          const r = session.results[n];
          return `<label class="net">
            ${auto ? `<input type="checkbox" data-pub="${n}" ${r?.ok ? 'disabled' : 'checked'}>` : '<span class="badge">ידני</span>'}
            <span>${NETWORKS[n]?.label || n}</span>
            <span class="status ${r ? (r.ok ? 'ok' : 'bad') : ''}">${r ? esc(r.msg) : ''}</span>
            ${!auto ? `<button class="btn btn-sm" type="button" data-copy="${n}">העתק טקסט</button>` : ''}
          </label>`;
        }).join('')}</div>
        <button class="btn btn-primary" id="publish" ${!session.images['1:1'] || session.images['1:1'] === 'loading' ? 'disabled' : ''}>🚀 פרסם לרשתות המסומנות</button>
        <p class="muted small">פייסבוק וטלגרם מקבלים את הפוסטר בריבוע; אינסטגרם מקבל 4:5 אם יצרת אותו, אחרת ריבוע.</p>
      </div>
    </div>`;

  $app.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => {
    session.format = b.dataset.f; drawStudio();
    if (!session.images[session.format]) generateImage(session.format);
  }));
  $app.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { session.capNet = b.dataset.n; drawStudio(); }));
  document.getElementById('caption').oninput = (e) => { c.captions[capNet] = e.target.value; savePost(); };
  document.getElementById('gen')?.addEventListener('click', () => generateImage(session.format));
  document.getElementById('regen').onclick = () => { if (free) session.wantNewBg = true; generateImage(session.format); };
  document.getElementById('engine').onchange = (e) => {
    store.set('settings', { ...store.get('settings', {}), engine: e.target.value });
    session.images = {}; session.raw = {};
    drawStudio();
    generateImage(session.format);
  };
  let typing;
  const retext = () => {
    session.texts = { headline: document.getElementById('tHead').value, sub: document.getElementById('tSub').value };
    clearTimeout(typing);
    typing = setTimeout(async () => {
      await finishAll();
      const el = document.querySelector('#poster img');
      if (el) el.src = session.images[session.format];
    }, 250);
  };
  document.getElementById('tHead')?.addEventListener('input', retext);
  document.getElementById('tSub')?.addEventListener('input', retext);
  document.getElementById('logoMode')?.addEventListener('change', (e) => updateLogoSettings({ logoMode: e.target.value }));

  document.getElementById('logoPos')?.addEventListener('change', (e) => updateLogoSettings({ logoPos: e.target.value }));
  document.getElementById('logoSize')?.addEventListener('change', (e) => updateLogoSettings({ logoSize: e.target.value }));
  const refine = () => {
    const v = document.getElementById('refine').value.trim();
    if (v) generateImage(session.format, v);
  };
  document.getElementById('refineBtn')?.addEventListener('click', refine);
  document.getElementById('refine')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') refine(); });
  $app.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async (e) => {
    e.preventDefault();
    const n = b.dataset.copy;
    await navigator.clipboard.writeText(captionFor(n));
    toast('הטקסט הועתק – הדבק אותו בקבוצה והעלה את התמונה שהורדת');
  }));
  document.getElementById('publish').onclick = publishAll;
}

const captionFor = (n) => {
  const c = session.compose;
  const tags = c.hashtags.map((t) => '#' + t.replace(/\s+/g, '_')).join(' ');
  const base = c.captions[n] || c.captions.facebook;
  return n === 'groups' ? base : `${base}\n\n${tags}`;
};

// ---------- logo stamping ----------
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const LOGO_SIZES = { small: 0.16, medium: 0.22, large: 0.3 };
const logoSettings = () => {
  const b = brands.active() || {};
  return { mode: b.logoMode || 'overlay', pos: b.logoPos || 'top-center', size: b.logoSize || 'medium' };
};

const avgLuma = (ctx, x, y, w, h, alphaOnly = false) => {
  const d = ctx.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { // sample every 4th pixel
    if (alphaOnly && d[i + 3] < 128) continue;
    sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++;
  }
  return n ? sum / n : 0.5;
};

/** Draws the original logo file onto the poster. Adds a soft badge when logo and background are too similar. */
async function stampLogo(posterUrl, logoUrl, { pos, size }) {
  const [poster, logo] = await Promise.all([loadImg(posterUrl), loadImg(logoUrl)]);
  const W = poster.width, H = poster.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.drawImage(poster, 0, 0);

  let lw = W * (LOGO_SIZES[size] || LOGO_SIZES.medium);
  let lh = lw * (logo.height / logo.width);
  if (lh > H * 0.2) { lh = H * 0.2; lw = lh * (logo.width / logo.height); }
  const m = W * 0.06;
  const x = pos === 'top-right' ? W - m - lw : pos === 'top-left' ? m : (W - lw) / 2;
  const y = pos === 'bottom-center' ? H - m - lh : m;

  // Contrast check: logo's own brightness vs. the area behind it.
  const lc = document.createElement('canvas'); lc.width = 64; lc.height = 64;
  const lctx = lc.getContext('2d'); lctx.drawImage(logo, 0, 0, 64, 64);
  const logoL = avgLuma(lctx, 0, 0, 64, 64, true);
  const bgL = avgLuma(ctx, Math.round(x), Math.round(y), Math.round(lw), Math.round(lh));
  if (Math.abs(logoL - bgL) < 0.35) {
    const p = lw * 0.12;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = logoL < 0.5 ? '#ffffff' : '#111111';
    ctx.beginPath();
    ctx.roundRect(x - p, y - p, lw + 2 * p, lh + 2 * p, p);
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(logo, x, y, lw, lh);
  return c.toDataURL('image/png');
}

// ---------- free engine: Hebrew text drawn in the browser ----------
const FORMAT_SIZE = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920] };
const engine = () => {
  const h = session.health || {};
  const chosen = store.get('settings', {}).engine;
  if (chosen === 'cloudflare' && h.cloudflare) return 'cloudflare';
  if (chosen === 'nano' && h.gemini !== false) return 'nano';
  return h.gemini === false && h.cloudflare ? 'cloudflare' : 'nano';
};

function wrapLines(ctx, text, maxW) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Square background → any format (blurred fill around it) + Hebrew headline, all on a canvas. */
async function renderTextPoster(bgUrl, format, { headline, sub, accent }) {
  const [W, H] = FORMAT_SIZE[format] || FORMAT_SIZE['1:1'];
  await Promise.all([document.fonts.load('800 80px Heebo'), document.fonts.load('500 40px Heebo')]).catch(() => {});
  const bg = await loadImg(bgUrl);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  // Blurred cover fill, then the square image fitted to the width.
  const cover = Math.max(W / bg.width, H / bg.height);
  ctx.filter = 'blur(40px) brightness(.8)';
  ctx.drawImage(bg, (W - bg.width * cover) / 2, (H - bg.height * cover) / 2, bg.width * cover, bg.height * cover);
  ctx.filter = 'none';
  const side = W;
  ctx.drawImage(bg, 0, (H - side) / 2, side, side);
  // Legibility gradient over the lower part.
  const g = ctx.createLinearGradient(0, H * 0.45, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.72)');
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.45, W, H * 0.55);
  // Text block, bottom-up.
  ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const maxW = W * 0.84;
  ctx.font = `800 ${Math.round(W * 0.085)}px Heebo`;
  const hLines = wrapLines(ctx, headline, maxW).slice(0, 3);
  ctx.font = `500 ${Math.round(W * 0.042)}px Heebo`;
  const sLines = wrapLines(ctx, sub, maxW).slice(0, 2);
  const hSize = W * 0.085, sSize = W * 0.042, gap = W * 0.03;
  let y = H - H * 0.08 - sLines.length * sSize * 1.3;
  const blockTop = y - hLines.length * hSize * 1.15 - (sLines.length ? gap : 0);
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(hSize)}px Heebo`;
  hLines.forEach((l, i) => ctx.fillText(l, W / 2, blockTop + (i + 1) * hSize * 1.15 - hSize * 0.15));
  if (sLines.length) {
    const barY = blockTop + hLines.length * hSize * 1.15 + gap / 2;
    ctx.shadowBlur = 0; ctx.fillStyle = accent || '#ffd166';
    ctx.fillRect(W / 2 - W * 0.06, barY - 3, W * 0.12, 6);
    ctx.shadowBlur = 8; ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.font = `500 ${Math.round(sSize)}px Heebo`;
    sLines.forEach((l, i) => ctx.fillText(l, W / 2, barY + gap / 2 + (i + 1) * sSize * 1.3 - sSize * 0.25));
  }
  return c.toDataURL('image/png');
}

async function finishImage(format) {
  const brand = brands.active();
  const ls = logoSettings();
  if (engine() === 'cloudflare') {
    if (!session.raw.bg) return;
    const t = session.texts || {};
    const base = await renderTextPoster(session.raw.bg, format, { headline: t.headline, sub: t.sub, accent: brand.colors?.[0] });
    session.images[format] = brand.logo ? await stampLogo(base, brand.logo, ls) : base;
    return;
  }
  const raw = session.raw[format];
  if (!raw) return;
  session.images[format] = ls.mode === 'overlay' && brand.logo ? await stampLogo(raw, brand.logo, ls) : raw;
}

const finishAll = async () => {
  for (const f of Object.keys(session.images)) if (session.images[f] && session.images[f] !== 'loading') await finishImage(f);
};

async function generateImage(format, instruction) {
  const brand = brands.active();
  const brief = store.get('brief', {});
  const ls = logoSettings();
  const prevShown = session.images[format];
  const prevRaw = session.raw[format];
  session.images[format] = 'loading';
  if (location.hash === '#/studio') drawStudio();
  try {
    if (engine() === 'cloudflare') {
      // One free background serves every format; "new version" asks for a new one.
      if (!session.raw.bg || session.wantNewBg) {
        const r = await api('/api/generate-background', { backgroundPrompt: session.compose.backgroundPrompt || session.compose.imagePrompt });
        session.raw.bg = r.image; session.wantNewBg = false;
        for (const f of Object.keys(session.images)) if (f !== format && session.images[f] !== 'loading') session.images[f] = null;
      }
      await finishImage(format);
      if (format === '1:1' || !session.thumb) { session.thumb = await thumbOf(session.images[format]); savePost(); }
      if (location.hash === '#/studio') drawStudio();
      return;
    }
    const body = instruction
      ? { aspectRatio: format, baseImage: prevRaw, instruction, logoMode: ls.mode }
      : {
          aspectRatio: format, imagePrompt: session.compose.imagePrompt,
          logo: brand.logo, logoMode: ls.mode, logoPos: ls.pos,
          attachments: (brief.attachments || []).map(({ data, role, note }) => ({ data, role, note })),
        };
    const r = await api('/api/generate-image', body);
    session.raw[format] = r.image;
    await finishImage(format);
    if (format === '1:1' || !session.thumb) { session.thumb = await thumbOf(session.images[format]); savePost(); }
  } catch (e) {
    session.images[format] = prevShown && prevShown !== 'loading' ? prevShown : null;
    toast(e.message, true);
  }
  if (location.hash === '#/studio') drawStudio();
}

async function updateLogoSettings(patch) {
  const brand = brands.active();
  brands.save({ ...brand, ...patch });
  // Position/size re-stamp instantly; a mode change applies on the next generation.
  if (!('logoMode' in patch)) await finishAll();
  drawStudio();
}

async function publishAll() {
  const settings = store.get('settings', {});
  const picked = [...$app.querySelectorAll('[data-pub]:checked')].map((x) => x.dataset.pub);
  if (!picked.length) return toast('לא סומנו רשתות לפרסום אוטומטי', true);
  const btn = document.getElementById('publish');
  btn.disabled = true; btn.textContent = 'מפרסם…';

  for (const n of picked) {
    const image = n === 'instagram' && session.images['4:5'] && session.images['4:5'] !== 'loading' ? session.images['4:5'] : session.images['1:1'];
    const targets = n === 'telegram'
      ? (settings.telegramTargets || '').split(',').map((t) => t.trim()).filter(Boolean)
      : [''];
    if (n === 'telegram' && !targets.length) { session.results[n] = { ok: false, msg: 'הגדר ערוץ בהגדרות' }; continue; }
    try {
      for (const target of targets) await api('/api/publish', { network: n, caption: captionFor(n), image, target });
      session.results[n] = { ok: true, msg: 'פורסם ✓' };
    } catch (e) {
      session.results[n] = { ok: false, msg: e.message };
    }
  }
  savePost();
  drawStudio();
  const okCount = Object.values(session.results).filter((r) => r.ok).length;
  toast(`פורסם ב-${okCount} רשתות`);
}

function savePost() {
  if (!session.postId) return;
  const posts = store.get('posts', []).filter((p) => p.id !== session.postId);
  const published = Object.fromEntries(Object.entries(session.results).filter(([, r]) => r.ok).map(([k]) => [k, new Date().toISOString()]));
  posts.unshift({
    id: session.postId, brandId: session.brandId || brands.active()?.id, createdAt: Date.now(), brief: store.get('brief'),
    compose: session.compose, thumb: session.thumb || '', published,
  });
  store.set('posts', posts.slice(0, 30));
}

function viewPost(id) {
  const p = store.get('posts', []).find((x) => x.id === id);
  if (!p) { location.hash = '#/'; return; }
  $app.innerHTML = `
    <div class="grid-2">
      <div class="card stack">
        ${p.thumb ? `<img src="${p.thumb}" alt="" style="width:100%;border-radius:10px">` : ''}
        <p class="muted small">התמונה המלאה לא נשמרת בדפדפן – הורד אותה בסטודיו בזמן היצירה.</p>
        <button class="btn" id="reuse">השתמש שוב בבריף</button>
      </div>
      <div class="card stack">
        <h2>${esc(p.compose?.headline)}</h2>
        ${Object.entries(p.compose?.captions || {}).map(([n, t]) => `<div><b>${NETWORKS[n]?.label || n}</b><p style="white-space:pre-wrap">${esc(t)}</p></div>`).join('')}
        <button class="btn" id="del">מחק פוסט</button>
      </div>
    </div>`;
  document.getElementById('reuse').onclick = () => { store.set('brief', p.brief); location.hash = '#/review'; };
  document.getElementById('del').onclick = () => {
    store.set('posts', store.get('posts', []).filter((x) => x.id !== id));
    location.hash = '#/';
  };
}

async function viewSettings() {
  const s = store.get('settings', {});
  session.health = null;
  const h = await health();
  const row = (ok, label, help) => `<div class="net"><span>${label}</span><span class="status ${ok ? 'ok' : 'warn'}">${ok ? 'מוגדר ✓' : esc(help)}</span></div>`;
  $app.innerHTML = `
    <div class="grid-2">
      <div class="card stack">
        <h2>הגדרות</h2>
        <label class="field"><span>קוד גישה (אם הוגדר APP_PASSCODE בשרת)</span><input type="password" id="pass" value="${esc(s.passcode)}"></label>
        <label class="field"><span>ערוצים / קבוצות בטלגרם (מופרדים בפסיק)</span><input type="text" id="tg" value="${esc(s.telegramTargets)}" placeholder="@mychannel, -1001234567890"></label>
        <p class="muted small">הוסף את הבוט כמנהל בערוץ או בקבוצה לפני הפרסום.</p>
        <div class="row"><button class="btn btn-primary" id="save">שמירה</button><a class="btn" href="#/brands">ניהול מותגים</a></div>
      </div>
      <div class="card stack">
        <h2>מצב חיבורים בשרת</h2>
        ${row(h.gemini, 'Gemini / Nano Banana', 'חסר GEMINI_API_KEY')}
        ${row(h.cloudflare, 'Cloudflare FLUX (מנוע חינמי)', 'חסר CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN')}
        ${row(h.networks?.telegram, 'טלגרם', 'חסר TELEGRAM_BOT_TOKEN')}
        ${row(h.networks?.facebook, 'עמוד פייסבוק', 'חסר FB_PAGE_ID / FB_PAGE_TOKEN')}
        ${row(h.networks?.instagram, 'אינסטגרם', 'חסר IG_USER_ID')}
        ${row(false, 'לינקדאין', 'שלב 2')}
        <p class="muted small">מודל טקסט: ${esc(h.textModel || '-')} · מודל תמונה: ${esc(h.imageModel || '-')}</p>
        <p class="muted small">קבוצות פייסבוק: Meta סגרה את ה-API ב-2024, לכן הפרסום בהן ידני (כפתור העתקה בסטודיו).</p>
      </div>
    </div>`;
  document.getElementById('save').onclick = () => {
    store.set('settings', { ...s, passcode: document.getElementById('pass').value, telegramTargets: document.getElementById('tg').value });
    session.health = null;
    toast('נשמר ✓');
  };
}

// ---------- router ----------
function route() {
  const [, page, arg, extra] = (location.hash || '#/').split('/');
  window.scrollTo(0, 0);
  switch (page) {
    case 'brand': return viewBrand(arg, extra);
    case 'brands': return viewBrands();
    case 'video': return viewVideo();
    case 'new': return viewNew();
    case 'review': return viewReview();
    case 'studio': return viewStudio();
    case 'settings': return viewSettings();
    case 'post': return viewPost(arg);
    default: return viewHome();
  }
}
window.addEventListener('hashchange', route);
health();
route();

// =====================================================================
// Video: Gemini Omni Flash clip(s) + Hebrew narration + subtitles + logo,
// assembled in the browser so the Hebrew is always exact.
// =====================================================================
const VOICES = [['Kore', 'קול נשי ענייני'], ['Aoede', 'קול נשי חם'], ['Zephyr', 'קול נשי בהיר'], ['Charon', 'קול גברי עמוק'], ['Puck', 'קול גברי אנרגטי'], ['Fenrir', 'קול גברי נלהב']];
const video = { seconds: 12, aspect: '9:16', character: 'none', frames: [], consent: false, voiceMode: 'ai', voice: 'Kore',
  script: '', niqqud: '', scenePrompt: '', extendPrompt: '', myAudio: null, subtitles: true, logo: true, clips: [], result: null, busy: false, log: [] };

const subtitleChunksClient = (script, seconds, maxWords = 5) => {
  const words = String(script || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const per = seconds / words.length;
  const out = [];
  for (let i = 0; i < words.length; i += maxWords) out.push({ start: i * per, end: Math.min(words.length, i + maxWords) * per, text: words.slice(i, i + maxWords).join(' ') });
  return out;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function viewVideo() {
  const brand = brands.active();
  if (!brand || !session.compose) { toast('קודם צור פוסט, ואז אפשר להפוך אותו לסרטון', true); location.hash = session.compose ? '#/studio' : '#/'; return; }
  const v = video;
  $app.innerHTML = `
    <div class="row spread" style="margin-bottom:1rem">
      <h1>🎬 סרטון: ${esc(session.compose.headline)}</h1>
      <a class="btn btn-sm" href="#/studio">→ חזרה לסטודיו</a>
    </div>
    <div class="studio">
      <div class="card stack">
        <h2>1. משך הסרטון</h2>
        <div class="slider-wrap">
          <output id="secOut" class="sec-out" for="sec"><b>${v.seconds}</b> שניות</output>
          <input type="range" id="sec" min="4" max="40" step="1" value="${v.seconds}" aria-label="משך הסרטון בשניות">
          <div class="row spread muted small"><span>4 שנ׳</span><span>40 שנ׳</span></div>
        </div>
        <p class="muted small">עד כ-10 שניות נוצר קליפ אחד. מעבר לזה הסרטון מוארך בשלבים, ולכן היצירה ארוכה ויקרה יותר.</p>

        <h2>2. פורמט</h2>
        <div class="chips">${[['9:16', 'רילס / סטורי'], ['16:9', 'יוטיוב / פייסבוק']].map(([a, l]) => `
          <button class="chip big" data-aspect="${a}" aria-pressed="${v.aspect === a}">${a}<small>${l}</small></button>`).join('')}</div>

        <h2>3. דמות בסרטון</h2>
        <div class="chips">
          <button class="chip big" data-char="none" aria-pressed="${v.character === 'none'}">בלי דמות<small>רק סצנה ואווירה</small></button>
          <button class="chip big" data-char="me" aria-pressed="${v.character === 'me'}">אני<small>צילום של 3 שניות</small></button>
        </div>
        ${v.character === 'me' ? `
        <div class="selfie">
          <video id="cam" playsinline muted class="${v.frames.length ? 'hidden' : ''}"></video>
          <div class="row">${v.frames.map((f) => `<img src="${f}" alt="פריים מהצילום" class="frame">`).join('')}</div>
          <div class="row">
            <button class="btn" id="rec3">🎥 ${v.frames.length ? 'צלם שוב' : 'צלם 3 שניות'}</button>
            <label class="btn btn-ghost">או העלה סרטון קצר<input type="file" accept="video/*" capture="user" id="selfieFile" hidden></label>
          </div>
          <label class="row small"><input type="checkbox" id="consent" ${v.consent ? 'checked' : ''}> זה אני, או שיש לי הסכמה מפורשת של מי שמופיע בצילום</label>
          <p class="muted small">שלושה פריימים מהצילום נשלחים ל-Gemini כדי שהדמות תיראה כמוך. הקול לא משתנה – הקריינות מושמעת מעל הסרטון.</p>
        </div>` : ''}
      </div>

      <div class="card stack">
        <h2>4. תסריט וקריינות</h2>
        <button class="btn" id="mkScript">✍️ ${v.script ? 'כתוב תסריט חדש' : 'כתוב תסריט בעברית'}</button>
        <label class="field"><span>טקסט הקריינות (אפשר לערוך)</span><textarea id="script" style="min-height:110px">${esc(v.script)}</textarea></label>
        <details class="prompt"><summary>הטקסט המנוקד שנשלח למנוע הקול</summary><textarea id="niqqud" style="min-height:90px">${esc(v.niqqud)}</textarea>
          <p class="muted small">אם שינית את הטקסט למעלה, עדכן גם כאן – או השאר ריק כדי להקריא את הטקסט הלא מנוקד.</p></details>
        <div class="chips">${[['ai', 'קול AI', 'Gemini, בעברית'], ['mine', 'הקול שלי', 'מקליטים עכשיו'], ['none', 'בלי קריינות', 'רק מוזיקה']].map(([m, l, s]) => `
          <button class="chip big" data-voice="${m}" aria-pressed="${v.voiceMode === m}">${l}<small>${s}</small></button>`).join('')}</div>
        ${v.voiceMode === 'ai' ? `
        <div class="row">
          <select id="voice" style="width:auto">${VOICES.map(([id, l]) => `<option value="${id}" ${v.voice === id ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="btn btn-sm" id="preview">▶ השמע דוגמה</button>
        </div>` : ''}
        ${v.voiceMode === 'mine' ? `
        <div class="teleprompter" id="prompter">${esc(v.script || 'כתוב קודם תסריט – הוא יוצג כאן בזמן ההקלטה')}</div>
        <div class="row">
          <button class="btn" id="recVoice">🎙️ ${v.myAudio ? 'הקלט שוב' : 'התחל הקלטה'}</button>
          <span id="recTimer" class="muted small"></span>
          ${v.myAudio ? `<audio controls src="${v.myAudio}"></audio>` : ''}
        </div>` : ''}

        <h2>5. תוספות</h2>
        <label class="row"><input type="checkbox" id="subs" ${v.subtitles ? 'checked' : ''}> כתוביות בעברית</label>
        <label class="row"><input type="checkbox" id="vlogo" ${v.logo ? 'checked' : ''}> הלוגו של ${esc(brand.name)}</label>

        <button class="btn btn-primary" id="makeVideo" ${v.busy ? 'disabled' : ''}>🎬 צור סרטון של ${v.seconds} שניות</button>
        <ol class="progress-log" id="log">${v.log.map((l) => `<li class="${l.state}">${esc(l.text)}</li>`).join('')}</ol>
        ${v.result ? `
        <video controls playsinline src="${v.result.url}" class="result-video"></video>
        <div class="row"><a class="btn btn-primary" download="postpilot-video.${v.result.ext}" href="${v.result.url}">⬇ הורדת הסרטון</a>
        <button class="btn" id="copyCap">העתק טקסט לפוסט</button></div>` : ''}
      </div>
    </div>`;
  bindVideo();
}

function bindVideo() {
  const v = video;
  const sec = document.getElementById('sec');
  sec.oninput = () => {
    v.seconds = +sec.value;
    document.querySelector('#secOut b').textContent = v.seconds;
    const btn = document.getElementById('makeVideo'); if (btn) btn.textContent = `🎬 צור סרטון של ${v.seconds} שניות`;
  };
  $app.querySelectorAll('[data-aspect]').forEach((b) => (b.onclick = () => { v.aspect = b.dataset.aspect; viewVideo(); }));
  $app.querySelectorAll('[data-char]').forEach((b) => (b.onclick = () => { v.character = b.dataset.char; viewVideo(); }));
  $app.querySelectorAll('[data-voice]').forEach((b) => (b.onclick = () => { v.voiceMode = b.dataset.voice; viewVideo(); }));
  document.getElementById('consent')?.addEventListener('change', (e) => { v.consent = e.target.checked; });
  document.getElementById('script').oninput = (e) => { v.script = e.target.value; };
  document.getElementById('niqqud').oninput = (e) => { v.niqqud = e.target.value; };
  document.getElementById('voice')?.addEventListener('change', (e) => { v.voice = e.target.value; });
  document.getElementById('subs').onchange = (e) => { v.subtitles = e.target.checked; };
  document.getElementById('vlogo').onchange = (e) => { v.logo = e.target.checked; };
  document.getElementById('mkScript').onclick = async (e) => { e.target.disabled = true; try { await makeScript(); } catch (err) { toast(err.message, true); } viewVideo(); };
  document.getElementById('preview')?.addEventListener('click', previewVoice);
  document.getElementById('rec3')?.addEventListener('click', recordSelfie);
  document.getElementById('selfieFile')?.addEventListener('change', async (e) => { if (e.target.files[0]) { await framesFromVideo(URL.createObjectURL(e.target.files[0])); viewVideo(); } });
  document.getElementById('recVoice')?.addEventListener('click', recordVoice);
  document.getElementById('makeVideo').onclick = makeVideo;
  document.getElementById('copyCap')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(captionFor(session.capNet || 'instagram'));
    toast('הטקסט הועתק');
  });
}

async function makeScript() {
  const r = await api('/api/video-script', {
    brand: (({ logo, ...b }) => b)(brands.active()), brief: store.get('brief', {}),
    headline: session.compose.headline, seconds: video.seconds, hasCharacter: video.character === 'me' && video.frames.length > 0,
  });
  Object.assign(video, { script: r.script, niqqud: r.scriptNiqqud, scenePrompt: r.scenePrompt, extendPrompt: r.extendPrompt });
}

async function previewVoice(e) {
  const text = (video.niqqud || video.script || 'שָׁלוֹם, כָּךְ נִשְׁמָע הַקּוֹל הַזֶּה.').split(/[.!?]/)[0];
  e.target.disabled = true;
  try { const r = await api('/api/tts', { text, voice: video.voice }); new Audio(r.audio).play(); }
  catch (err) { toast(err.message, true); }
  e.target.disabled = false;
}

// ---- selfie: record 3 seconds with the front camera, keep 3 frames ----
async function framesFromVideo(src) {
  const el = document.createElement('video');
  el.muted = true; el.playsInline = true; el.src = src;
  await new Promise((r, j) => { el.onloadedmetadata = r; el.onerror = () => j(new Error('לא הצלחתי לקרוא את הסרטון')); });
  const dur = isFinite(el.duration) && el.duration > 0 ? el.duration : 3;
  const frames = [];
  for (const t of [0.2, 0.5, 0.8]) {
    el.currentTime = Math.min(dur - 0.05, dur * t);
    await new Promise((r) => (el.onseeked = r));
    const s = Math.min(1, 768 / Math.max(el.videoWidth, el.videoHeight));
    const c = document.createElement('canvas'); c.width = el.videoWidth * s; c.height = el.videoHeight * s;
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    frames.push(c.toDataURL('image/jpeg', 0.85));
  }
  video.frames = frames;
}

async function recordSelfie() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 720 }, audio: false });
    const cam = document.getElementById('cam');
    cam.classList.remove('hidden'); cam.srcObject = stream; await cam.play();
    const btn = document.getElementById('rec3');
    for (const n of [3, 2, 1]) { btn.textContent = `מתחילים בעוד ${n}…`; await sleep(700); }
    const rec = new MediaRecorder(stream); const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start(); btn.textContent = '🔴 מצלם…'; await sleep(3000); rec.stop(); await done;
    stream.getTracks().forEach((t) => t.stop());
    await framesFromVideo(URL.createObjectURL(new Blob(parts, { type: rec.mimeType })));
  } catch (err) {
    toast(err.name === 'NotAllowedError' ? 'צריך לאשר גישה למצלמה בדפדפן' : 'לא הצלחתי לצלם – אפשר להעלות סרטון קצר במקום', true);
  }
  viewVideo();
}

// ---- own voice: teleprompter + recording ----
let voiceRec = null;
async function recordVoice(e) {
  if (voiceRec) { voiceRec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream); const parts = []; voiceRec = rec;
    rec.ondataavailable = (ev) => parts.push(ev.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      video.myAudio = URL.createObjectURL(new Blob(parts, { type: rec.mimeType }));
      voiceRec = null; clearInterval(timer); viewVideo();
    };
    rec.start();
    e.target.textContent = '⏹ סיום הקלטה';
    const t0 = Date.now();
    const timer = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      const el = document.getElementById('recTimer');
      if (el) el.textContent = `${s.toFixed(0)} / ${video.seconds} שניות`;
      if (s >= video.seconds + 1) rec.stop();
    }, 250);
  } catch { toast('צריך לאשר גישה למיקרופון בדפדפן', true); }
}

// ---- pipeline ----
function logStep(text, state = 'run') {
  video.log.push({ text, state });
  const el = document.getElementById('log');
  if (el) el.innerHTML = video.log.map((l) => `<li class="${l.state}">${esc(l.text)}</li>`).join('');
  return video.log.at(-1);
}
const setStep = (step, state, text) => {
  step.state = state; if (text) step.text = text;
  const el = document.getElementById('log');
  if (el) el.innerHTML = video.log.map((l) => `<li class="${l.state}">${esc(l.text)}</li>`).join('');
};

async function waitForClip(id, step, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < 12 * 60 * 1000) {
    await sleep(5000);
    const r = await api(`/api/video-status?id=${encodeURIComponent(id)}`);
    if (r.status === 'completed') return r;
    setStep(step, 'run', `${label} (${Math.round((Date.now() - t0) / 1000)} שנ׳)`);
  }
  throw new Error('יצירת הסרטון לוקחת יותר מדי זמן. נסה שוב או קצר את הסרטון.');
}

const durationOf = (url) => new Promise((r) => {
  const el = document.createElement('video'); el.preload = 'metadata'; el.src = url;
  el.onloadedmetadata = () => r(isFinite(el.duration) ? el.duration : 8); el.onerror = () => r(8);
});

async function makeVideo() {
  const v = video;
  if (v.character === 'me' && (!v.frames.length || !v.consent)) return toast('צלם את עצמך ואשר את תיבת ההסכמה, או בחר "בלי דמות"', true);
  if (v.voiceMode === 'mine' && !v.myAudio) return toast('הקלט קודם את הקריינות, או בחר קול AI', true);
  v.busy = true; v.log = []; v.result = null; v.clips = [];
  viewVideo();
  try {
    if (!v.scenePrompt || !v.script) { const s = logStep('כותב תסריט ופרומפט לסרטון…'); await makeScript(); setStep(s, 'ok', 'התסריט מוכן'); }
    const refs = v.character === 'me' ? v.frames.slice(0, 3) : [];
    const prompt = refs.length ? `${v.scenePrompt}\n\nThe person in <IMAGE_REF_0> is the main character.` : v.scenePrompt;

    let total = 0;
    let s = logStep('Gemini Omni Flash יוצר את הקליפ הראשון…');
    let start = await api('/api/video-start', { prompt, aspectRatio: v.aspect, refs });
    let clip = await waitForClip(start.id, s, 'Gemini Omni Flash יוצר את הקליפ הראשון…');
    clip.dur = await durationOf(clip.url); v.clips.push(clip); total += clip.dur;
    setStep(s, 'ok', `קליפ 1 מוכן (${clip.dur.toFixed(1)} שנ׳)`);

    while (total < v.seconds - 0.5 && v.clips.length < 6 && clip.fileUri) {
      s = logStep(`מאריך את הסרטון (${total.toFixed(0)}/${v.seconds} שנ׳)…`);
      start = await api('/api/video-start', { prompt: v.extendPrompt || 'Continue the scene in the same style, no text, no speech.', aspectRatio: v.aspect, extendUri: clip.fileUri });
      clip = await waitForClip(start.id, s, `מאריך את הסרטון (${total.toFixed(0)}/${v.seconds} שנ׳)…`);
      clip.dur = await durationOf(clip.url); v.clips.push(clip); total += clip.dur;
      setStep(s, 'ok', `הארכה ${v.clips.length - 1} מוכנה (סה״כ ${total.toFixed(1)} שנ׳)`);
    }

    let narration = null;
    if (v.voiceMode === 'ai' && v.script) {
      s = logStep('מקליט קריינות בעברית…');
      narration = (await api('/api/tts', { text: v.niqqud || v.script, voice: v.voice })).audio;
      setStep(s, 'ok', 'הקריינות מוכנה');
    } else if (v.voiceMode === 'mine') narration = v.myAudio;

    s = logStep(`מרכיב את הסרטון בדפדפן (${v.seconds} שנ׳ בזמן אמת)…`);
    v.result = await renderVideo({ narration, onProgress: (p) => setStep(s, 'run', `מרכיב את הסרטון… ${Math.round(p * 100)}%`) });
    setStep(s, 'ok', 'הסרטון מוכן ✓');
  } catch (err) {
    logStep(err.message, 'bad');
    toast(err.message, true);
  }
  v.busy = false;
  if (location.hash === '#/video') viewVideo();
}

/** Plays the clips into a canvas (logo + Hebrew subtitles), mixes narration, and records the result. */
async function renderVideo({ narration, onProgress }) {
  const v = video;
  const [W, H] = v.aspect === '9:16' ? [720, 1280] : [1280, 720];
  const brand = brands.active();
  await document.fonts.load('700 40px Heebo').catch(() => {});
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const logo = v.logo && brand.logo ? await loadImg(brand.logo) : null;
  const subs = v.subtitles ? subtitleChunksClient(v.script, v.seconds) : [];

  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const els = v.clips.map((cl) => { const el = document.createElement('video'); el.src = cl.url; el.playsInline = true; el.preload = 'auto'; return el; });
  await Promise.all(els.map((el) => new Promise((r) => { el.oncanplaythrough = r; el.onerror = r; el.load(); })));
  for (const el of els) { const g = ac.createGain(); g.gain.value = narration ? 0.25 : 1; ac.createMediaElementSource(el).connect(g).connect(dest); }
  if (narration) {
    const buf = await ac.decodeAudioData(await (await fetch(narration)).arrayBuffer());
    const src = ac.createBufferSource(); src.buffer = buf; src.connect(dest);
    narration = src;
  }

  const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 5_000_000 } : {});
  const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));

  let idx = 0; let cur = els[0];
  const next = () => { idx = (idx + 1) % els.length; cur = els[idx]; cur.currentTime = 0; cur.play(); };
  els.forEach((el) => (el.onended = next));

  const drawFrame = (t) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (cur.videoWidth) {
      const s = Math.max(W / cur.videoWidth, H / cur.videoHeight);
      ctx.drawImage(cur, (W - cur.videoWidth * s) / 2, (H - cur.videoHeight * s) / 2, cur.videoWidth * s, cur.videoHeight * s);
    }
    if (logo) {
      const lw = W * 0.22, lh = Math.min(H * 0.12, lw * (logo.height / logo.width)), w2 = lh * (logo.width / logo.height);
      const x = (W - w2) / 2, y = H * 0.04;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.roundRect(x - 12, y - 10, w2 + 24, lh + 20, 14); ctx.fill();
      ctx.drawImage(logo, x, y, w2, lh);
    }
    const sub = subs.find((x) => t >= x.start && t < x.end);
    if (sub) {
      ctx.direction = 'rtl'; ctx.textAlign = 'center';
      const fs = Math.round(W * (v.aspect === '9:16' ? 0.058 : 0.04));
      ctx.font = `700 ${fs}px Heebo`;
      const lines = wrapLines(ctx, sub.text, W * 0.86).slice(0, 2);
      const y0 = H * (v.aspect === '9:16' ? 0.78 : 0.84);
      lines.forEach((l, i) => {
        const w = ctx.measureText(l).width + fs;
        const y = y0 + i * fs * 1.35;
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, y - fs * 1.05, w, fs * 1.4, 10); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(l, W / 2, y);
      });
    }
  };

  await ac.resume();
  drawFrame(0);
  rec.start(250);
  const t0 = performance.now();
  await cur.play();
  narration?.start?.();
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawFrame(t); onProgress?.(Math.min(1, t / v.seconds));
      if (t >= v.seconds) return resolve();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop(); els.forEach((el) => el.pause()); try { narration?.stop?.(); } catch {}
  await stopped; ac.close();
  const type = (mime || 'video/webm').split(';')[0];
  return { url: URL.createObjectURL(new Blob(parts, { type })), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}
