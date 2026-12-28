import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OWNER_ADMIN_EMAIL = 'paulmwaura254@gmail.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf8'),
) as FirebaseAppletConfig;

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: FIREBASE_PROJECT_ID });
const adminAuth = getAuth(adminApp);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

interface AuthenticatedRequest extends Request {
  adminEmail?: string;
  decodedToken?: DecodedIdToken;
}

const uploadsDir = path.resolve(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const UPLOAD_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const SAFE_UPLOAD_NAME_RE = /^[a-f0-9-]+\.(png|jpg|webp|gif)$/i;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function verifyImageMagicBytes(buffer: Buffer, mime: string): boolean {
  if (buffer.length < 12) return false;
  if (mime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/gif') {
    const header = buffer.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Verifies the caller's Firebase ID token and checks Firestore admin membership
 * using the caller's own Bearer token (runs under Firestore security rules with zero IAM).
 */
async function isAuthorizedAdminViaRest(
  emailLower: string,
  bearerToken: string,
): Promise<boolean> {
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
    `/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}` +
    `/documents/admins/${encodeURIComponent(emailLower)}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  return res.ok;
}

async function requireFirebaseAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email || decoded.email_verified !== true) {
      res.status(403).json({ error: 'A verified email address is required.' });
      return;
    }

    const emailLower = decoded.email.trim().toLowerCase();
    if (emailLower !== OWNER_ADMIN_EMAIL) {
      const allowed = await isAuthorizedAdminViaRest(emailLower, token);
      if (!allowed) {
        res.status(403).json({ error: 'Admin access required.' });
        return;
      }
    }

    req.adminEmail = emailLower;
    req.decodedToken = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

const defaultJsonParser = express.json({ limit: '8mb' });
const pdfJsonParser = express.json({ limit: '16mb' });

app.use((req, res, next) => {
  if (req.path === '/api/admin/import-pdf') {
    pdfJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

// Security headers suitable for preview iframe embedding
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// ==================== PUBLIC UPLOADS SERVING ====================

app.get('/api/uploads/:filename', (req, res) => {
  const filename = req.params.filename || '';
  if (!SAFE_UPLOAD_NAME_RE.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }

  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }

  const ext = path.extname(filename).slice(1).toLowerCase();
  const contentType = EXT_TO_MIME[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

const SAFE_MEDIA_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

app.get('/api/media/:id', async (req, res) => {
  const mediaId = req.params.id || '';
  if (!SAFE_MEDIA_ID_RE.test(mediaId)) {
    res.status(400).json({ error: 'Invalid media ID.' });
    return;
  }

  const docUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
    `/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}` +
    `/documents/media/${encodeURIComponent(mediaId)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const fsRes = await fetch(docUrl, { signal: controller.signal });
    if (fsRes.status === 404) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    if (!fsRes.ok) {
      res.status(502).json({ error: 'Unable to load image right now.' });
      return;
    }

    const docData = (await fsRes.json()) as {
      fields?: {
        mimeType?: { stringValue?: string };
        dataUrl?: { stringValue?: string };
      };
    };
    const mimeType = docData.fields?.mimeType?.stringValue || '';
    const dataUrl = docData.fields?.dataUrl?.stringValue || '';

    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
      dataUrl,
    );
    if (!match || (mimeType && match[1] !== mimeType)) {
      res.status(404).json({ error: 'Image data invalid.' });
      return;
    }

    const resolvedMime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length < 12 || !verifyImageMagicBytes(buffer, resolvedMime)) {
      res.status(404).json({ error: 'Image format mismatch.' });
      return;
    }

    res.setHeader('Content-Type', resolvedMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch {
    res.status(502).json({ error: 'Unable to reach media storage.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/coa/:id', async (req, res) => {
  const coaId = req.params.id || '';
  if (!SAFE_MEDIA_ID_RE.test(coaId)) {
    res.status(400).json({ error: 'Invalid certificate ID.' });
    return;
  }

  const baseDocsUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
    `/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const metaRes = await fetch(`${baseDocsUrl}/coas/${encodeURIComponent(coaId)}`, {
      signal: controller.signal,
    });
    if (metaRes.status === 404) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    if (!metaRes.ok) {
      res.status(502).json({ error: 'Unable to load certificate right now.' });
      return;
    }

    const metaJson = (await metaRes.json()) as {
      fields?: {
        mimeType?: { stringValue?: string };
        fileName?: { stringValue?: string };
        chunkCount?: { integerValue?: string | number };
      };
    };

    const mimeType = metaJson.fields?.mimeType?.stringValue || '';
    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedMimes.includes(mimeType)) {
      res.status(404).json({ error: 'Unsupported certificate format.' });
      return;
    }

    const chunkCount = Number(metaJson.fields?.chunkCount?.integerValue || 0);
    if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > 10) {
      res.status(404).json({ error: 'Invalid certificate storage metadata.' });
      return;
    }

    const chunkPromises = Array.from({ length: chunkCount }, async (_unused, idx) => {
      const chunkId = `${coaId}_${idx}`;
      const chunkRes = await fetch(
        `${baseDocsUrl}/coa_chunks/${encodeURIComponent(chunkId)}`,
        { signal: controller.signal },
      );
      if (!chunkRes.ok) {
        throw new Error(`Missing chunk ${idx}`);
      }
      const chunkJson = (await chunkRes.json()) as {
        fields?: { data?: { stringValue?: string } };
      };
      const part = chunkJson.fields?.data?.stringValue || '';
      if (!part || !/^[A-Za-z0-9+/=]+$/.test(part)) {
        throw new Error(`Invalid chunk ${idx}`);
      }
      return part;
    });

    const parts = await Promise.all(chunkPromises);
    const buffer = Buffer.from(parts.join(''), 'base64');
    if (buffer.length < 12) {
      res.status(404).json({ error: 'Certificate file is incomplete.' });
      return;
    }

    const validBytes =
      mimeType === 'application/pdf'
        ? verifyPdfMagicBytes(buffer)
        : verifyImageMagicBytes(buffer, mimeType);
    if (!validBytes) {
      res.status(404).json({ error: 'Certificate file format mismatch.' });
      return;
    }

    const rawFileName = metaJson.fields?.fileName?.stringValue || 'certificate';
    const safeDownloadName = rawFileName
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 100) || 'certificate';
    const isDownload = req.query.download === '1' || req.query.download === 'true';

    res.setHeader('Content-Type', mimeType);
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeDownloadName}"`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch {
    res.status(502).json({ error: 'Unable to reach certificate storage.' });
  } finally {
    clearTimeout(timeout);
  }
});

// ==================== PROTECTED ADMIN MEDIA ROUTES ====================

app.post('/api/admin/uploads', requireFirebaseAdmin, (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({
      error: 'Upload a valid PNG, JPEG, WebP, or GIF image file.',
    });
    return;
  }

  const mime = match[1];
  const base64Body = match[2];
  const buffer = Buffer.from(base64Body, 'base64');

  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    res.status(400).json({ error: 'Image file must be 4 MB or smaller.' });
    return;
  }

  if (!verifyImageMagicBytes(buffer, mime)) {
    res.status(400).json({ error: 'Image content does not match the selected file type.' });
    return;
  }

  const ext = UPLOAD_MIME_EXT[mime];
  const filename = `${crypto.randomUUID()}.${ext}`;
  const resolved = path.resolve(uploadsDir, filename);

  if (!resolved.startsWith(uploadsDir + path.sep)) {
    res.status(400).json({ error: 'Invalid upload destination.' });
    return;
  }

  try {
    fs.writeFileSync(resolved, buffer);
    res.status(201).json({
      url: `/api/uploads/${filename}`,
      filename,
    });
  } catch {
    res.status(500).json({ error: 'Unable to save uploaded image.' });
  }
});

app.delete('/api/admin/uploads/:filename', requireFirebaseAdmin, (req, res) => {
  const filename = req.params.filename || '';
  if (!SAFE_UPLOAD_NAME_RE.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }

  const resolved = path.resolve(uploadsDir, filename);
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }

  try {
    fs.unlinkSync(resolved);
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Unable to delete image.' });
  }
});

app.get('/api/admin/assets', requireFirebaseAdmin, (_req, res) => {
  try {
    const assets: Array<{
      url: string;
      label: string;
      source: 'studio' | 'upload';
      filename?: string;
    }> = [];

    const studioDir = path.resolve(__dirname, 'src', 'assets', 'images');
    const studioLabels: Record<string, string> = {
      hero_shake_trio: 'Hero Trio',
      banner_lab_quality: 'Lab Banner',
      shake_double_chocolate: 'Double Chocolate',
      shake_vanilla_bean: 'Vanilla Bean',
      shake_salted_caramel: 'Salted Caramel',
      shake_iced_mocha: 'Iced Mocha',
    };

    if (fs.existsSync(studioDir)) {
      const files = fs.readdirSync(studioDir).filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
      for (const file of files.sort()) {
        const key = Object.keys(studioLabels).find((prefix) => file.startsWith(prefix));
        assets.push({
          url: `/src/assets/images/${file}`,
          label: key ? studioLabels[key] : file.replace(/\.[^.]+$/, ''),
          source: 'studio',
        });
      }
    }

    if (fs.existsSync(uploadsDir)) {
      const uploads = fs
        .readdirSync(uploadsDir)
        .filter((f) => SAFE_UPLOAD_NAME_RE.test(f))
        .map((filename) => {
          const stat = fs.statSync(path.join(uploadsDir, filename));
          return { filename, mtimeMs: stat.mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (let i = 0; i < uploads.length; i += 1) {
        assets.push({
          url: `/api/uploads/${uploads[i].filename}`,
          label: `Upload ${i + 1}`,
          source: 'upload',
          filename: uploads[i].filename,
        });
      }
    }

    res.json(assets);
  } catch {
    res.status(500).json({ error: 'Unable to list media assets.' });
  }
});

// ==================== GEMINI AI HELPERS (PDF IMPORT & IMAGE SOURCING) ====================

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const CAP_COLOR_PALETTE = [
  '#143d66',
  '#2d5a43',
  '#3b2c25',
  '#5e3e1c',
  '#4338ca',
  '#0f766e',
  '#7c2d12',
  '#1e293b',
];

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiApiError(err: unknown, fallback: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'The AI service key is missing or unauthorized. Check GEMINI_API_KEY in your environment settings.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'AI rate limit reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: 'The configured AI model is temporarily unavailable.',
    };
  }
  return { status: 502, message: fallback };
}

function verifyPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '0.0.0.0') return true;
  // Block RFC1918, loopback, link-local, and cloud metadata IPv4 ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  return false;
}

function sanitizePublicWebUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/[),.;>'"]+$/g, '');
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isBlockedHostname(parsed.hostname)) return null;
    return parsed.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function looksLikeDirectImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.toLowerCase();
    if (/\.(jpe?g|png|webp|avif|gif)$/i.test(pathname)) return true;
    const host = parsed.hostname.toLowerCase();
    if (
      /(images\.|img\.|cdn\.|media\.|static\.|assets\.|i\.imgur|cloudinary|shopify|m\.media-amazon|i5\.walmartimages)/i.test(
        host,
      )
    ) {
      return !/\/(login|signin|account|cart|checkout|search)/i.test(pathname);
    }
    return false;
  } catch {
    return false;
  }
}

