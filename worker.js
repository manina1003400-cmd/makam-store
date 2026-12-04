const RATE_WINDOW_MS = 60000;
const RATE_LIMIT = 12;
const IP_RATE_LIMIT = 20;
const AI_GLOBAL_LIMIT = 300;
const MAX_MESSAGE = 1000;
const MAX_HISTORY = 12;
const MAX_HISTORY_CHARS = 800;
const MAX_ITEMS = 20;
const MAX_BODY = 64000;

const SHIPPING = {
  "01 - أدرار": { home: 1000, desk: 600 }, "02 - الشلف": { home: 600, desk: 400 }, "03 - الأغواط": { home: 800, desk: 500 },
  "04 - أم البواقي": { home: 500, desk: 300 }, "05 - باتنة": { home: 400, desk: 200 }, "06 - بجاية": { home: 600, desk: 400 },
  "07 - بسكرة": { home: 700, desk: 400 }, "08 - بشار": { home: 1000, desk: 600 }, "09 - البليدة": { home: 600, desk: 350 },
  "10 - البويرة": { home: 600, desk: 350 }, "11 - تمنراست": { home: 1200, desk: 800 }, "12 - تبسة": { home: 600, desk: 350 },
  "13 - تلمسان": { home: 700, desk: 450 }, "14 - تيارت": { home: 700, desk: 400 }, "15 - تيزي وزو": { home: 600, desk: 350 },
  "16 - الجزائر العاصمة": { home: 600, desk: 350 }, "17 - الجلفة": { home: 700, desk: 400 }, "18 - جيجل": { home: 600, desk: 350 },
  "19 - سطيف": { home: 500, desk: 300 }, "20 - سعيدة": { home: 700, desk: 450 }, "21 - سكيكدة": { home: 500, desk: 300 },
  "22 - سيدي بلعباس": { home: 700, desk: 450 }, "23 - عنابة": { home: 500, desk: 300 }, "24 - قالمة": { home: 500, desk: 300 },
  "25 - قسنطينة": { home: 500, desk: 300 }, "26 - المدية": { home: 600, desk: 350 }, "27 - مستغانم": { home: 700, desk: 400 },
  "28 - المسيلة": { home: 600, desk: 350 }, "29 - معسكر": { home: 700, desk: 400 }, "30 - ورقلة": { home: 800, desk: 500 },
  "31 - وهران": { home: 700, desk: 400 }, "32 - البيض": { home: 900, desk: 550 }, "33 - إليزي": { home: 1200, desk: 800 },
  "34 - برج بوعريريج": { home: 500, desk: 300 }, "35 - بومرداس": { home: 600, desk: 350 }, "36 - الطارف": { home: 600, desk: 350 },
  "37 - تندوف": { home: 1200, desk: 800 }, "38 - تسمسيلت": { home: 700, desk: 400 }, "39 - الوادي": { home: 800, desk: 500 },
  "40 - خنشلة": { home: 500, desk: 300 }, "41 - سوق أهراس": { home: 600, desk: 350 }, "42 - تيبازة": { home: 600, desk: 350 },
  "43 - ميلة": { home: 500, desk: 300 }, "44 - عين الدفلى": { home: 600, desk: 350 }, "45 - النعامة": { home: 900, desk: 550 },
  "46 - عين تموشنت": { home: 700, desk: 450 }, "47 - غرداية": { home: 800, desk: 500 }, "48 - غليزان": { home: 700, desk: 400 },
  "49 - المغير": { home: 800, desk: 500 }, "50 - المنيعة": { home: 900, desk: 550 }, "51 - أولاد جلال": { home: 700, desk: 450 },
  "52 - برج باجي مختار": { home: 1300, desk: 900 }, "53 - بني عباس": { home: 1000, desk: 650 }, "54 - تيميمون": { home: 1000, desk: 650 },
  "55 - تقرت": { home: 800, desk: 500 }, "56 - جانت": { home: 1300, desk: 900 }, "57 - إن صالح": { home: 1200, desk: 800 },
  "58 - إن قزام": { home: 1400, desk: 1000 }
};

