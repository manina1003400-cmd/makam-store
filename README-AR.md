# دليل إعداد Worker الخاص بـ MAKAM

هذا الملف يعمل داخل **Cloudflare Workers** مباشرة، بدون build tools. الصق محتوى `worker.js` في محرر Cloudflare، ثم أضف المتغيرات أدناه من:
**Workers & Pages ← اسم الـ Worker ← Settings ← Variables & Secrets**.

## المتغيرات المطلوبة

| المتغير | النوع | ماذا يعني |
|---|---|---|
| `AI_BASE_URL` | متغير عادي | الرابط الأساسي لمزوّد الذكاء الاصطناعي المتوافق مع OpenAI. الكود يضيف تلقائياً `/chat/completions` إذا لم يكن الرابط ينتهي به. |
| `AI_MODEL` | متغير عادي | اسم النموذج الذي يوفره مزوّدك. |
| `AI_KEY` | Secret | مفتاح مزوّد الذكاء الاصطناعي. لا تكتبه داخل الكود. |
| `FIREBASE_PROJECT_ID` | متغير عادي | معرّف مشروع Firebase؛ يجب أن يطابق `project_id` الموجود في ملف حساب الخدمة. |
| `FIREBASE_API_KEY` | متغير عادي أو Secret | مفتاح ويب Firebase العام. يُستخدم **لقراءة** `products` و`settings` عبر REST؛ قراءة `chats` تتم بحساب الخدمة. |
| `FIREBASE_SERVICE_ACCOUNT` | Secret | ملف JSON كامل لحساب خدمة Google، ويُستخدم **للكتابة** في `chats` و`orders`. يُضاف كـ Secret سطر واحد. |

### كيفية الحصول على `FIREBASE_SERVICE_ACCOUNT`

1. افتح **Google Cloud Console ← IAM & Admin ← Service Accounts**.
2. أنشئ حساب خدمة أو اختر حساباً موجوداً.
3. امنحه دور **Firebase Firestore Administrator** (أو `Cloud Datastore User` على الأقل) على مشروع Firebase.
4. افتح **Keys ← Add key ← Create new key ← JSON**، واحتفظ بالملف في مكان آمن.
5. الصق محتوى الملف كاملاً في قيمة السر `FIREBASE_SERVICE_ACCOUNT` في Cloudflare.

الشكل المتوقع تقريباً:
```json
{
  "type": "service_account",
  "project_id": "makam2020-55171",
  "private_key_id": "...",
  "private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n",
  "client_email": "...@makam2020-55171.iam.gserviceaccount.com",
  "client_id": "...",
  "auth_uri": "https://accounts.google.com/o/oauth2/auth",
  "token_uri": "https://oauth2.googleapis.com/token"
}
```

> لا تكتب أي مفتاح داخل `worker.js`. المتغيرات وحدها تُقرأ من `env`.
> `AI_KEY` و`FIREBASE_SERVICE_ACCOUNT` أسرار؛ لا تعرضهما في `/health` ولا في التطبيق.

## نقاط مهمة

- القراءة تتم بمفتاح الويب `FIREBASE_API_KEY`، والكتابة تتم بحساب الخدمة؛ لذلك قواعد Firestore لا تحتاج أن تسمح بالكتابة للعميل من أجل الطلبات التي ينشئها الـ Worker.
- الـ Worker يوقّع JWT داخلياً ويحصل على `access_token` من Google، ثم يخزّنه في الذاكرة حتى انتهائه.
- `AI_KEY` يُرسل إلى المزوّد كـ `Authorization: Bearer ...` من السيرفر فقط.
- إذا أردت تغيير مزوّد الذكاء الاصطناعي، غيّر `AI_BASE_URL` و`AI_MODEL` و`AI_KEY` فقط.

## النقاط المتاحة

### `GET /health`
للتأكد أن المتغيرات موجودة. يعرض `true/false` لكل متغير، ولا يعرض قيم الأسرار.

### `POST /chat`
يستقبل مثل:
```json
{
  "clientId": "client_abc123",
  "message": "بشحال سعر هاتف X؟",
  "history": [
    { "role": "user", "content": "السلام" },
    { "role": "assistant", "content": "وعليكم السلام، شنوّا تريد؟" }
  ]
}
```

يرجع مثل:
```json
{
  "ok": true,
  "reply": "السعر 35,000 دج ومتوفر حالياً.",
  "handoff": false,
  "saved": true
}
```

- `clientId` مطلوب، وهو معرّف مستند `chats/{clientId}`.
- `message` مطلوب وبحد أقصى 1000 حرف.
- `history` اختياري، ويُؤخذ آخر 12 رسالة فقط، وكل رسالة بحد أقصى 800 حرف.
- الرد يُكتب في `chats/{clientId}` عبر الـ Worker باستخدام `appendMissingElements`، فلا تُفقد رسائل المدير عند التزامن.
- إذا ردّ المدير يدوياً، يصبح `humanTakeover: true`، والـ Worker لا يرد إطلاقاً ويرجع `skipped: true` ثم يمسح العلم.
- زر **استعادة الروبوت** في لوحة المدير يعيد `humanTakeover` إلى `false`.

### `POST /order`
يستقبل مثل:
```json
{
  "clientId": "client_abc123",
  "customer": "عبد القادر",
  "phone": "0661355287",
  "wilaya": "16 - الجزائر العاصمة",
  "shippingType": "home",
  "address": "شارع example، عمارة 12",
  "source": "web",
  "items": [
    { "id": "معرف_المنتج_من_Firestore", "qty": 2, "price": 3500, "size": "L", "color": "أسود" }
  ],
  "subtotal": 7000,
  "shippingCost": 600,
  "total": 7600
}
```

يرجع بعد إنشاء الطلب في `orders`:
```json
{
  "ok": true,
  "id": "MK-MABCDE-1234",
  "currency": "دج",
  "wilaya": "16 - الجزائر العاصمة",
  "shippingType": "home",
  "items": [{ "id": "...", "title": "...", "price": 3500, "qty": 2, "lineTotal": 7000 }],
  "subtotal": 7000,
  "shippingCost": 600,
  "total": 7600
}
```

- الـ Worker يعيد حساب السعر من Firestore، بما في ذلك سعر اللون إن وُجد، ويرفض أي سعر أو مجموع أو إجمالي مختلف.
- يرفض المنتج غير الموجود أو غير المتوفر، والولاية غير المعروفة أو المحظورة في `settings.blockedWilayas`.
- الهاتف يجب أن يكون بصيغة `0[567]XXXXXXXX`، والعنوان مطلوب عند `shippingType: "home"`.
- الطلب يُنشأ بـ `status: "new"` و`source` من الطلب، و`createdAt` من السيرفر، و`clientId` من الطلب.
- التطبيق يستدعي هذه النقطة تلقائياً عند تفعيل المساعد؛ وإن كان المساعد معطّلاً يبقى إنشاء الطلب من التطبيق كما كان.

## الحماية المدمجة

- حد الرسالة: 1000 حرف.
- آخر 12 رسالة فقط من السجل.
- أقصى 20 منتجاً في الطلب.
- 12 طلباً في الدقيقة لكل `clientId`، ثم يُرفض مؤقتاً.
- CORS يسمح بـ `null` و`file://`، وهو ما يستخدمه Android WebView عند تحميل ملفات `assets`.

> حد الطلبات هنا محفوظ في ذاكرة الـ Worker فقط، ويتجدد عند إعادة تشغيله. للحماية على نطاق كل الفروع في Cloudflare تحتاج KV أو Durable Object في مرحلة لاحقة.