function deriveLabel(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'PRODUCT';
  const joined =
    words[0].length >= 4
      ? words[0]
      : words.slice(0, 2).join(' ');
  return joined.toUpperCase().slice(0, 12);
}

app.post('/api/admin/import-pdf', requireFirebaseAdmin, async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'PDF extraction requires GEMINI_API_KEY to be set in your server environment variables.',
    });
    return;
  }

  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
  const match = /^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({ error: 'Please upload a valid PDF file.' });
    return;
  }

  const base64Body = match[1].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_PDF_BYTES) {
    res.status(400).json({ error: 'PDF file must be 10 MB or smaller.' });
    return;
  }

  if (!verifyPdfMagicBytes(buffer)) {
    res.status(400).json({ error: 'The selected file is not a valid PDF document.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a precise catalog extraction engine. Extract every sellable product from the uploaded price list PDF. Skip headers, footers, terms, bank details, and duplicate summary rows. If a product has a price range, use the lowest/starting numeric price and include the range in sub. Use clean concise text with no markdown.',
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: base64Body,
        },
        {
          type: 'text',
          text:
            'Extract all products from this price list PDF as a JSON array. For each product return: name (clean product title, max 80 chars), badge (short highlight such as category, size, weight, or key attribute, max 40 chars), sub (concise description or pack/variant info, max 80 chars), label (short uppercase code or keyword, max 12 chars), price (positive numeric unit price without currency symbol), stock (integer stock quantity if listed, otherwise 25).',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              badge: { type: 'string' },
              sub: { type: 'string' },
              label: { type: 'string' },
              price: { type: 'number' },
              stock: { type: 'integer' },
            },
            required: ['name', 'price'],
          },
        },
      },
    });

    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      res.json({ products: [] });
      return;
    }

    const cleanedJson = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleanedJson);
    } catch {
      res.status(502).json({
        error: 'Could not read structured products from that PDF. Try a clearer price list.',
      });
      return;
    }

    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).products)
        ? ((parsed as Record<string, unknown>).products as unknown[])
        : [];

    const products = rows
      .slice(0, 120)
      .map((item, idx) => {
        const obj =
          item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
        const rawPrice = Number(obj.price);
        if (!name || !Number.isFinite(rawPrice) || rawPrice <= 0 || rawPrice > 10000) {
          return null;
        }
        const badge =
          typeof obj.badge === 'string' && obj.badge.trim()
            ? obj.badge.trim().slice(0, 40)
            : 'Featured';
        const sub =
          typeof obj.sub === 'string' && obj.sub.trim()
            ? obj.sub.trim().slice(0, 80)
            : 'Imported from price list';
        const label =
          typeof obj.label === 'string' && obj.label.trim()
            ? obj.label.trim().toUpperCase().slice(0, 12)
            : deriveLabel(name);
        const rawStock = Number(obj.stock);
        const stock =
          Number.isFinite(rawStock) && rawStock >= 0 && rawStock <= 100000
            ? Math.round(rawStock)
            : 25;
        return {
          name,
          badge,
          sub,
          label,
          price: Number(rawPrice.toFixed(2)),
          stock,
          cap_color: CAP_COLOR_PALETTE[idx % CAP_COLOR_PALETTE.length],
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    res.json({ products });
  } catch (err) {
    console.error('PDF import error:', err);
    const formatted = formatGeminiApiError(
      err,
      'Unable to extract products from this PDF right now.',
    );
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/admin/source-image', requireFirebaseAdmin, async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'Online image sourcing requires GEMINI_API_KEY to be set in your server environment variables.',
    });
    return;
  }

  const productName =
    typeof req.body?.productName === 'string' ? req.body.productName.trim().slice(0, 100) : '';
  const context =
    typeof req.body?.context === 'string' ? req.body.context.trim().slice(0, 160) : '';

  if (!productName) {
    res.status(400).json({ error: 'Product name is required.' });
    return;
  }

  try {
    const queryLabel = context ? `${productName} ${context}` : productName;
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      tools: [{ type: 'google_search' }],
      store: false,
      input:
        `Search the web for direct public HTTPS product photograph URLs for: "${queryLabel}". ` +
        'Return up to 4 candidate direct image URLs (ending in .jpg, .jpeg, .png, or .webp from official product pages, retailers, or CDNs — not webpage URLs, search pages, or base64 data). ' +
        'Respond ONLY with a JSON array of objects shaped like: [{"url":"https://...","title":"Source or product title","sourceUrl":"https://..."}]. ' +
        'Only include URLs you actually found in search results.',
    });

    // Extract grounded web citation URLs from model_output annotations
    const sourcesByUrl = new Map<string, { url: string; title?: string }>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                const safeSource = sanitizePublicWebUrl(ann.url);
                if (safeSource && !sourcesByUrl.has(safeSource)) {
                  sourcesByUrl.set(safeSource, {
                    url: safeSource,
                    title: typeof ann.title === 'string' ? ann.title.slice(0, 120) : undefined,
                  });
                }
              }
            }
          }
        }
      }
    }

    const rawText = (interaction.output_text || '').trim();
    const candidatesByUrl = new Map<
      string,
      { url: string; title?: string; sourceUrl?: string }
    >();

    // First try parsing JSON array from output_text (fenced or inline)
    const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
    const jsonCandidate = fencedMatch ? fencedMatch[1].trim() : rawText;
    const arrayStart = jsonCandidate.indexOf('[');
    const arrayEnd = jsonCandidate.lastIndexOf(']');
    if (arrayStart !== -1 && arrayEnd > arrayStart) {
      try {
        const parsed = JSON.parse(jsonCandidate.slice(arrayStart, arrayEnd + 1)) as unknown;
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (!entry || typeof entry !== 'object') continue;
            const obj = entry as Record<string, unknown>;
            const safeImg = sanitizePublicWebUrl(obj.url);
            if (!safeImg) continue;
            const safeSrc = sanitizePublicWebUrl(obj.sourceUrl) || undefined;
            if (safeSrc && !sourcesByUrl.has(safeSrc)) {
              sourcesByUrl.set(safeSrc, {
                url: safeSrc,
                title: typeof obj.title === 'string' ? obj.title.slice(0, 120) : undefined,
              });
            }
            if (!candidatesByUrl.has(safeImg)) {
              candidatesByUrl.set(safeImg, {
                url: safeImg,
                title: typeof obj.title === 'string' ? obj.title.slice(0, 120) : undefined,
                sourceUrl: safeSrc,
              });
            }
          }
        }
      } catch {
        // Fall through to URL regex extraction below
      }
    }

    // Fallback: extract any direct image URLs explicitly present in output_text
    if (candidatesByUrl.size === 0 && rawText) {
      const urlMatches = rawText.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [];
      for (const found of urlMatches) {
        const safeImg = sanitizePublicWebUrl(found);
        if (safeImg && looksLikeDirectImageUrl(safeImg) && !candidatesByUrl.has(safeImg)) {
          candidatesByUrl.set(safeImg, { url: safeImg });
        }
      }
    }

    // Prefer URLs that explicitly look like direct images first
    const candidates = Array.from(candidatesByUrl.values())
      .sort((a, b) => Number(looksLikeDirectImageUrl(b.url)) - Number(looksLikeDirectImageUrl(a.url)))
      .slice(0, 6);

    const sources = Array.from(sourcesByUrl.values()).slice(0, 6);

    res.json({
      imageUrl: candidates[0]?.url || null,
      candidates,
      sources,
    });
  } catch (err) {
    console.error('Image sourcing error:', err);
    const formatted = formatGeminiApiError(
      err,
      'Unable to search for product images online right now.',
    );
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ==================== DYNAMIC MULTI-REP TELEGRAM ROUTING ====================

interface ServerSalesRep {
  id: string;
  name: string;
  chatId: string;
  active: boolean;
}

type ServerRoutingMode = 'customer_choice' | 'round_robin' | 'broadcast';

const recentTelegramOrderIds = new Map<string, number>();
let telegramRoundRobinCursor = 0;

function cleanupRecentTelegramOrders() {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, ts] of recentTelegramOrderIds.entries()) {
    if (ts < cutoff) recentTelegramOrderIds.delete(key);
  }
}