const rateBuckets = new Map();
const ipRateBuckets = new Map();
const aiGlobalBuckets = new Map();
let googleTokenCache = null;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(origin) {
  const value = String(origin || '');
  const allowed = !value || value === 'null' || value.startsWith('file://');
  return {
    'Access-Control-Allow-Origin': allowed ? (value || 'null') : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}

function requireEnv(env) {
  const keys = ['FIREBASE_PROJECT_ID', 'FIREBASE_API_KEY', 'FIREBASE_SERVICE_ACCOUNT', 'AI_BASE_URL', 'AI_MODEL', 'AI_KEY'];
  const missing = keys.filter(k => !env[k] || !String(env[k]).trim());
  if (missing.length) throw new HttpError(500, 'إعدادات الخادم غير مكتملة: ' + missing.join(', '));
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new HttpError(413, 'الطلب كبير جداً');
  if (!raw.trim()) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('bad shape');
    return value;
  } catch (e) {
    throw new HttpError(400, 'بيانات الطلب غير صالحة');
  }
}

function cleanId(value) {
  return String(value || '').trim().slice(0, 80);
}

function consumeBucket(map, key, limit) {
  const now = Date.now();
  let bucket = map.get(key);
  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) bucket = { start: now, count: 0 };
  bucket.count++;
  map.set(key, bucket);
  if (map.size > 5000) {
    for (const [itemKey, item] of map) {
      if (now - item.start >= RATE_WINDOW_MS) map.delete(itemKey);
    }
  }
  return bucket.count <= limit;
}

function checkRate(chatId) {
  return consumeBucket(rateBuckets, chatId, RATE_LIMIT);
}

function checkIpRate(ip) {
  return consumeBucket(ipRateBuckets, ip, IP_RATE_LIMIT);
}

