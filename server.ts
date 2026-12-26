import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

// Shared Gemini client for structured metadata / SEO analysis
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta Gemini client for audio transcription (gemini-3.5-transcribe)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function getBaseUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//.test(envUrl)) {
    return envUrl.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseJsonSafe(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function getFriendlyGeminiError(error: unknown): { status: number; message: string } {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'کلید API هوشمند تنظیم یا فعال نشده است. لطفاً بخش Settings > Secrets را بررسی کنید.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'محدودیت موقت تعداد درخواست‌های سرویس هوشمند پر شده است. کمی بعد دوباره تلاش کنید.',
    };
  }
  return {
    status: 500,
    message: 'تحلیل هوشمند فایل انجام نشد. لطفاً دوباره تلاش کنید.',
  };
}

// ---- Server-side Admin Session & Credential Verification ----
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Set<string>();
let claimedAdminCreds: { username: string; salt: string; hashHex: string } | null = null;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function safeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const username = process.env.ADMIN_USERNAME?.trim() || '';
  const password = process.env.ADMIN_PASSWORD || '';
  if (username && password) {
    return { username, password };
  }
  return null;
}

function issueAdminToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      jti: crypto.randomBytes(12).toString('hex'),
      exp: Date.now() + SESSION_TTL_MS,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | null): { valid: boolean; username?: string } {
  if (!token || revokedTokens.has(token)) return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp || !parsed.sub) return { valid: false };
    return { valid: true, username: parsed.sub };
  } catch {
    return { valid: false };
  }
}