function isValidChatId(raw: string): boolean {
  const trimmed = raw.trim();
  return /^-?\d{5,20}$/.test(trimmed) || /^@[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(trimmed);
}

interface FirestoreFieldValue {
  stringValue?: string;
  booleanValue?: boolean;
  mapValue?: { fields?: Record<string, FirestoreFieldValue> };
  arrayValue?: { values?: FirestoreFieldValue[] };
}

/**
 * Reads sales reps and routing mode directly from the publicly readable
 * settings/storefront document so callers can never inject arbitrary chat_ids.
 */
async function loadTelegramRoutingFromStorefront(): Promise<{
  mode: ServerRoutingMode;
  reps: ServerSalesRep[];
}> {
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}` +
    `/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}` +
    `/documents/settings/storefront`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { mode: 'customer_choice', reps: [] };
    const doc = (await res.json()) as {
      fields?: {
        content?: FirestoreFieldValue;
      };
    };
    const contentFields = doc.fields?.content?.mapValue?.fields || {};
    const rawMode = contentFields.telegram_routing_mode?.stringValue;
    const mode: ServerRoutingMode =
      rawMode === 'round_robin' || rawMode === 'broadcast'
        ? rawMode
        : 'customer_choice';

    const rawValues = contentFields.telegram_sales_reps?.arrayValue?.values || [];
    const reps: ServerSalesRep[] = [];
    for (const val of rawValues.slice(0, 25)) {
      const f = val.mapValue?.fields;
      if (!f) continue;
      const id = (f.id?.stringValue || '').trim().slice(0, 48);
      const name = (f.name?.stringValue || '').trim().slice(0, 60);
      const chatId = (f.chat_id?.stringValue || '').trim();
      const active = f.active?.booleanValue !== false;
      const connected = f.telegram_connected?.booleanValue !== false;
      if (!id || !chatId || !connected || !isValidChatId(chatId)) continue;
      reps.push({
        id,
        name: name || id,
        chatId,
        active,
      });
    }
    return { mode, reps };
  } catch {
    return { mode: 'customer_choice', reps: [] };
  } finally {
    clearTimeout(timeout);
  }
}

// ==================== AUTOMATED TELEGRAM ONBOARDING (WEBHOOK + SYNC) ====================

interface PendingInviteClaim {
  tokenHash: string;
  chatId: string;
  username: string;
  firstName: string;
  receivedAt: string;
  welcomeSent: boolean;
}

const claimedTelegramTokens = new Map<string, PendingInviteClaim>();
const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
const CLAIM_RETENTION_MS = 72 * 60 * 60 * 1000;
let cachedBotInfo: { username: string; firstName: string; fetchedAt: number } | null = null;

function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getTelegramWebhookSecret(botToken: string): string {
  const configured = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  return crypto
    .createHmac('sha256', botToken)
    .update('rushmoda-telegram-webhook-v1')
    .digest('hex');
}

function timingSafeEqualsString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function cleanupOldClaims() {
  const cutoff = Date.now() - CLAIM_RETENTION_MS;
  for (const [key, claim] of claimedTelegramTokens.entries()) {
    if (Date.parse(claim.receivedAt) < cutoff) {
      claimedTelegramTokens.delete(key);
    }
  }
}

async function fetchTelegramBotInfo(
  botToken: string,
): Promise<{ username: string; firstName: string } | null> {
  if (cachedBotInfo && Date.now() - cachedBotInfo.fetchedAt < 5 * 60 * 1000) {
    return { username: cachedBotInfo.username, firstName: cachedBotInfo.firstName };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`,
      { signal: controller.signal },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
    };
    if (!data.ok || !data.result?.username) return null;
    cachedBotInfo = {
      username: data.result.username,
      firstName: data.result.first_name || data.result.username,
      fetchedAt: Date.now(),
    };
    return { username: cachedBotInfo.username, firstName: cachedBotInfo.firstName };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