function checkGlobalAiRate() {
  return consumeBucket(aiGlobalBuckets, 'global', AI_GLOBAL_LIMIT);
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function normalizePrice(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
}

function parseMoney(v) {
  if (v === null || v === undefined || String(v).trim() === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? round2(n) : NaN;
}

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return String(v.stringValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue === true;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const key of Object.keys(fields || {})) out[key] = decodeValue(fields[key]);
  return out;
}

function firestoreBaseUrl(env, docPath) {
  return 'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(String(env.FIREBASE_PROJECT_ID)) +
    '/databases/(default)/documents/' + docPath;
}

function firestoreUrl(env, docPath, query) {
  const base = firestoreBaseUrl(env, docPath);
  const extra = query || '';
  const join = extra ? (extra.includes('?') ? '&' : '?') : '?';
  return base + extra + join + 'key=' + encodeURIComponent(String(env.FIREBASE_API_KEY));
}

async function firestoreGet(env, docPath, query) {
  const res = await fetch(firestoreUrl(env, docPath, query), {
    method: 'GET',
    headers: { 'Accept': 'application/json' }
  });
  if (!res.ok) throw new HttpError(502, 'تعذّر قراءة Firestore (' + res.status + ')');
  return res.json();
}

async function firestoreDoc(env, docPath) {
  const token = await getGoogleToken(env);
  const res = await fetch(firestoreBaseUrl(env, docPath), {
    method: 'GET',
    headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/json' }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, 'تعذّر قراءة Firestore (' + res.status + ')');
  const data = await res.json();
  return decodeFields(data.fields || {});
}

function base64url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToBytes(pem) {
  const body = String(pem).replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getGoogleToken(env) {
  const nowMs = Date.now();
  if (googleTokenCache && googleTokenCache.expiresAt > nowMs + 60000) return googleTokenCache.token;
  let account;
  try {
    account = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT));
  } catch (e) {
    throw new HttpError(500, 'FIREBASE_SERVICE_ACCOUNT ليس JSON صالحاً');
  }
  if (!account.client_email || !account.private_key || !account.project_id) {
    throw new HttpError(500, 'FIREBASE_SERVICE_ACCOUNT ناقص: client_email أو private_key أو project_id');
  }
  if (account.project_id !== String(env.FIREBASE_PROJECT_ID)) {
    throw new HttpError(500, 'project_id في حساب الخدمة لا يطابق FIREBASE_PROJECT_ID');
  }
  const now = Math.floor(nowMs / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + '.' + payload;
  let key;
  try {
    key = await crypto.subtle.importKey('pkcs8', pemToBytes(account.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch (e) {
    throw new HttpError(500, 'private_key في حساب الخدمة غير صالح');
  }
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + '.' + base64url(signature);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + encodeURIComponent(assertion)
  });
  if (!res.ok) throw new HttpError(502, 'تعذّر الحصول على رمز حساب الخدمة (' + res.status + ')');
  const data = await res.json().catch(() => ({}));
  if (!data.access_token) throw new HttpError(502, 'لم يُرجع حساب الخدمة رمز وصول');
  googleTokenCache = {
    token: data.access_token,
    expiresAt: nowMs + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000
  };
  return googleTokenCache.token;
}

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return { mapValue: { fields: encodeFields(value) } };
  return { stringValue: String(value) };
}

function encodeFields(fields) {
  const out = {};
  for (const key of Object.keys(fields || {})) out[key] = encodeValue(fields[key]);
  return out;
}

function docName(env, docPath) {
  return 'projects/' + encodeURIComponent(String(env.FIREBASE_PROJECT_ID)) + '/databases/(default)/documents/' + docPath;
}

async function firestoreCommit(env, writes) {
  const token = await getGoogleToken(env);
  const res = await fetch('https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(String(env.FIREBASE_PROJECT_ID)) + '/databases/(default)/documents:commit', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes })
  });
  if (!res.ok) throw new HttpError(502, 'تعذّر كتابة Firestore (' + res.status + ')');
  return res.json();
}

async function appendChatMessage(env, chatId, message, extraFields) {
  const name = docName(env, 'chats/' + encodeURIComponent(chatId));
  const writes = [];
  const fields = encodeFields(extraFields || {});
  if (Object.keys(fields).length) writes.push({ update: { name, fields }, updateMask: { fieldPaths: Object.keys(fields) } });
  writes.push({
    transform: {
      document: name,
      fieldTransforms: [{
        fieldPath: 'messages',
        appendMissingElements: { values: [encodeValue(message)] }
      }]
    }
  });
  return await firestoreCommit(env, writes);
}

function parseColors(raw) {
  if (Array.isArray(raw)) {
    return raw.map(item => {
      const name = String(item && item.name ? item.name : item || '').trim();
      if (!name) return null;
      const price = item && item.price !== undefined && item.price !== null ? normalizePrice(item.price) : null;
      return { name, price, image: item && item.image ? String(item.image).slice(0, 300) : null };
    }).filter(Boolean).slice(0, 20);
  }
  return String(raw || '').split(',').map(part => {
    const text = String(part || '').trim();
    if (!text) return null;
    const bits = text.split(':');
    const name = String(bits[0] || '').trim();
    if (!name) return null;
    const priceRaw = String(bits[1] || '').trim();
    const numeric = /^\d+(\.\d+)?$/.test(priceRaw);
    const price = numeric ? normalizePrice(priceRaw) : null;
    const image = (numeric ? bits.slice(2) : bits.slice(1)).join(':').trim() || null;
    return { name, price, image: image ? image.slice(0, 300) : null };
  }).filter(Boolean).slice(0, 20);
}

function isAvailable(value) {
  if (value === undefined || value === null) return true;
  if (value === false) return false;
  return String(value).toLowerCase() !== 'false';
}

async function loadProducts(env) {
  const data = await firestoreGet(env, 'products', '?pageSize=500');
  return (data.documents || []).map(doc => {
    const fields = decodeFields(doc.fields || {});
    const id = String(doc.name || '').split('/').pop() || '';
    return {
      id,
      name: String(fields.title || fields.name || '').trim(),
      price: normalizePrice(fields.price),
      oldPrice: fields.oldPrice ? normalizePrice(fields.oldPrice) : null,
      colors: parseColors(fields.colors),
      available: isAvailable(fields.available)
    };
  }).filter(p => p.id && p.name);
}

async function loadStoreSettings(env) {
  try {
    const data = await firestoreGet(env, 'settings', '?pageSize=1');
    const doc = (data.documents || [])[0];
    const fields = doc ? decodeFields(doc.fields || {}) : {};
    return {
      currency: String(fields.currency || 'دج').slice(0, 20),
      storeName: String(fields.storeName || 'MAKAM').slice(0, 80),
      phone: String(fields.phone || '').slice(0, 40),
      blockedWilayas: String(fields.blockedWilayas || '').slice(0, 500),
      notes: String(fields.aiNotes || fields.autoReplyText || '').slice(0, 2000)
    };
  } catch (e) {
    return { currency: 'دج', storeName: 'MAKAM', phone: '', blockedWilayas: '', notes: '' };
  }
}

function buildCatalogText(products, store) {
  const list = products.slice(0, 120).map(p => ({
    id: p.id,
    name: p.name,
    price: p.price,
    oldPrice: p.oldPrice,
    colors: p.colors.map(c => c.price !== null ? c.name + ':' + c.price : c.name),
    available: p.available
  }));
  return JSON.stringify({
    currency: store.currency,
    storeName: store.storeName,
    phone: store.phone,
    blockedWilayas: store.blockedWilayas,
    notes: store.notes,
    shipping: SHIPPING,
    products: list
  });
}

function systemPrompt(catalogText) {
  return 'أنت مساعد مبيعات محترف لمتجر جزائري. أجب بالعربية البسيطة أو بالدارجة الجزائرية الخفيفة، بجمل قصيرة وسؤال واحد في كل مرة.\n' +
    'قواعد صارمة: لا تذكر أي منتج أو اسم أو سعر أو لون أو حالة توفر إلا إذا كان موجوداً حرفياً في CATALOG أدناه. لا تخترع رقماً مالياً ولا تحسب خصماً ولا تؤكد طلباً لم تتحقق منه.\n' +
    'إذا سُئلت عن منتج غير موجود قل: غير موجود حالياً. إذا كان موجوداً لكن available=false قل: غير متوفر حالياً ولا تعطِ سعراً للطلب.\n' +
    'عند ذكر السعر اكتب الرقم كما هو في CATALOG مع العملة المذكورة، ولا تغيره ولا تقربه.\n' +
    'أسعار التوصيل موجودة في CATALOG تحت shipping لكل ولاية: home للمنزل وdesk للمكتب. لا تذكر ولاية خارج القائمة، ولا توصّل إلى الولاية المذكورة في blockedWilayas إن وُجدت.\n' +
    'لمساعدة الزبون على الطلب اسأل بالترتيب: أي منتج؟ الاسم؟ رقم الهاتف؟ الولاية؟ العنوان؟ ولا تؤكد الطلب بنفسك، قل فقط سيتم تحويله للبائع.\n' +
    'إذا احتاج الأمر ردّ المدير أو معلومة غير موجودة في CATALOG، أضف في نهاية ردك العلامة [[HANDOFF]] ولا تكتب غيرها.\n' +
    'CATALOG:\n' + catalogText;
}

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY).map(item => {
    if (!item || typeof item !== 'object') return null;
    const role = item.role === 'user' || item.role === 'assistant' ? item.role : null;
    if (!role) return null;
    const content = String(item.content || '').trim().slice(0, MAX_HISTORY_CHARS);
    return content ? { role, content } : null;
  }).filter(Boolean);
}