function extractBearer(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count += 1;
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  // Admin credential status (never exposes secrets)
  app.get('/api/admin/status', (_req, res) => {
    if (getEnvAdminCredentials()) {
      res.json({ configured: true, source: 'env' });
      return;
    }
    if (claimedAdminCreds) {
      res.json({ configured: true, source: 'setup' });
      return;
    }
    res.json({ configured: false, source: 'none' });
  });

  // One-time first-run admin setup when ADMIN_USERNAME / ADMIN_PASSWORD are not set in Secrets yet
  app.post('/api/admin/setup', (req, res) => {
    if (getEnvAdminCredentials() || claimedAdminCreds) {
      res.status(409).json({
        error: 'اطلاعات مدیر قبلاً تنظیم شده است. لطفاً از بخش ورود استفاده کنید.',
      });
      return;
    }
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (username.length < 3 || username.length > 64) {
      res.status(400).json({ error: 'نام کاربری باید بین ۳ تا ۶۴ کاراکتر باشد.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPassword(password, salt);
    claimedAdminCreds = { username, salt, hashHex };
    const token = issueAdminToken(username);
    res.json({ token, username });
  });

  // Server-side admin login verification
  app.post('/api/admin/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({
        error: 'تعداد تلاش‌های ورود زیاد بوده است. لطفاً ۱۰ دقیقه صبر کنید.',
      });
      return;
    }

    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'نام کاربری و رمز عبور الزامی است.' });
      return;
    }

    const envCreds = getEnvAdminCredentials();
    if (envCreds) {
      const userOk = safeEqualText(username, envCreds.username);
      const passOk = safeEqualText(password, envCreds.password);
      if (!userOk || !passOk) {
        res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
        return;
      }
      loginAttempts.delete(ip);
      res.json({ token: issueAdminToken(envCreds.username), username: envCreds.username });
      return;
    }

    if (!claimedAdminCreds) {
      res.status(409).json({
        error: 'اطلاعات ورود مدیر هنوز تنظیم نشده است. ابتدا حساب مدیریت را تنظیم کنید.',
      });
      return;
    }

    const userOk = safeEqualText(username, claimedAdminCreds.username);
    const derived = hashPassword(password, claimedAdminCreds.salt);
    const passOk = safeEqualText(derived, claimedAdminCreds.hashHex);
    if (!userOk || !passOk) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }

    loginAttempts.delete(ip);
    res.json({ token: issueAdminToken(claimedAdminCreds.username), username: claimedAdminCreds.username });
  });

  app.get('/api/admin/verify', (req, res) => {
    const result = verifyAdminToken(extractBearer(req));
    if (!result.valid) {
      res.status(401).json({ valid: false });
      return;
    }
    res.json({ valid: true, username: result.username });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearer(req);
    if (token) revokedTokens.add(token);
    res.json({ ok: true });
  });

  // Dynamic robots.txt for search engines
  app.get('/robots.txt', (req, res) => {
    const baseUrl = getBaseUrl(req);
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Allow: /#tracks',
        'Allow: /#about',
        'Allow: /#comments',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n'),
    );
  });

  // Dynamic sitemap.xml for Google indexing
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = escapeXml(getBaseUrl(req));
    const today = new Date().toISOString().slice(0, 10);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${baseUrl}/#tracks</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${baseUrl}/#about</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${baseUrl}/#comments</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // AI Smart Track Analyzer (metadata + optional cover thumbnail + optional lyrics text)
  app.post('/api/smart-analyze', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'کلید هوش مصنوعی در سرور تنظیم نشده است. بخش Settings > Secrets را بررسی کنید.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      fileName?: string;
      artistDefault?: string;
      id3Title?: string;
      id3Artist?: string;
      id3Album?: string;
      id3Genre?: string;
      id3Year?: string;
      id3Lyrics?: string;
      duration?: string;
      lyricsFileText?: string;
      zipFileNames?: string[];
      coverBase64?: string;
      coverMimeType?: string;
    };

    const fileName = String(body.fileName ?? '').slice(0, 200);
    const artistDefault = String(body.artistDefault ?? 'جواد آبادیان').slice(0, 100);
    const id3Title = String(body.id3Title ?? '').slice(0, 200);
    const id3Artist = String(body.id3Artist ?? '').slice(0, 200);
    const id3Album = String(body.id3Album ?? '').slice(0, 200);
    const id3Genre = String(body.id3Genre ?? '').slice(0, 100);
    const id3Year = String(body.id3Year ?? '').slice(0, 20);
    const duration = String(body.duration ?? '').slice(0, 12);
    const rawLyrics = String(body.lyricsFileText || body.id3Lyrics || '').slice(0, 7500);
    const zipFileNames = Array.isArray(body.zipFileNames)
      ? body.zipFileNames.slice(0, 20).map((n) => String(n).slice(0, 120))
      : [];

    const textPrompt = [
      `تو دستیار حرفه‌ای نشر موسیقی و متخصص سئو گوگل برای وب‌سایت رسمی خواننده ایرانی «${artistDefault}» هستی.`,
      'بر اساس اطلاعات فایل آپلودشده (و در صورت وجود، تصویر کاور و متن ترانه)، اطلاعات کامل، زیبا و کاملاً بهینه‌سازی‌شده برای رتبه اول گوگل تولید کن:',
      `- نام فایل: ${fileName || 'نامشخص'}`,
      `- عنوان ID3: ${id3Title || 'ندارد'}`,
      `- خواننده ID3: ${id3Artist || artistDefault}`,
      `- آلبوم ID3: ${id3Album || 'ندارد'}`,
      `- سبک ID3: ${id3Genre || 'ندارد'}`,
      `- سال ID3: ${id3Year || 'ندارد'}`,
      `- مدت زمان: ${duration || 'نامشخص'}`,
      zipFileNames.length > 0 ? `- فایل‌های داخل زیپ: ${zipFileNames.join(', ')}` : '',
      rawLyrics ? `- متن ترانه استخراج‌شده:\n${rawLyrics}` : '- متن ترانه در فایل یافت نشد.',
      '',
      'قوانین بسیار مهم:',
      '1. نام آهنگ فارسی (title) را تمیز، خوش‌خوان و بدون پسوندهای اضافی مثل 320, mp3, final, master, www استخراج کن.',
      '2. نام انگلیسی آهنگ (titleEn) را نیز به حروف لاتین استاندارد و تمیز (مثلاً "Shab-e Baran" یا عنوان انگلیسی اصلی) تولید کن.',
      '3. در seoTitle و seoDescription حتماً نام فارسی و انگلیسی آهنگ و نام «جواد آبادیان / Javad Abadian» و عبارت‌های «دانلود آهنگ» و «متن ترانه» را بگنجان.',
      '4. برای tags دقیقاً ۸ تا ۱۲ عبارت کلیدی ترکیبی فارسی و انگلیسی (مثل «دانلود آهنگ ...»، «جواد آبادیان»، «Javad Abadian»، نام انگلیسی آهنگ، سبک) تولید کن.',
      '5. اگر متن ترانه در ورودی داده شده بود، آن را فقط مرتب و خوش‌فرمت برگردان. اگر متن ترانه داده نشده بود، مقدار lyrics را رشته خالی "" بگذار و هرگز شعر ساختگی اختراع نکن.',
      '6. releaseYear را عدد چهاررقمی شمسی (پیش‌فرض 1405 اگر نامشخص است) بگذار.',
      '7. category را یکی از مقادیر "single" (تک‌آهنگ)، "album" (آلبوم) یا "live" (اجرای زنده) انتخاب کن.',
    ]
      .filter(Boolean)
      .join('\n');

    const inputContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
    > = [];

    if (
      body.coverBase64 &&
      typeof body.coverBase64 === 'string' &&
      body.coverBase64.length < 3_500_000 &&
      typeof body.coverMimeType === 'string' &&
      /^image\/(jpeg|png|webp)$/.test(body.coverMimeType)
    ) {
      inputContent.push({
        type: 'image',
        mime_type: body.coverMimeType,
        data: body.coverBase64,
      });
    }

    inputContent.push({ type: 'text', text: textPrompt });

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputContent,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Clean Persian song title' },
              titleEn: { type: 'string', description: 'Clean English/Latin song title' },
              artist: { type: 'string', description: 'Artist name' },
              category: { type: 'string', enum: ['single', 'album', 'live'] },
              genre: { type: 'string', description: 'Persian musical genre label' },
              releaseYear: { type: 'number', description: 'Solar Hijri year like 1405' },
              description: { type: 'string', description: 'Short engaging Persian description (1-2 sentences)' },
              seoTitle: { type: 'string', description: 'Google SEO title 35-70 characters' },
              seoDescription: { type: 'string', description: 'Google meta description 110-160 characters' },
              tags: {
                type: 'array',
                items: { type: 'string' },
                description: '8 to 12 Persian and English SEO keywords/tags',
              },
              lyrics: { type: 'string', description: 'Formatted lyrics if provided, else empty string' },
              lyricist: { type: 'string', description: 'Lyricist credit if known, else artist name' },
              composer: { type: 'string', description: 'Composer credit if known, else artist name' },
              arranger: { type: 'string', description: 'Arranger credit if known, else empty string' },
            },
            required: [
              'title',
              'titleEn',
              'artist',
              'category',
              'genre',
              'releaseYear',
              'description',
              'seoTitle',
              'seoDescription',
              'tags',
              'lyrics',
              'lyricist',
              'composer',
              'arranger',
            ],
          },
        },
      });

      const parsed = parseJsonSafe(interaction.output_text);
      if (!parsed) {
        res.status(502).json({ error: 'پاسخ هوش مصنوعی ساختار معتبر نداشت. لطفاً دوباره امتحان کنید.' });
        return;
      }

      res.json({
        title: typeof parsed.title === 'string' ? parsed.title.slice(0, 120) : '',
        titleEn: typeof parsed.titleEn === 'string' ? parsed.titleEn.slice(0, 120) : '',
        artist: typeof parsed.artist === 'string' && parsed.artist.trim() ? parsed.artist.slice(0, 100) : artistDefault,
        category: parsed.category === 'album' || parsed.category === 'live' ? parsed.category : 'single',
        genre: typeof parsed.genre === 'string' && parsed.genre.trim() ? parsed.genre.slice(0, 40) : 'پاپ احساسی',
        releaseYear:
          typeof parsed.releaseYear === 'number' && parsed.releaseYear >= 1300 && parsed.releaseYear <= 2100
            ? Math.round(parsed.releaseYear)
            : 1405,
        description: typeof parsed.description === 'string' ? parsed.description.slice(0, 1000) : '',
        seoTitle: typeof parsed.seoTitle === 'string' ? parsed.seoTitle.slice(0, 120) : '',
        seoDescription: typeof parsed.seoDescription === 'string' ? parsed.seoDescription.slice(0, 220) : '',
        tags: Array.isArray(parsed.tags)
          ? parsed.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .map((t) => t.trim().slice(0, 40))
              .slice(0, 12)
          : [],
        lyrics: typeof parsed.lyrics === 'string' ? parsed.lyrics.slice(0, 8000) : rawLyrics,
        lyricist: typeof parsed.lyricist === 'string' ? parsed.lyricist.slice(0, 100) : artistDefault,
        composer: typeof parsed.composer === 'string' ? parsed.composer.slice(0, 100) : artistDefault,
        arranger: typeof parsed.arranger === 'string' ? parsed.arranger.slice(0, 100) : '',
      });
    } catch (error) {
      const friendly = getFriendlyGeminiError(error);
      console.error('smart-analyze error:', error);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // Bulk AI Smart Track & Cover Matcher + Bilingual Tagger
  app.post('/api/smart-analyze-batch', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'کلید هوش مصنوعی در سرور تنظیم نشده است. بخش Settings > Secrets را بررسی کنید.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      artistDefault?: string;
      coverFileNames?: string[];
      items?: Array<{
        id?: string;
        fileName?: string;
        id3Title?: string;
        id3Artist?: string;
        id3Album?: string;
        id3Genre?: string;
        id3Year?: string;
        duration?: string;
        matchedCoverName?: string;
      }>;
    };

    const artistDefault = String(body.artistDefault ?? 'جواد آبادیان').slice(0, 100);
    const coverFileNames = Array.isArray(body.coverFileNames)
      ? body.coverFileNames.slice(0, 60).map((n) => String(n).slice(0, 140))
      : [];
    const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];

    if (items.length === 0) {
      res.status(400).json({ error: 'هیچ فایلی برای تحلیل گروهی ارسال نشده است.' });
      return;
    }

    const sanitizedItems = items.map((item, idx) => ({
      id: String(item.id ?? `item_${idx}`).slice(0, 80),
      fileName: String(item.fileName ?? '').slice(0, 180),
      id3Title: String(item.id3Title ?? '').slice(0, 160),
      id3Artist: String(item.id3Artist ?? artistDefault).slice(0, 100),
      id3Album: String(item.id3Album ?? '').slice(0, 120),
      id3Genre: String(item.id3Genre ?? '').slice(0, 80),
      id3Year: String(item.id3Year ?? '').slice(0, 12),
      duration: String(item.duration ?? '').slice(0, 12),
      matchedCoverName: String(item.matchedCoverName ?? '').slice(0, 140),
    }));

    const prompt = [
      `تو متخصص حرفه‌ای آرشیو موسیقی و سئو گوگل برای خواننده ایرانی «${artistDefault} / Javad Abadian» هستی.`,
      'لیست زیر مجموعه‌ای از آهنگ‌های آپلودشده به‌صورت گروهی است.',
      'همچنین لیست تمام فایل‌های کاور موجود را می‌بینی. برای هر آهنگ:',
      '1. نام تمیز فارسی (title) و نام تمیز انگلیسی/فینگلیش استاندارد (titleEn) تولید کن (مثلاً "شب باران" و "Shab-e Baran").',
      '2. سبک فارسی (genre)، دسته‌بندی (single / album / live) و سال شمسی (releaseYear، پیش‌فرض 1405) را هوشمند تشخیص بده.',
      '3. توضیحات کوتاه سئو (description)، عنوان گوگل (seoTitle)، توضیحات متا گوگل (seoDescription) و ۶ تا ۱۰ تگ ترکیبی فارسی و انگلیسی (tags شامل نام فارسی و انگلیسی آهنگ و خواننده) بساز.',
      '4. اگر بین فایل‌های کاور موجود گزینه‌ای به نام آهنگ مرتبط است (حتی اگر یکی فارسی و دیگری فینگلیش/انگلیسی باشد، مثلاً شب_باران.mp3 و shab_baran.jpg)، نام دقیق همان فایل را در suggestedCoverFileName برگردان؛ وگرنه رشته خالی "" بگذار.',
      '',
      `فایل‌های کاور موجود: ${coverFileNames.length > 0 ? JSON.stringify(coverFileNames) : '[]'}`,
      `آهنگ‌ها: ${JSON.stringify(sanitizedItems)}`,
    ].join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              results: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    title: { type: 'string' },
                    titleEn: { type: 'string' },
                    artist: { type: 'string' },
                    category: { type: 'string', enum: ['single', 'album', 'live'] },
                    genre: { type: 'string' },
                    releaseYear: { type: 'number' },
                    description: { type: 'string' },
                    seoTitle: { type: 'string' },
                    seoDescription: { type: 'string' },
                    tags: { type: 'array', items: { type: 'string' } },
                    suggestedCoverFileName: { type: 'string' },
                  },
                  required: [
                    'id',
                    'title',
                    'titleEn',
                    'artist',
                    'category',
                    'genre',
                    'releaseYear',
                    'description',
                    'seoTitle',
                    'seoDescription',
                    'tags',
                    'suggestedCoverFileName',
                  ],
                },
              },
            },
            required: ['results'],
          },
        },
      });

      const parsed = parseJsonSafe(interaction.output_text);
      const rawResults = Array.isArray(parsed?.results) ? parsed.results : [];
      const results = rawResults
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          id: typeof r.id === 'string' ? r.id : '',
          title: typeof r.title === 'string' ? r.title.slice(0, 120) : '',
          titleEn: typeof r.titleEn === 'string' ? r.titleEn.slice(0, 120) : '',
          artist:
            typeof r.artist === 'string' && r.artist.trim()
              ? r.artist.slice(0, 100)
              : artistDefault,
          category: r.category === 'album' || r.category === 'live' ? r.category : 'single',
          genre:
            typeof r.genre === 'string' && r.genre.trim() ? r.genre.slice(0, 40) : 'پاپ احساسی',
          releaseYear:
            typeof r.releaseYear === 'number' && r.releaseYear >= 1300 && r.releaseYear <= 2100
              ? Math.round(r.releaseYear)
              : 1405,
          description: typeof r.description === 'string' ? r.description.slice(0, 1000) : '',
          seoTitle: typeof r.seoTitle === 'string' ? r.seoTitle.slice(0, 120) : '',
          seoDescription: typeof r.seoDescription === 'string' ? r.seoDescription.slice(0, 220) : '',
          tags: Array.isArray(r.tags)
            ? r.tags
                .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
                .map((t) => t.trim().slice(0, 40))
                .slice(0, 12)
            : [],
          suggestedCoverFileName:
            typeof r.suggestedCoverFileName === 'string' ? r.suggestedCoverFileName : '',
        }));

      res.json({ results });
    } catch (error) {
      const friendly = getFriendlyGeminiError(error);
      console.error('smart-analyze-batch error:', error);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // AI Audio Lyrics Transcription (gemini-3.5-transcribe on v1beta)
  app.post('/api/transcribe-lyrics', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'کلید هوش مصنوعی در سرور تنظیم نشده است. بخش Settings > Secrets را بررسی کنید.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      audioBase64?: string;
      mimeType?: string;
    };

    const allowedAudio = ['audio/mp3', 'audio/mpeg', 'audio/wav', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a', 'audio/flac'];
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : 'audio/mp3';
    const normalizedMime = rawMime === 'audio/mpeg' ? 'audio/mp3' : rawMime === 'audio/m4a' ? 'audio/mp4' : rawMime;

    if (!body.audioBase64 || typeof body.audioBase64 !== 'string') {
      res.status(400).json({ error: 'فایل صوتی ارسال نشده است.' });
      return;
    }

    if (body.audioBase64.length > 14_000_000) {
      res.status(413).json({
        error: 'حجم فایل صوتی برای پیاده‌سازی خودکار زیاد است (حداکثر حدود ۱۰ مگابایت).',
      });
      return;
    }

    if (!allowedAudio.includes(rawMime)) {
      res.status(400).json({ error: 'فرمت فایل صوتی پشتیبانی نمی‌شود.' });
      return;
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: body.audioBase64,
            mime_type: normalizedMime,
          },
          {
            type: 'text',
            text: 'این آهنگ را به زبان فارسی با دقت پیاده‌سازی کن و به صورت مصرع‌های مرتب و خوانا (متن ترانه) بنویس. بدون هیچ توضیح اضافی فقط متن ترانه را برگردان.',
          },
        ],
        store: false,
      });

      const text = (interaction.output_text ?? '').trim();
      if (!text) {
        res.status(502).json({ error: 'متن قابل تشخیصی از فایل صوتی استخراج نشد.' });
        return;
      }

      res.json({ lyrics: text.slice(0, 8000) });
    } catch (error) {
      const friendly = getFriendlyGeminiError(error);
      console.error('transcribe-lyrics error:', error);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