type TelegramWebhookHealth = 'active' | 'pending' | 'error';

interface TelegramWebhookInfo {
  ok: boolean;
  url: string;
  hasCustomCertificate: boolean;
  pendingUpdateCount: number;
  maxConnections: number | null;
  allowedUpdates: string[];
  lastErrorDate: string | null;
  lastErrorMessage: string | null;
}

function classifyTelegramWebhook(info: TelegramWebhookInfo): TelegramWebhookHealth {
  if (!info.ok || Boolean(info.lastErrorMessage)) {
    return 'error';
  }
  if (!info.url || info.pendingUpdateCount > 0) {
    return 'pending';
  }
  return 'active';
}

async function fetchTelegramWebhookInfo(botToken: string): Promise<TelegramWebhookInfo> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getWebhookInfo`,
      { signal: controller.signal },
    );
    if (!res.ok) {
      return {
        ok: false,
        url: '',
        hasCustomCertificate: false,
        pendingUpdateCount: 0,
        maxConnections: null,
        allowedUpdates: [],
        lastErrorDate: null,
        lastErrorMessage: `Telegram returned HTTP ${res.status} while checking webhook status.`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      description?: string;
      result?: {
        url?: string;
        has_custom_certificate?: boolean;
        pending_update_count?: number;
        max_connections?: number;
        allowed_updates?: string[];
        last_error_date?: number;
        last_error_message?: string;
      };
    };
    if (!data.ok || !data.result) {
      return {
        ok: false,
        url: '',
        hasCustomCertificate: false,
        pendingUpdateCount: 0,
        maxConnections: null,
        allowedUpdates: [],
        lastErrorDate: null,
        lastErrorMessage: data.description || 'Could not read webhook info from Telegram.',
      };
    }
    const rawErrorDate = Number(data.result.last_error_date || 0);
    return {
      ok: true,
      url: data.result.url || '',
      hasCustomCertificate: Boolean(data.result.has_custom_certificate),
      pendingUpdateCount: Number(data.result.pending_update_count || 0),
      maxConnections:
        typeof data.result.max_connections === 'number'
          ? data.result.max_connections
          : null,
      allowedUpdates: Array.isArray(data.result.allowed_updates)
        ? data.result.allowed_updates.filter((u): u is string => typeof u === 'string')
        : [],
      lastErrorDate:
        rawErrorDate > 0 ? new Date(rawErrorDate * 1000).toISOString() : null,
      lastErrorMessage: data.result.last_error_message?.trim() || null,
    };
  } catch {
    return {
      ok: false,
      url: '',
      hasCustomCertificate: false,
      pendingUpdateCount: 0,
      maxConnections: null,
      allowedUpdates: [],
      lastErrorDate: null,
      lastErrorMessage: 'Unable to reach Telegram to verify webhook health.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

app.get('/api/admin/telegram/bot-info', requireFirebaseAdmin, async (_req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.json({ configured: false });
    return;
  }
  const [info, webhook] = await Promise.all([
    fetchTelegramBotInfo(botToken),
    fetchTelegramWebhookInfo(botToken),
  ]);
  if (!info) {
    res.status(502).json({
      configured: true,
      webhookStatus: 'error' as TelegramWebhookHealth,
      lastErrorMessage: 'Could not reach Telegram bot API. Double-check TELEGRAM_BOT_TOKEN.',
      error: 'Could not reach Telegram bot API. Double-check TELEGRAM_BOT_TOKEN.',
    });
    return;
  }
  const webhookStatus = classifyTelegramWebhook(webhook);
  res.json({
    configured: true,
    botUsername: info.username,
    botName: info.firstName,
    webhookUrl: webhook.url,
    webhookActive: webhookStatus === 'active',
    webhookStatus,
    hasCustomCertificate: webhook.hasCustomCertificate,
    pendingUpdateCount: webhook.pendingUpdateCount,
    maxConnections: webhook.maxConnections,
    allowedUpdates: webhook.allowedUpdates,
    lastErrorDate: webhook.lastErrorDate,
    lastErrorMessage: webhook.lastErrorMessage,
    checkedAt: new Date().toISOString(),
  });
});

app.post('/api/admin/telegram/setup-webhook', requireFirebaseAdmin, async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.status(503).json({
      error: 'Set TELEGRAM_BOT_TOKEN in your server environment variables first.',
    });
    return;
  }

  const requestedBase =
    typeof req.body?.publicBaseUrl === 'string' && req.body.publicBaseUrl.trim()
      ? req.body.publicBaseUrl.trim()
      : process.env.APP_URL?.trim() || '';

  const safeBase = sanitizePublicWebUrl(requestedBase);
  if (!safeBase || !safeBase.startsWith('https://')) {
    res.status(400).json({
      error: 'Telegram webhooks require a public HTTPS app URL (such as your Render URL).',
    });
    return;
  }

  const cleanOrigin = new URL(safeBase).origin;
  const webhookUrl = `${cleanOrigin}/api/telegram/webhook`;
  const secretToken = getTelegramWebhookSecret(botToken);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const tgRes = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/setWebhook`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: secretToken,
          allowed_updates: ['message'],
        }),
        signal: controller.signal,
      },
    );
    const data = (await tgRes.json()) as { ok?: boolean; description?: string };
    if (!tgRes.ok || !data.ok) {
      res.status(502).json({
        error: data.description || 'Telegram declined the webhook configuration.',
      });
      return;
    }
    res.json({ ok: true, webhookUrl });
  } catch {
    res.status(502).json({ error: 'Unable to reach Telegram to register webhook.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.post('/api/admin/telegram/create-invite', requireFirebaseAdmin, async (_req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.status(503).json({
      error:
        'Set TELEGRAM_BOT_TOKEN in your server environment variables to generate onboarding links.',
    });
    return;
  }

  const info = await fetchTelegramBotInfo(botToken);
  if (!info?.username) {
    res.status(502).json({
      error: 'Could not read your bot username from Telegram. Verify TELEGRAM_BOT_TOKEN.',
    });
    return;
  }

  const rawToken = `rep_${crypto.randomBytes(12).toString('base64url')}`;
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  const inviteUrl = `https://t.me/${info.username}?start=${encodeURIComponent(rawToken)}`;

  res.json({
    tokenHash,
    inviteUrl,
    expiresAt,
    botUsername: info.username,
  });
});