function aiEndpoint(base) {
  const clean = String(base).trim().replace(/\/+$/, '');
  return /\/chat\/completions$/i.test(clean) ? clean : clean + '/chat/completions';
}

async function askAI(env, messages) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(aiEndpoint(env.AI_BASE_URL), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + String(env.AI_KEY)
      },
      body: JSON.stringify({
        model: String(env.AI_MODEL),
        messages,
        temperature: 0.2,
        max_tokens: 500
      }),
      signal: controller.signal
    });
    if (!res.ok) throw new HttpError(502, 'مزوّد الذكاء الاصطناعي رفض الطلب (' + res.status + ')');
    const data = await res.json().catch(() => ({}));
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!content) throw new HttpError(502, 'رد مزوّد الذكاء الاصطناعي لا يحتوي على نص');
    return String(content).trim();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'تعذّر الاتصال بمزوّد الذكاء الاصطناعي');
  } finally {
    clearTimeout(timer);
  }
}

function digitsOnly(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizeAlgerianPhone(value) {
  let digits = digitsOnly(value);
  if (digits.startsWith('00213')) digits = '0' + digits.slice(5);
  else if (digits.startsWith('213')) digits = '0' + digits.slice(3);
  if (digits.length === 9 && /^[567]\d{8}$/.test(digits)) digits = '0' + digits;
  return digits;
}

function isAllowedPhoneToken(raw, storePhone) {
  const digits = digitsOnly(raw);
  if (!digits) return false;
  if (/^0[567]\d{8}$/.test(digits)) return true;
  if (/^0[567]\d{8}$/.test(normalizeAlgerianPhone(digits))) return true;
  const storeDigits = digitsOnly(storePhone);
  return !!storeDigits && (digits === storeDigits || normalizeAlgerianPhone(digits) === normalizeAlgerianPhone(storeDigits));
}

function parseWrittenAmount(raw) {
  const text = String(raw).trim().replace(/\s+/g, '');
  if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  if (/^\d{1,3}(?:,\d{3})+$/.test(text)) return Number(text.replace(/,/g, ''));
  if (/^\d+(?:\.\d{1,2})?$/.test(text)) return Number(text);
  if (/^\d+(?:,\d{1,2})?$/.test(text)) return Number(text.replace(',', '.'));
  return NaN;
}

function allowedAmounts(products) {
  const set = new Set();
  const add = n => {
    if (n !== null && n !== undefined && Number.isFinite(Number(n))) set.add(round2(n));
  };
  for (const p of products) {
    add(p.price);
    add(p.oldPrice);
    for (const c of p.colors) add(c.price);
  }
  for (const key of Object.keys(SHIPPING)) {
    add(SHIPPING[key].home);
    add(SHIPPING[key].desk);
  }
  return set;
}

function validateReply(reply, products, store) {
  const handoff = reply.includes('[[HANDOFF]]');
  const clean = reply.replace(/\[\[HANDOFF\]\]/g, '').trim();
  if (!clean) return { reply: 'سأحوّلك للمدير يتأكد لك.', handoff: true };

  const allowed = allowedAmounts(products);
  const storePhone = store && store.phone ? store.phone : '';
  const amounts = clean.match(/\d[\d,.\s]*/g) || [];
  const invented = amounts.some(raw => {
    if (isAllowedPhoneToken(raw, storePhone)) return false;
    const value = parseWrittenAmount(raw);
    return Number.isFinite(value) && value >= 100 && !allowed.has(value);
  });
  if (invented) return { reply: 'ما عنديش هاد السعر بالضبط، سأحوّلك للمدير يتأكد لك.', handoff: true };

  return { reply: clean, handoff };
}

function shouldSkipAI(chatFields) {
  if (!chatFields) return false;
  if (chatFields.humanTakeover === true) return true;
  const messages = Array.isArray(chatFields.messages) ? chatFields.messages : [];
  const last = messages[messages.length - 1];
  return !!(last && last.sender === 'admin' && last.ai !== true);
}

async function handleChat(body, env, headers) {
  const message = String(body.message || '').trim();
  if (!message) throw new HttpError(400, 'الرسالة مطلوبة');
  if (message.length > MAX_MESSAGE) throw new HttpError(400, 'الرسالة طويلة جداً');

  const chatId = cleanId(body.clientId);
  const chatFields = await firestoreDoc(env, 'chats/' + encodeURIComponent(chatId));
  if (shouldSkipAI(chatFields)) {
    return json({ ok: true, skipped: true, handoff: true, reply: '' }, 200, headers);
  }

  const [products, store] = await Promise.all([loadProducts(env), loadStoreSettings(env)]);
  const messages = [
    { role: 'system', content: systemPrompt(buildCatalogText(products, store)) },
    ...cleanHistory(body.history),
    { role: 'user', content: message }
  ];
  if (!checkGlobalAiRate()) throw new HttpError(429, 'عدد طلبات الذكاء الاصطناعي مرتفع، انتظر قليلاً');
  const raw = await askAI(env, messages);
  const result = validateReply(raw, products, store);
  await appendChatMessage(env, chatId, {
    sender: 'admin',
    text: result.reply,
    ai: true,
    time: new Date().toISOString()
  }, {
    lastSender: result.handoff ? 'client' : 'admin',
    seenByAdmin: !result.handoff,
    needsHuman: result.handoff,
    humanTakeover: false
  });
  return json({ ok: true, reply: result.reply, handoff: result.handoff, saved: true }, 200, headers);
}

function findWilayaKey(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const match = text.match(/^0?(\d{1,2})/);
  if (match) {
    const padded = match[1].padStart(2, '0');
    const found = Object.keys(SHIPPING).find(k => k.startsWith(padded + ' '));
    if (found) return found;
  }
  return Object.keys(SHIPPING).find(k => k.toLowerCase() === text.toLowerCase()) || null;
}

function makeOrderId() {
  return 'MK-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
}

async function handleOrder(body, env, headers) {
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) throw new HttpError(400, 'السلة فارغة');
  if (items.length > MAX_ITEMS) throw new HttpError(400, 'عدد المنتجات كبير جداً');

  const [products, store] = await Promise.all([loadProducts(env), loadStoreSettings(env)]);
  const byId = new Map(products.map(p => [p.id, p]));
  const checked = [];
  let subtotal = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') throw new HttpError(400, 'منتج غير صالح');
    const id = cleanId(item.id);
    const qty = Number(item.qty);
    if (!id) throw new HttpError(400, 'معرّف المنتج مفقود');
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new HttpError(400, 'الكمية غير صالحة');

    const product = byId.get(id);
    if (!product) throw new HttpError(400, 'المنتج غير موجود');
    if (!product.available) throw new HttpError(400, 'المنتج غير متوفر حالياً');

    const color = String(item.color || '').trim().slice(0, 60);
    let unitPrice = product.price;
    const matchedColor = color ? product.colors.find(c => c.price !== null && c.name.toLowerCase() === color.toLowerCase()) : null;
    if (matchedColor) unitPrice = matchedColor.price;

    if (item.price !== undefined && item.price !== null) {
      const submitted = parseMoney(item.price);
      if (!Number.isFinite(submitted) || Math.abs(submitted - unitPrice) > 0.01) throw new HttpError(400, 'سعر المنتج غير صحيح');
    }

    const lineTotal = round2(unitPrice * qty);
    subtotal = round2(subtotal + lineTotal);
    checked.push({
      id: product.id,
      title: product.name,
      size: String(item.size || '').trim().slice(0, 60),
      color,
      price: unitPrice,
      qty,
      lineTotal
    });
  }

  const wilaya = findWilayaKey(body.wilaya);
  if (!wilaya) throw new HttpError(400, 'الولاية مطلوبة أو غير معروفة');
  const blockedCodes = new Set((String(store.blockedWilayas || '').match(/\d{1,2}/g) || []).map(code => code.replace(/^0/, '')));
  if (blockedCodes.has(wilaya.slice(0, 2).replace(/^0/, ''))) throw new HttpError(400, 'لا نوصّل إلى هذه الولاية');

  const shippingType = body.shippingType === 'desk' ? 'desk' : 'home';
  const shippingCost = SHIPPING[wilaya][shippingType];
  const total = round2(subtotal + shippingCost);

  const customer = String(body.customer || '').trim().slice(0, 80);
  const phone = String(body.phone || '').trim().slice(0, 20);
  const address = String(body.address || '').trim().slice(0, 300);
  if (!customer) throw new HttpError(400, 'الاسم مطلوب');
  if (!/^0[567]\d{8}$/.test(phone)) throw new HttpError(400, 'رقم الهاتف غير صالح');
  if (shippingType === 'home' && !address) throw new HttpError(400, 'العنوان مطلوب للتوصيل للمنزل');

  if (body.subtotal !== undefined && body.subtotal !== null && Math.abs(parseMoney(body.subtotal) - subtotal) > 0.01) {
    throw new HttpError(400, 'مجموع المنتجات غير صحيح');
  }
  if (body.shippingCost !== undefined && body.shippingCost !== null && Math.abs(parseMoney(body.shippingCost) - shippingCost) > 0.01) {
    throw new HttpError(400, 'تكلفة التوصيل غير صحيحة');
  }
  if (body.total !== undefined && body.total !== null && Math.abs(parseMoney(body.total) - total) > 0.01) {
    throw new HttpError(400, 'الإجمالي غير صحيح');
  }

  const orderId = makeOrderId();
  const orderDoc = {
    clientId: cleanId(body.clientId),
    customer,
    phone,
    wilaya,
    shippingType: shippingType === 'home' ? 'توصيل للمنزل' : 'توصيل للمكتب',
    shippingCost,
    address,
    items: checked,
    subtotal,
    total,
    currency: store.currency,
    status: 'new',
    source: String(body.source || 'worker').slice(0, 20),
    createdAt: new Date()
  };
  await firestoreCommit(env, [{
    update: {
      name: docName(env, 'orders/' + orderId),
      fields: encodeFields(orderDoc)
    },
    currentDocument: { exists: false }
  }]);

  return json({
    ok: true,
    id: orderId,
    currency: store.currency,
    clientId: orderDoc.clientId,
    wilaya,
    shippingType,
    items: checked,
    subtotal,
    shippingCost,
    total
  }, 200, headers);
}

