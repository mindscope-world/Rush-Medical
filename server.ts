import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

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

app.use(express.json({ limit: '8mb' }));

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