app.post('/api/telegram/webhook', async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.status(503).json({ ok: false });
    return;
  }

  const expectedSecret = getTelegramWebhookSecret(botToken);
  const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
  if (!receivedSecret || !timingSafeEqualsString(receivedSecret, expectedSecret)) {
    res.status(403).json({ ok: false, error: 'Unauthorized webhook request.' });
    return;
  }

  const message =
    req.body && typeof req.body === 'object'
      ? (req.body as {
          message?: {
            text?: string;
            chat?: { id?: number | string; type?: string };
            from?: { id?: number | string; username?: string; first_name?: string };
          };
        }).message
      : undefined;

  if (message?.chat?.type === 'private' && typeof message.text === 'string') {
    const startMatch = /^\/start\s+(rep_[A-Za-z0-9_-]{10,48})$/.exec(message.text.trim());
    if (startMatch) {
      cleanupOldClaims();
      const rawToken = startMatch[1];
      const tokenHash = hashInviteToken(rawToken);
      const chatId = String(message.chat.id ?? '');
      const username =
        typeof message.from?.username === 'string'
          ? message.from.username.trim().slice(0, 60)
          : '';
      const firstName =
        typeof message.from?.first_name === 'string'
          ? message.from.first_name.trim().slice(0, 60)
          : '';

      if (isValidChatId(chatId) && !claimedTelegramTokens.has(tokenHash)) {
        claimedTelegramTokens.set(tokenHash, {
          tokenHash,
          chatId,
          username,
          firstName,
          receivedAt: new Date().toISOString(),
          welcomeSent: true,
        });
        await sendTelegramMessage(
          botToken,
          chatId,
          `Welcome${firstName ? `, ${firstName}` : ''}! Your Telegram account is now linked and ready to receive sales order notifications.`,
        );
      }
    }
  }

  res.json({ ok: true });
});