export default {
  async fetch(request, env, ctx) {
    const headers = corsHeaders(request.headers.get('Origin'));
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    try {
      const url = new URL(request.url);

      if (url.pathname === '/health' && request.method === 'GET') {
        return json({
          ok: true,
          config: {
            FIREBASE_PROJECT_ID: !!env.FIREBASE_PROJECT_ID,
            FIREBASE_API_KEY: !!env.FIREBASE_API_KEY,
            FIREBASE_SERVICE_ACCOUNT: !!env.FIREBASE_SERVICE_ACCOUNT,
            AI_BASE_URL: !!env.AI_BASE_URL,
            AI_MODEL: !!env.AI_MODEL,
            AI_KEY: !!env.AI_KEY
          }
        }, 200, headers);
      }

      if (request.method !== 'POST') throw new HttpError(405, 'استخدم POST');
      requireEnv(env);

      const clientIp = cleanId(request.headers.get('CF-Connecting-IP') || '').slice(0, 45);
      if (clientIp && !checkIpRate(clientIp)) throw new HttpError(429, 'طلبات كثيرة من عنوانك، انتظر قليلاً');

      const body = await readJson(request);
      const chatId = cleanId(body.clientId || body.chatId);
      if (!chatId) throw new HttpError(400, 'clientId مطلوب');
      if (!checkRate(chatId)) throw new HttpError(429, 'طلبات كثيرة، انتظر قليلاً');

      if (url.pathname === '/chat') return await handleChat(body, env, headers);
      if (url.pathname === '/order') return await handleOrder(body, env, headers);
      throw new HttpError(404, 'مسار غير معروف');
    } catch (err) {
      if (err instanceof HttpError) return json({ ok: false, error: err.message }, err.status, headers);
      console.error('worker error:', err && err.message ? err.message : err);
      return json({ ok: false, error: 'حدث خطأ في الخادم' }, 500, headers);
    }
  }
};