app.post('/api/admin/telegram/sync-connections', requireFirebaseAdmin, async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.json({ configured: false, matched: [], conflicts: [] });
    return;
  }

  const pendingInvitesRaw = Array.isArray(req.body?.pendingInvites)
    ? req.body.pendingInvites
    : [];
  const existingChatIdsRaw =
    req.body?.existingChatIds && typeof req.body.existingChatIds === 'object'
      ? (req.body.existingChatIds as Record<string, unknown>)
      : {};
  const siteName =
    typeof req.body?.siteName === 'string' && req.body.siteName.trim()
      ? req.body.siteName.trim().slice(0, 60)
      : 'RushModa';

  const pendingByHash = new Map<
    string,
    { tokenHash: string; salespersonId: string; salespersonName: string; expiresAtMs: number }
  >();
  for (const entry of pendingInvitesRaw.slice(0, 50)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const tokenHash =
      typeof obj.tokenHash === 'string' ? obj.tokenHash.trim().toLowerCase() : '';
    const salespersonId =
      typeof obj.salespersonId === 'string' ? obj.salespersonId.trim().slice(0, 48) : '';
    const salespersonName =
      typeof obj.salespersonName === 'string' ? obj.salespersonName.trim().slice(0, 60) : '';
    const expiresAtMs =
      typeof obj.expiresAt === 'string' ? Date.parse(obj.expiresAt) : Number.NaN;
    if (!/^[a-f0-9]{64}$/.test(tokenHash) || !salespersonId) continue;
    pendingByHash.set(tokenHash, {
      tokenHash,
      salespersonId,
      salespersonName: salespersonName || 'Sales Rep',
      expiresAtMs,
    });
  }

  cleanupOldClaims();
  const webhook = await fetchTelegramWebhookInfo(botToken);
  const webhookActive = Boolean(webhook.url);

  // If no webhook is registered yet (e.g. local/preview), automatically read getUpdates
  // so invite links still work immediately without waiting for webhook setup.
  if (!webhookActive && pendingByHash.size > 0) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const updatesRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getUpdates?allowed_updates=%5B%22message%22%5D&limit=100`,
        { signal: controller.signal },
      );
      if (updatesRes.ok) {
        const data = (await updatesRes.json()) as {
          ok?: boolean;
          result?: Array<{
            message?: {
              text?: string;
              date?: number;
              chat?: { id?: number | string; type?: string };
              from?: { username?: string; first_name?: string };
            };
          }>;
        };
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            const msg = upd.message;
            if (msg?.chat?.type !== 'private' || typeof msg.text !== 'string') continue;
            const m = /^\/start\s+(rep_[A-Za-z0-9_-]{10,48})$/.exec(msg.text.trim());
            if (!m) continue;
            const tokenHash = hashInviteToken(m[1]);
            const chatId = String(msg.chat.id ?? '');
            if (!isValidChatId(chatId) || claimedTelegramTokens.has(tokenHash)) continue;
            const receivedAt = msg.date
              ? new Date(msg.date * 1000).toISOString()
              : new Date().toISOString();
            claimedTelegramTokens.set(tokenHash, {
              tokenHash,
              chatId,
              username:
                typeof msg.from?.username === 'string'
                  ? msg.from.username.trim().slice(0, 60)
                  : '',
              firstName:
                typeof msg.from?.first_name === 'string'
                  ? msg.from.first_name.trim().slice(0, 60)
                  : '',
              receivedAt,
              welcomeSent: false,
            });
          }
        }
      }
    } catch {
      // Non-fatal: webhook claims still apply
    } finally {
      clearTimeout(timeout);
    }
  }

  // Build map of chat_id -> salespersonId currently assigned
  const chatOwner = new Map<string, string>();
  for (const [repId, chatIdVal] of Object.entries(existingChatIdsRaw)) {
    if (typeof chatIdVal === 'string' && chatIdVal.trim()) {
      chatOwner.set(chatIdVal.trim(), repId);
    }
  }

  const matched: Array<{
    salespersonId: string;
    tokenHash: string;
    chatId: string;
    username: string;
    firstName: string;
    connectedAt: string;
  }> = [];
  const conflicts: Array<{ salespersonId: string; message: string }> = [];

  for (const [tokenHash, invite] of pendingByHash.entries()) {
    const claim = claimedTelegramTokens.get(tokenHash);
    if (!claim) continue;

    // Enforce expiration
    if (Number.isFinite(invite.expiresAtMs) && Date.now() > invite.expiresAtMs) {
      claimedTelegramTokens.delete(tokenHash);
      conflicts.push({
        salespersonId: invite.salespersonId,
        message: `Invite link for ${invite.salespersonName} expired. Generate a new invite link.`,
      });
      continue;
    }

    // Enforce one salesperson per Telegram account
    const existingOwnerId = chatOwner.get(claim.chatId);
    if (existingOwnerId && existingOwnerId !== invite.salespersonId) {
      conflicts.push({
        salespersonId: invite.salespersonId,
        message: `Telegram account ${claim.username ? `@${claim.username}` : claim.chatId} is already linked to another salesperson.`,
      });
      continue;
    }

    chatOwner.set(claim.chatId, invite.salespersonId);
    matched.push({
      salespersonId: invite.salespersonId,
      tokenHash,
      chatId: claim.chatId,
      username: claim.username,
      firstName: claim.firstName,
      connectedAt: claim.receivedAt,
    });

    if (!claim.welcomeSent) {
      claim.welcomeSent = true;
      void sendTelegramMessage(
        botToken,
        claim.chatId,
        `${siteName} — Welcome, ${invite.salespersonName}! Your Telegram account is now connected and ready to receive assigned orders.`,
      );
    }
    claimedTelegramTokens.delete(tokenHash);
  }

  res.json({
    configured: true,
    webhookActive,
    matched,
    conflicts,
  });
});

function buildPlainOrderText(
  body: Record<string, unknown>,
  assignedRepName?: string,
): { ok: true; text: string; orderId: string; orderNumber: string; customerPhone: string; totalAmount: number } | { ok: false; error: string } {
  const siteName =
    typeof body.siteName === 'string' && body.siteName.trim()
      ? body.siteName.trim().slice(0, 60)
      : 'RushModa';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim().slice(0, 128) : '';
  const orderNumber =
    typeof body.orderNumber === 'string' ? body.orderNumber.trim().slice(0, 32) : '';
  const status =
    typeof body.status === 'string' && body.status.trim()
      ? body.status.trim().slice(0, 32)
      : 'Pending';
  const createdAt =
    typeof body.createdAt === 'string' ? body.createdAt.trim().slice(0, 64) : '';
  const customerName =
    typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : '';
  const customerEmail =
    typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 160) : '';
  const customerPhone =
    typeof body.customerPhone === 'string' ? body.customerPhone.trim().slice(0, 40) : '';
  const shippingAddress =
    typeof body.shippingAddress === 'string' ? body.shippingAddress.trim().slice(0, 260) : '';
  const totalAmount = Number(body.totalAmount);
  const rawItems = Array.isArray(body.items) ? body.items : [];

  if (
    !orderNumber ||
    !customerName ||
    !customerEmail ||
    !customerPhone ||
    !shippingAddress ||
    !Number.isFinite(totalAmount) ||
    totalAmount <= 0 ||
    totalAmount > 100000 ||
    rawItems.length === 0 ||
    rawItems.length > 40
  ) {
    return { ok: false, error: 'Invalid order details.' };
  }

  const parsedDate = createdAt ? new Date(createdAt) : new Date();
  const formattedDate = Number.isNaN(parsedDate.getTime())
    ? new Date().toLocaleString()
    : parsedDate.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  const itemLines = rawItems
    .map((entry) => {
      const it =
        entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      const name =
        typeof it.productName === 'string' ? it.productName.trim().slice(0, 80) : '';
      const qty = Math.max(1, Math.min(500, Math.round(Number(it.quantity) || 0)));
      const unit = Number(it.unitPrice);
      if (!name || !Number.isFinite(unit) || unit < 0) return null;
      return `- ${qty}x ${name} ($${unit.toFixed(2)}) = $${(qty * unit).toFixed(2)}`;
    })
    .filter((line): line is string => line !== null);

  if (itemLines.length === 0) {
    return { ok: false, error: 'Order has no valid items.' };
  }

  const headerLines = [
    `${siteName} — Order #${orderNumber}`,
    `Status: ${status}`,
    `Placed: ${formattedDate}`,
  ];
  if (assignedRepName?.trim()) {
    headerLines.push(`Sales Rep: ${assignedRepName.trim()}`);
  }

  const text = [
    ...headerLines,
    '',
    'Customer Details:',
    `Name: ${customerName}`,
    `Email: ${customerEmail}`,
    `Phone: ${customerPhone}`,
    `Address: ${shippingAddress}`,
    '',
    'Ordered Items:',
    ...itemLines,
    '',
    `Total: $${totalAmount.toFixed(2)}`,
  ]
    .join('\n')
    .slice(0, 3900);

  return { ok: true, text, orderId, orderNumber, customerPhone, totalAmount };
}

async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<{ ok: boolean; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const tgRes = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
        signal: controller.signal,
      },
    );
    if (!tgRes.ok) {
      return {
        ok: false,
        error: 'Telegram declined the message. Verify the bot token and chat ID (and ensure the rep has messaged your bot first).',
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach Telegram right now.' };
  } finally {
    clearTimeout(timeout);
  }
}

app.post('/api/orders/notify-telegram', async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.json({ sent: false, configured: false });
    return;
  }

  const body =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const requestedRepId =
    typeof body.salesRepId === 'string' ? body.salesRepId.trim().slice(0, 48) : '';

  const routing = await loadTelegramRoutingFromStorefront();
  const activeReps = routing.reps.filter((rep) => rep.active && isValidChatId(rep.chatId));
  const fallbackChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';

  let targets: Array<{ name: string; chatId: string }> = [];
  if (activeReps.length > 0) {
    if (routing.mode === 'broadcast') {
      targets = activeReps.map((r) => ({ name: r.name, chatId: r.chatId }));
    } else if (routing.mode === 'round_robin') {
      const idx = telegramRoundRobinCursor % activeReps.length;
      telegramRoundRobinCursor = (idx + 1) % activeReps.length;
      targets = [{ name: activeReps[idx].name, chatId: activeReps[idx].chatId }];
    } else {
      const chosen = requestedRepId
        ? activeReps.find((r) => r.id === requestedRepId)
        : undefined;
      const rep = chosen || activeReps[0];
      targets = [{ name: rep.name, chatId: rep.chatId }];
    }
  } else if (fallbackChatId && isValidChatId(fallbackChatId)) {
    targets = [{ name: '', chatId: fallbackChatId }];
  }

  if (targets.length === 0) {
    res.json({ sent: false, configured: false });
    return;
  }

  const labelForMessage = targets.length === 1 ? targets[0].name : 'Sales Team';
  const built = buildPlainOrderText(body, labelForMessage || undefined);
  if (!built.ok) {
    res.status(400).json({ sent: false, configured: true, error: built.error });
    return;
  }

  cleanupRecentTelegramOrders();
  const dedupeKey =
    built.orderId ||
    `${built.orderNumber}:${built.customerPhone}:${built.totalAmount.toFixed(2)}`;
  if (recentTelegramOrderIds.has(dedupeKey)) {
    res.json({ sent: true, configured: true, duplicate: true });
    return;
  }

  const results = await Promise.all(
    targets.map(async (target) => ({
      name: target.name || 'Default Telegram Chat',
      ...(await sendTelegramMessage(botToken, target.chatId, built.text)),
    })),
  );
  const succeeded = results.filter((r) => r.ok).map((r) => r.name);

  if (succeeded.length === 0) {
    res.status(502).json({
      sent: false,
      configured: true,
      error: results[0]?.error || 'Unable to deliver order to Telegram.',
    });
    return;
  }

  recentTelegramOrderIds.set(dedupeKey, Date.now());
  res.json({
    sent: true,
    configured: true,
    recipients: succeeded,
  });
});

app.post('/api/admin/telegram/test', requireFirebaseAdmin, async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.status(503).json({
      error:
        'Set TELEGRAM_BOT_TOKEN in your server environment variables first to send bot test messages.',
    });
    return;
  }

  const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
  const repName =
    typeof req.body?.repName === 'string' && req.body.repName.trim()
      ? req.body.repName.trim().slice(0, 60)
      : 'Sales Rep';
  const siteName =
    typeof req.body?.siteName === 'string' && req.body.siteName.trim()
      ? req.body.siteName.trim().slice(0, 60)
      : 'RushModa';

  if (!isValidChatId(chatId)) {
    res.status(400).json({
      error: 'Enter a valid Telegram numeric Chat ID (e.g. 123456789 or -1001234567890) or @channelusername.',
    });
    return;
  }

  const result = await sendTelegramMessage(
    botToken,
    chatId,
    `${siteName} — Telegram connected for ${repName}. New assigned orders will appear here.`,
  );
  if (!result.ok) {
    res.status(502).json({ error: result.error });
    return;
  }

  res.json({ sent: true });
});

app.post('/api/admin/orders/forward-telegram', requireFirebaseAdmin, async (req, res) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!botToken) {
    res.status(503).json({
      error:
        'Set TELEGRAM_BOT_TOKEN in your server environment variables first to forward orders via the Telegram bot.',
    });
    return;
  }

  const body =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const repId = typeof body.salesRepId === 'string' ? body.salesRepId.trim().slice(0, 48) : '';

  const routing = await loadTelegramRoutingFromStorefront();
  const matchedRep = routing.reps.find((r) => r.id === repId && isValidChatId(r.chatId));
  const fallbackChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';

  const target = matchedRep
    ? { name: matchedRep.name, chatId: matchedRep.chatId }
    : fallbackChatId && isValidChatId(fallbackChatId)
      ? { name: 'Default Telegram Chat', chatId: fallbackChatId }
      : null;

  if (!target) {
    res.status(400).json({
      error: 'Select a saved sales rep with a valid Chat ID in Contact settings first.',
    });
    return;
  }

  const built = buildPlainOrderText(
    body,
    target.name === 'Default Telegram Chat' ? undefined : target.name,
  );
  if (!built.ok) {
    res.status(400).json({ error: built.error });
    return;
  }

  const result = await sendTelegramMessage(botToken, target.chatId, built.text);
  if (!result.ok) {
    res.status(502).json({ error: result.error });
    return;
  }

  res.json({ sent: true, recipient: target.name });
});

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RushModa server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
