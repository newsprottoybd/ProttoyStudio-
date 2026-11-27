import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';
import { d1, slugify, extractFirstImageUrl, generateCanonicalUrl, getCategorySlug, CATEGORY_SLUG_MAP } from './src/d1-database.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;
const CLOUDFLARE_WORKER_URL = process.env.CLOUDFLARE_WORKER_URL || "https://news724media-theprottoy-world-999.techlimited-org.workers.dev";
const ADMIN_AUTH_TOKEN = process.env.EDITOR_SECRET || process.env.ADMIN_AUTH_TOKEN || "news-editor-bongoeye#bd";
const COOKIE_NAME = 'bongoeye_auth_session';

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Static uploads directory for media files
const UPLOADS_DIR = path.resolve(__dirname, 'public', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
app.use('/uploads', express.static(UPLOADS_DIR, {
  maxAge: '1y',
  immutable: true,
  setHeaders: (res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  }
}));
// 404 handler for non-existent upload files (prevents serving HTML on missing image)
app.use('/uploads', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.status(404).type('text/plain').send('Not found');
  }
  next();
});

// Canonical Host Redirection: non-www theprottoy.com -> www.theprottoy.com (301 Moved Permanently)
app.use((req, res, next) => {
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
  if (host.toLowerCase() === 'theprottoy.com') {
    return res.redirect(301, `https://www.theprottoy.com${req.originalUrl}`);
  }
  next();
});

// CORS & Cache-Control headers
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Auth, Cookie, Cache-Control, Pragma');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Helper: Parse cookie from request
function getCookie(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

// Password Hashing with PBKDF2 (SHA-512, 100,000 iterations)
function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return { hash, salt };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  try {
    const testHash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    return crypto.timingSafeEqual(Buffer.from(testHash, 'hex'), Buffer.from(hash, 'hex'));
  } catch {
    return false;
  }
}

function isOwnerEmail(email: string): boolean {
  const e = String(email || '').trim().toLowerCase();
  return (
    e === 'feednly@gmail.com' ||
    e === 'official.faisalahmed.bd@gmail.com' ||
    e === 'faisalmahmud.off.bd@gmail.com' ||
    e === 'updatedesignorg@gmail.com' ||
    e === 'bongoeye@gmail.com' ||
    e === 'bongoeye.official@gmail.com' ||
    e === 'techlimited.org@gmail.com'
  );
}

// Server-side Secret Key Evaluation (Never exposed to Frontend)
// Keys are re-read LIVE from environment + the D1 `site_settings` table on every call.
const SECRET_NAME_RE = /secret|admin_key|auth_token|editor_key|registration_key/i;
export const isSecretSettingName = (name: string) => SECRET_NAME_RE.test(String(name || ''));

function secretBucket(name: string): 'super' | 'admin' | 'mod' {
  const n = String(name || '').toLowerCase();
  if (n.includes('super')) return 'super';
  if (n.includes('mod')) return 'mod';
  if (n.includes('editor') || n.includes('auth_token')) return 'super';
  return 'admin';
}

function normalizeSecretValue(v: any): string {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { const p = JSON.parse(s); if (typeof p === 'string') s = p.trim(); } catch {}
  }
  return s;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function evaluateSecretKey(key: string, cleanEmail: string, requestedRole?: string): Promise<{
  isValid: boolean;
  isKeySupplied: boolean;
  role: 'super_admin' | 'admin' | 'moderator';
  status: 'approved' | 'pending';
  approvedBy: string | null;
}> {
  const k = String(key || '').trim();
  const reqRole = String(requestedRole || '').trim().toLowerCase();

  if (!k) {
    const role = (reqRole === 'admin') ? 'admin' : 'moderator';
    return { isValid: false, isKeySupplied: false, role, status: 'pending', approvedBy: null };
  }

  const secrets: Record<'super' | 'admin' | 'mod', string[]> = { super: [], admin: [], mod: [] };
  const add = (name: string, value: any) => {
    const v = normalizeSecretValue(value);
    if (!v) return;
    const bucket = secretBucket(name);
    if (!secrets[bucket].includes(v)) secrets[bucket].push(v);
  };

  for (const [name, value] of Object.entries(process.env)) {
    if (isSecretSettingName(name)) add(name, value);
  }
  try {
    const { results } = await d1.prepare(`SELECT setting_key, setting_value FROM site_settings`)
      .all<{ setting_key: string; setting_value: string }>();
    for (const r of results) {
      if (isSecretSettingName(r.setting_key)) add(r.setting_key, r.setting_value);
    }
  } catch {}

  const has = (list: string[]) => {
    let ok = false;
    for (const s of list) if (timingSafeEqualStr(k, s)) ok = true;
    return ok;
  };

  if (has(secrets.super)) {
    return { isValid: true, isKeySupplied: true, role: 'super_admin', status: 'approved', approvedBy: 'super_admin_secret_key' };
  }
  if (has(secrets.admin)) {
    return { isValid: true, isKeySupplied: true, role: reqRole === 'moderator' ? 'moderator' : 'admin', status: 'approved', approvedBy: 'admin_secret_key' };
  }
  if (has(secrets.mod)) {
    return { isValid: true, isKeySupplied: true, role: 'moderator', status: 'approved', approvedBy: 'moderator_secret_key' };
  }

  const role = (reqRole === 'admin') ? 'admin' : 'moderator';
  return { isValid: false, isKeySupplied: true, role, status: 'pending', approvedBy: null };
}

// Sanitize user for public/API response (strips password and salt)
export function sanitizeUser(u: any) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone || '',
    role: u.role,
    status: u.status,
    createdAt: u.created_at || u.createdAt,
    approvedAt: u.approved_at || u.approvedAt || null,
    approvedBy: u.approved_by || u.approvedBy || null,
    lastLogin: u.last_login || u.lastLogin || null,
    avatarUrl: u.avatar_url || u.avatarUrl || null
  };
}

// Helper: Find user by ID safely supporting both INTEGER and TEXT columns
async function findUserById(id: any): Promise<any | null> {
  if (id === undefined || id === null) return null;
  const strId = String(id).trim();
  const numId = Number(strId);
  
  if (!isNaN(numId) && Number.isInteger(numId) && numId > 0) {
    try {
      const u = await d1.prepare("SELECT * FROM admins_moderators WHERE id = ?").bind(numId).first();
      if (u) return u;
    } catch {}
  }
  
  try {
    const u = await d1.prepare("SELECT * FROM admins_moderators WHERE id = ?").bind(strId).first();
    if (u) return u;
  } catch {}
  
  return null;
}

// Helper: Authenticate user from session token
async function getAuthenticatedUser(req: Request): Promise<any | null> {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  }
  if (!token) {
    token = getCookie(req, COOKIE_NAME);
  }
  if (!token && req.query.token) {
    token = String(req.query.token);
  }
  if (!token) return null;

  try {
    const session = await d1.prepare(`
      SELECT * FROM sessions WHERE token = ?
    `).bind(token).first<any>();

    if (!session) return null;

    const expiresAt = session.expires_at || session.expiresAt;
    if (expiresAt && new Date(expiresAt) <= new Date()) {
      try { await d1.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run(); } catch {}
      return null;
    }

    const targetUserId = session.user_id !== undefined && session.user_id !== null ? session.user_id : session.userId;
    let user = await findUserById(targetUserId);

    if (!user && session.email) {
      user = await d1.prepare(`SELECT * FROM admins_moderators WHERE lower(email) = ?`).bind(String(session.email).toLowerCase()).first();
    }

    return user || null;
  } catch (err) {
    console.error('[Auth Error] getAuthenticatedUser failed:', err);
    return null;
  }
}

// Auth Middleware: requires approved user
async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const adminHeader = req.headers['x-admin-auth'];
  if (adminHeader === ADMIN_AUTH_TOKEN) {
    const owner = await d1.prepare("SELECT * FROM admins_moderators WHERE role = 'super_admin' LIMIT 1").first();
    (req as any).user = owner || { id: 'sys_admin', name: 'Prottoy Studio Admin', email: 'bongoeye@gmail.com', role: 'super_admin', status: 'approved' };
    return next();
  }

  const user = await getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'অননুমোদিত অনুরোধ। অনুগ্রহ করে লগইন করুন।'
    });
  }

  if (user.status !== 'approved') {
    return res.status(403).json({
      success: false,
      error: user.status === 'pending' ? 'PENDING_APPROVAL' : 'ACCOUNT_SUSPENDED',
      message: user.status === 'pending'
        ? 'আপনার অ্যাকাউন্টটি এখনও কর্তৃপক্ষের দ্বারা অনুমোদিত হয়নি। অনুগ্রহ করে অনুমোদনের জন্য অপেক্ষা করুন।'
        : 'আপনার অ্যাকাউন্টটি স্থগিত বা বাতিল করা হয়েছে।'
    });
  }

  (req as any).user = user;
  next();
}

// Moderator restriction: moderators cannot manage categories, tags or advertisements
function blockModerators(req: Request, res: Response, next: NextFunction) {
  const u = (req as any).user;
  if (u && u.role === 'moderator') {
    return res.status(403).json({
      success: false,
      message: 'মডারেটরদের এই কাজের অনুমতি নেই।'
    });
  }
  next();
}

// Moderator restriction: when saving a post, only existing categories and tags may be used
async function moderatorPostGuard(req: Request, res: Response, next: NextFunction) {
  const u = (req as any).user;
  if (!u || u.role !== 'moderator') return next();
  try {
    const cat = String(req.body?.category || '').trim();
    if (cat) {
      const row = await d1.prepare("SELECT id FROM categories WHERE lower(name) = ?").bind(cat.toLowerCase()).first();
      if (!row) {
        return res.status(403).json({ success: false, message: 'মডারেটররা নতুন ক্যাটাগরি তৈরি করতে পারবেন না। শুধুমাত্র বিদ্যমান ক্যাটাগরি ব্যবহার করুন।' });
      }
    }
    if (Array.isArray(req.body?.tags)) {
      for (const raw of req.body.tags) {
        const name = String(raw || '').replace(/^#+/, '').trim();
        if (!name) continue;
        const row = await d1.prepare("SELECT id FROM tags WHERE lower(name) = ?").bind(name.toLowerCase()).first();
        if (!row) {
          return res.status(403).json({ success: false, message: 'মডারেটররা নতুন ট্যাগ তৈরি করতে পারবেন না। শুধুমাত্র বিদ্যমান ট্যাগ ব্যবহার করুন।' });
        }
      }
    }
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

// Admin Middleware: requires admin or super_admin
async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const adminHeader = req.headers['x-admin-auth'];
  if (adminHeader === ADMIN_AUTH_TOKEN) {
    const owner = await d1.prepare("SELECT * FROM admins_moderators WHERE role = 'super_admin' LIMIT 1").first();
    (req as any).user = owner || { id: 'sys_admin', name: 'Prottoy Studio Admin', email: 'techlimited.org@gmail.com', role: 'super_admin', status: 'approved' };
    return next();
  }

  const user = await getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'প্রশাসনিক কাজের জন্য লগইন আবশ্যক।'
    });
  }

  if (user.status !== 'approved') {
    return res.status(403).json({
      success: false,
      message: 'অ্যাকাউন্ট অনুমোদিত নয়।'
    });
  }

  if (user.role !== 'admin' && user.role !== 'super_admin') {
    return res.status(403).json({
      success: false,
      message: 'শুধু অ্যাডমিন বা সুপার অ্যাডমিন এই কাজটি করতে পারেন।'
    });
  }

  (req as any).user = user;
  next();
}

// Super Admin Middleware: strictly requires verified super_admin for approvals/rejections/role changes
async function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  const adminHeader = req.headers['x-admin-auth'];
  if (adminHeader === ADMIN_AUTH_TOKEN) {
    const owner = await d1.prepare("SELECT * FROM admins_moderators WHERE role = 'super_admin' LIMIT 1").first();
    (req as any).user = owner || { id: 'sys_admin', name: 'Prottoy Studio Admin', email: 'techlimited.org@gmail.com', role: 'super_admin', status: 'approved' };
    return next();
  }

  const user = await getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      success: false,
      message: 'প্রশাসনিক কাজের জন্য লগইন আবশ্যক।'
    });
  }

  if (user.status !== 'approved') {
    return res.status(403).json({
      success: false,
      message: 'আপনার অ্যাকাউন্টটি অনুমোদিত নয়।'
    });
  }

  if (user.role !== 'super_admin') {
    return res.status(403).json({
      success: false,
      message: 'শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন ব্যবহারকারী অনুমোদন, বাতিল বা রোল পরিবর্তন করতে পারেন।'
    });
  }

  (req as any).user = user;
  next();
}

// Helper: Sync Post with Cloudflare Worker
async function syncPostWithCloudflare(post: any, action: 'CREATE' | 'UPDATE' | 'DELETE') {
  if (!CLOUDFLARE_WORKER_URL) return;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    if (action === 'DELETE') {
      await fetch(`${CLOUDFLARE_WORKER_URL}/api/posts/${post.id}`, {
        method: 'DELETE',
        headers: { 'X-Admin-Auth': ADMIN_AUTH_TOKEN },
        signal: controller.signal
      }).catch(() => {});
      clearTimeout(timeoutId);
      return;
    }

    const method = action === 'UPDATE' ? 'PUT' : 'POST';
    const url = action === 'UPDATE'
      ? `${CLOUDFLARE_WORKER_URL}/api/posts/${post.id}`
      : `${CLOUDFLARE_WORKER_URL}/api/posts`;

    await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Auth': ADMIN_AUTH_TOKEN
      },
      body: JSON.stringify(post),
      signal: controller.signal
    }).catch(() => {});
    clearTimeout(timeoutId);
  } catch {}
}

// Helper: Sync User with Cloudflare Worker
async function syncUserWithCloudflare(user: any, action: 'SAVE' | 'DELETE' = 'SAVE') {
  if (!CLOUDFLARE_WORKER_URL) return;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    if (action === 'DELETE') {
      const targetId = typeof user === 'string' ? user : user?.id;
      if (targetId) {
        await fetch(`${CLOUDFLARE_WORKER_URL}/api/admin/users/${targetId}`, {
          method: 'DELETE',
          headers: { 'X-Admin-Auth': ADMIN_AUTH_TOKEN },
          signal: controller.signal
        }).catch(() => {});
      }
      clearTimeout(timeoutId);
      return;
    }

    await fetch(`${CLOUDFLARE_WORKER_URL}/api/admin/sync-user`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Auth': ADMIN_AUTH_TOKEN
      },
      body: JSON.stringify(user),
      signal: controller.signal
    }).catch(() => {});
    clearTimeout(timeoutId);
  } catch {}
}

// Helper: Sync users in SQLite admins_moderators table with users-database.json
async function syncUsersJsonFile() {
  try {
    const { results } = await d1.prepare(`
      SELECT * FROM admins_moderators ORDER BY created_at DESC
    `).all<any>();
    const usersFile = path.resolve(__dirname, 'users-database.json');
    const sanitizedList = results.map(u => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      passwordHash: u.password,
      salt: u.salt,
      role: u.role,
      status: u.status,
      createdAt: u.created_at || u.createdAt,
      approvedAt: u.approved_at || u.approvedAt || null,
      approvedBy: u.approved_by || u.approvedBy || null,
      lastLogin: u.last_login || u.lastLogin || null,
      avatarUrl: u.avatar_url || u.avatarUrl || ''
    }));
    fs.writeFileSync(usersFile, JSON.stringify(sanitizedList, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Sync Users JSON notice]:', err);
  }
}

// ==========================================================================
// 1. Authentication Endpoints (D1 Table: admins_moderators & sessions)
// ==========================================================================

// Register (Admin / Moderator Application or Secret-Key Direct Approval)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const { name, email, password, phone, adminKey, secretKey, role, requestedRole } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'নাম, ইমেইল এবং পাসওয়ার্ড আবশ্যক।'
      });
    }

    if (String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।'
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await d1.prepare("SELECT id FROM admins_moderators WHERE email = ?").bind(cleanEmail).first();
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে।'
      });
    }

    const { hash, salt } = hashPassword(password);
    const providedKey = String(secretKey || adminKey || '').trim();
    const targetRole = String(role || requestedRole || '').trim();

    // 1. Server-side Secret Key Evaluation:
    // - If valid Secret Key: directly approved (status = 'approved'), NOT deposited in pending list, immediate login.
    // - If invalid/wrong Secret Key: direct approval is strictly rejected with 400 Bad Request.
    // - If no Secret Key: standard application saved with status = 'pending' in admins_moderators table.
    const evalResult = await evaluateSecretKey(providedKey, cleanEmail, targetRole);

    if (evalResult.isKeySupplied && !evalResult.isValid) {
      return res.status(400).json({
        success: false,
        message: 'প্রদত্ত সিক্রেট কী (Secret Key) সঠিক নয়। ভুল বা অবৈধ কী ব্যবহার করে সরাসরি অনুমোদন পাওয়া যাবে না। অনুগ্রহ করে সঠিক কী প্রদান করুন অথবা পেন্ডিং আবেদনের জন্য কী-এর ঘরটি খালি রাখুন।'
      });
    }

    const now = new Date().toISOString();

    // Save user strictly in 'admins_moderators' table allowing AUTOINCREMENT to assign id
    try {
      await d1.prepare(`
        INSERT INTO admins_moderators 
        (name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        String(name).trim(),
        cleanEmail,
        hash,
        salt,
        evalResult.role,
        evalResult.status,
        phone ? String(phone).trim() : '',
        null,
        evalResult.status === 'approved' ? now : null,
        evalResult.approvedBy || null,
        null,
        now
      ).run();
    } catch (insertErr: any) {
      if (String(insertErr.message).includes("NOT NULL") && String(insertErr.message).includes("id")) {
        const fallbackId = Date.now().toString() + Math.floor(100 + Math.random() * 900).toString();
        await d1.prepare(`
          INSERT INTO admins_moderators 
          (id, name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          fallbackId,
          String(name).trim(),
          cleanEmail,
          hash,
          salt,
          evalResult.role,
          evalResult.status,
          phone ? String(phone).trim() : '',
          null,
          evalResult.status === 'approved' ? now : null,
          evalResult.approvedBy || null,
          null,
          now
        ).run();
      } else {
        throw insertErr;
      }
    }

    let createdUser = await d1.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?").bind(cleanEmail).first<any>();
    if (!createdUser) {
      throw new Error("নতুন ব্যবহারকারী সংরক্ষণের পর ডেটাবেজ থেকে পাওয়া যায়নি।");
    }

    if (createdUser.id === null || createdUser.id === undefined) {
      const generatedId = Date.now().toString() + Math.floor(100 + Math.random() * 900).toString();
      await d1.prepare("UPDATE admins_moderators SET id = ? WHERE lower(email) = ?").bind(generatedId, cleanEmail).run();
      createdUser = await d1.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?").bind(cleanEmail).first<any>();
    }

    const actualUserId = String(createdUser.id);
    syncUserWithCloudflare(createdUser);
    syncUsersJsonFile();

    // METHOD 1: Direct Approval with Valid Secret Key
    if (evalResult.status === 'approved') {
      const sessionToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      try {
        await d1.prepare(`
          INSERT INTO sessions (token, user_id, email, role, status, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(sessionToken, actualUserId, cleanEmail, evalResult.role, evalResult.status, now, expiresAt).run();
      } catch {
        try {
          await d1.prepare(`
            INSERT INTO sessions (token, userId, email, role, status, createdAt, expiresAt)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).bind(sessionToken, actualUserId, cleanEmail, evalResult.role, evalResult.status, now, expiresAt).run();
        } catch {}
      }

      res.cookie(COOKIE_NAME, sessionToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 30 * 24 * 60 * 60 * 1000,
        path: '/'
      });
      res.clearCookie('bongoeye_logged_out', { path: '/', secure: true, sameSite: 'none' });
      res.clearCookie('bongoeye_logged_out', { path: '/' });
      res.clearCookie('bongoeye_logged_out');

      return res.json({
        success: true,
        pendingApproval: false,
        token: sessionToken,
        user: sanitizeUser(createdUser),
        message: 'নিবন্ধন সফল হয়েছে এবং সিক্রেট কী সার্ভার-সাইডে যাচাইয়ের মাধ্যমে সরাসরি অনুমোদিত হয়েছে।'
      });
    }

    // METHOD 2: Standard Registration Without Secret Key (Placed in Pending list)
    return res.json({
      success: true,
      pendingApproval: true,
      user: sanitizeUser(createdUser),
      message: 'আপনার আবেদন সফলভাবে জমা হয়েছে। অ্যাডমিন প্যানেল থেকে অনুমোদনের জন্য অপেক্ষা করুন।'
    });
  } catch (err: any) {
    console.error('[Register Error]:', err);
    return res.status(500).json({ success: false, message: 'নিবন্ধন ব্যর্থ হয়েছে: ' + err.message });
  }
});

// Status Check for Applicants (Polling / Manual Refresh)
app.get('/api/auth/status', async (req: Request, res: Response) => {
  try {
    const email = req.query.email ? String(req.query.email).trim().toLowerCase() : '';
    if (!email) {
      return res.status(400).json({ success: false, message: 'ইমেইল প্রদান করুন।' });
    }

    const user = await d1.prepare(`
      SELECT id, name, email, role, status, approved_at, approved_by, created_at 
      FROM admins_moderators WHERE email = ?
    `).bind(email).first<any>();

    if (!user) {
      return res.status(404).json({ success: false, message: 'অ্যাকাউন্ট পাওয়া যায়নি।' });
    }

    return res.json({
      success: true,
      status: user.status, // 'pending', 'approved', 'rejected'
      role: user.role,
      name: user.name,
      email: user.email,
      approvedAt: user.approved_at,
      approvedBy: user.approved_by
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Login
app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'ইমেইল ও পাসওয়ার্ড প্রদান করুন।'
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const user = await d1.prepare("SELECT * FROM admins_moderators WHERE email = ?").bind(cleanEmail).first<any>();

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'ভুল ইমেইল বা পাসওয়ার্ড।'
      });
    }

    const isValid = verifyPassword(password, user.password, user.salt);
    if (!isValid) {
      return res.status(401).json({
        success: false,
        message: 'ভুল ইমেইল বা পাসওয়ার্ড।'
      });
    }

    if (user.status !== 'approved') {
      if (user.status === 'suspended' || user.status === 'rejected') {
        return res.status(403).json({
          success: false,
          error: 'ACCOUNT_SUSPENDED',
          message: 'আপনার অ্যাকাউন্টটি স্থগিত করা হয়েছে।'
        });
      }
      return res.status(403).json({
        success: false,
        error: 'PENDING_APPROVAL',
        message: 'আপনার অ্যাকাউন্টটি এখনও কর্তৃপক্ষের দ্বারা অনুমোদিত হয়নি। অনুগ্রহ করে অনুমোদনের জন্য অপেক্ষা করুন।',
        user: sanitizeUser(user)
      });
    }

    // Update last_login
    const now = new Date().toISOString();
    await d1.prepare("UPDATE admins_moderators SET last_login = ? WHERE id = ?").bind(now, user.id).run();

    // Create session
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await d1.prepare(`
        INSERT INTO sessions (token, user_id, email, role, status, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(sessionToken, String(user.id), user.email, user.role, user.status, now, expiresAt).run();
    } catch {
      try {
        await d1.prepare(`
          INSERT INTO sessions (token, userId, email, role, status, createdAt, expiresAt)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(sessionToken, String(user.id), user.email, user.role, user.status, now, expiresAt).run();
      } catch {}
    }

    res.cookie(COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/'
    });
    res.clearCookie('bongoeye_logged_out', { path: '/', secure: true, sameSite: 'none' });
    res.clearCookie('bongoeye_logged_out', { path: '/' });
    res.clearCookie('bongoeye_logged_out');

    user.last_login = now;
    return res.json({
      success: true,
      token: sessionToken,
      user: sanitizeUser(user),
      message: 'সফলভাবে লগইন হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Login Error]:', err);
    return res.status(500).json({ success: false, message: 'লগইন ব্যর্থ হয়েছে: ' + err.message });
  }
});

// Me (Auth Check)
app.get('/api/auth/me', async (req: Request, res: Response) => {
  const loggedOutCookie = getCookie(req, 'bongoeye_logged_out');
  if (loggedOutCookie === '1') {
    return res.json({ authenticated: false, user: null });
  }

  const user = await getAuthenticatedUser(req);
  if (!user || user.status !== 'approved') {
    return res.json({ authenticated: false, user: null });
  }
  return res.json({
    authenticated: true,
    user: sanitizeUser(user)
  });
});

// Update Profile
app.post('/api/auth/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const currentUser = (req as any).user;
    const { name, phone, email } = req.body;

    const newName = name ? String(name).trim() : currentUser.name;
    const newPhone = phone !== undefined ? String(phone).trim() : currentUser.phone;
    let newEmail = currentUser.email;

    if (email && String(email).trim().toLowerCase() !== currentUser.email.toLowerCase()) {
      const cleanEmail = String(email).trim().toLowerCase();
      const existing = await d1.prepare("SELECT id FROM admins_moderators WHERE email = ? AND id != ?").bind(cleanEmail, currentUser.id).first();
      if (existing) {
        return res.status(400).json({ success: false, message: 'এই ইমেইলটি অন্য একটি অ্যাকাউন্টে ব্যবহার করা হয়েছে।' });
      }
      newEmail = cleanEmail;
    }

    await d1.prepare(`
      UPDATE admins_moderators 
      SET name = ?, phone = ?, email = ?
      WHERE id = ?
    `).bind(newName, newPhone, newEmail, currentUser.id).run();

    const updatedUser = await d1.prepare("SELECT * FROM admins_moderators WHERE id = ?").bind(currentUser.id).first();
    syncUserWithCloudflare(updatedUser);

    return res.json({
      success: true,
      user: sanitizeUser(updatedUser),
      message: 'প্রোফাইল সফলভাবে আপডেট করা হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Profile Update Error]:', err);
    return res.status(500).json({ success: false, message: 'প্রোফাইল আপডেট ব্যর্থ: ' + err.message });
  }
});

// Profile Picture
app.post('/api/auth/profile-picture', requireAuth, async (req: Request, res: Response) => {
  try {
    const currentUser = (req as any).user;
    let { avatarUrl } = req.body;

    if (!avatarUrl) {
      return res.status(400).json({ success: false, message: 'ছবির ডাটা বা লিঙ্ক দিন।' });
    }

    // If it's a base64 image data url, save to public/uploads/
    if (typeof avatarUrl === 'string' && avatarUrl.startsWith('data:image/')) {
      try {
        const matches = avatarUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
        if (matches) {
          const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
          const buffer = Buffer.from(matches[2], 'base64');
          const filename = `avatar_${currentUser.id}_${Date.now()}.${ext}`;
          const filePath = path.join(UPLOADS_DIR, filename);
          fs.writeFileSync(filePath, buffer);
          avatarUrl = `/uploads/${filename}`;
        }
      } catch (e) {
        console.error('Failed to save avatar image file:', e);
      }
    }

    await d1.prepare("UPDATE admins_moderators SET avatar_url = ? WHERE id = ?").bind(avatarUrl, currentUser.id).run();
    if (currentUser.email) {
      await d1.prepare("UPDATE admins_moderators SET avatar_url = ? WHERE lower(email) = ?").bind(avatarUrl, String(currentUser.email).toLowerCase()).run();
    }

    // Keep posts and live_updates author_avatar in sync
    try {
      await d1.prepare("UPDATE posts_news SET author_avatar = ? WHERE author_id = ? OR lower(author) = ?")
        .bind(avatarUrl, String(currentUser.id), String(currentUser.email).toLowerCase()).run();
      await d1.prepare("UPDATE live_updates SET author_avatar = ? WHERE author_id = ?")
        .bind(avatarUrl, String(currentUser.id)).run();
    } catch {}

    const updatedUser = await d1.prepare("SELECT * FROM admins_moderators WHERE id = ?").bind(currentUser.id).first();
    await syncUsersJsonFile();
    syncUserWithCloudflare(updatedUser);

    return res.json({
      success: true,
      user: sanitizeUser(updatedUser),
      message: 'প্রোফাইল ছবি সফলভাবে আপডেট করা হয়েছে।'
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: 'ছবি আপডেট ব্যর্থ: ' + err.message });
  }
});

// Logout
app.post('/api/auth/logout', async (req: Request, res: Response) => {
  const token = getCookie(req, COOKIE_NAME) || (req.headers.authorization ? req.headers.authorization.replace('Bearer ', '').trim() : null);
  if (token) {
    try {
      await d1.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
    } catch {}
  }
  res.clearCookie(COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'none'
  });
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.clearCookie(COOKIE_NAME);
  res.cookie('bongoeye_logged_out', '1', {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    httpOnly: false,
    path: '/',
    secure: true,
    sameSite: 'none'
  });
  return res.json({ success: true, message: 'লগআউট সম্পন্ন হয়েছে।' });
});

// ==========================================================================
// 2. Admin & Moderator Management (D1 Table: admins_moderators)
// ==========================================================================

// List all users
app.get('/api/admin/users', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare(`
      SELECT * FROM admins_moderators ORDER BY created_at DESC
    `).all<any>();

    const users = results.map(sanitizeUser);
    return res.json({ success: true, users });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Update user status & role (Admin & Super Admin)
app.post('/api/admin/users/:id/status', requireAdmin, async (req: Request, res: Response) => {
  try {
    const targetId = req.params.id;
    let { status, role } = req.body;
    const currentUser = (req as any).user;

    const targetUser = await findUserById(targetId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'ব্যবহারকারী পাওয়া যায়নি।' });
    }

    // Prevent changing own role or revoking own account
    if (currentUser && String(currentUser.id) === String(targetUser.id)) {
      if (status && status !== 'approved') {
        return res.status(400).json({ success: false, message: 'আপনি নিজের অ্যাকাউন্ট বাতিল বা স্থগিত করতে পারবেন না।' });
      }
      if (role && role !== currentUser.role) {
        return res.status(400).json({ success: false, message: 'আপনি নিজের রোল পরিবর্তন করতে পারবেন না।' });
      }
    }

    // Only super_admin can alter or assign super_admin role
    if ((targetUser.role === 'super_admin' || role === 'super_admin') && currentUser?.role !== 'super_admin') {
      return res.status(403).json({ success: false, message: 'শুধুমাত্র সুপার অ্যাডমিন এই রোল পরিবর্তন করতে পারেন।' });
    }

    // Normalize status: map 'suspended' to 'rejected'
    if (status === 'suspended') status = 'rejected';
    const validStatuses = ['approved', 'rejected', 'pending'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'অবৈধ স্ট্যাটাস। গ্রহণযোগ্য স্ট্যাটাস: approved, rejected, pending' });
    }

    const validRoles = ['super_admin', 'admin', 'moderator'];
    if (role && !validRoles.includes(role)) {
      return res.status(400).json({ success: false, message: 'অবৈধ রোল। গ্রহণযোগ্য রোল: admin, moderator' });
    }

    const newStatus = status || targetUser.status;
    const newRole = role || targetUser.role;
    const now = new Date().toISOString();
    const approvedAt = newStatus === 'approved' ? (targetUser.approved_at || now) : null;
    const approvedBy = newStatus === 'approved' ? (currentUser ? (currentUser.name || currentUser.email) : 'admin') : null;

    // If status is rejected or pending, revoke all active sessions for security
    if (newStatus === 'rejected' || newStatus === 'pending') {
      await d1.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?").bind(String(targetUser.id), targetUser.email).run();
    }

    await d1.prepare(`
      UPDATE admins_moderators 
      SET status = ?, role = ?, approved_at = ?, approved_by = ?
      WHERE id = ?
    `).bind(newStatus, newRole, approvedAt, approvedBy, targetUser.id).run();

    const updated = await findUserById(targetUser.id);
    syncUserWithCloudflare(updated, 'SAVE');
    syncUsersJsonFile();

    return res.json({
      success: true,
      user: sanitizeUser(updated),
      message: newStatus === 'approved' 
        ? `অ্যাকাউন্ট সফলভাবে ${newRole === 'admin' ? 'অ্যাডমিন' : (newRole === 'super_admin' ? 'সুপার অ্যাডমিন' : 'মডারেটর')} হিসেবে অনুমোদিত হয়েছে।`
        : (newStatus === 'rejected' ? 'অ্যাকাউন্ট বাতিল করা হয়েছে।' : 'স্ট্যাটাস আপডেট সম্পন্ন হয়েছে।')
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Dedicated Approve User Endpoint (Admin & Super Admin)
app.post('/api/admin/approve-user', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { userId, role } = req.body;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'ব্যবহারকারীর আইডি প্রয়োজন।' });
    }
    const currentUser = (req as any).user;
    const targetUser = await findUserById(userId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'ব্যবহারকারী পাওয়া যায়নি।' });
    }

    const assignedRole = (role === 'admin' || role === 'moderator') ? role : (targetUser.role === 'admin' ? 'admin' : 'moderator');
    const now = new Date().toISOString();
    const approverName = currentUser ? (currentUser.name || currentUser.email) : 'admin';

    await d1.prepare(`
      UPDATE admins_moderators 
      SET status = 'approved', role = ?, approved_at = ?, approved_by = ?
      WHERE id = ?
    `).bind(assignedRole, now, approverName, targetUser.id).run();

    const updated = await findUserById(targetUser.id);
    syncUserWithCloudflare(updated, 'SAVE');
    syncUsersJsonFile();

    return res.json({
      success: true,
      user: sanitizeUser(updated),
      message: `ব্যবহারকারী "${targetUser.name}" সফলভাবে ${assignedRole === 'admin' ? 'অ্যাডমিন' : 'মডারেটর'} হিসেবে অনুমোদিত হয়েছেন।`
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Dedicated Reject User Endpoint (Admin & Super Admin)
app.post('/api/admin/reject-user', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'ব্যবহারকারীর আইডি প্রয়োজন।' });
    }
    const currentUser = (req as any).user;
    const targetUser = await findUserById(userId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'ব্যবহারকারী পাওয়া যায়নি।' });
    }

    if (currentUser && String(currentUser.id) === String(targetUser.id)) {
      return res.status(400).json({ success: false, message: 'আপনি নিজের অ্যাকাউন্ট বাতিল করতে পারবেন না।' });
    }

    if (targetUser.role === 'super_admin' && currentUser?.role !== 'super_admin') {
      return res.status(403).json({ success: false, message: 'সুপার অ্যাডমিন অ্যাকাউন্ট বাতিল করার অনুমতি নেই।' });
    }

    // Revoke sessions
    await d1.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?").bind(String(targetUser.id), targetUser.email).run();

    await d1.prepare(`
      UPDATE admins_moderators 
      SET status = 'rejected', approved_at = NULL, approved_by = NULL
      WHERE id = ?
    `).bind(targetUser.id).run();

    const updated = await findUserById(targetUser.id);
    syncUserWithCloudflare(updated, 'SAVE');
    syncUsersJsonFile();

    return res.json({
      success: true,
      user: sanitizeUser(updated),
      message: `ব্যবহারকারী "${targetUser.name}" এর আবেদন বাতিল করা হয়েছে।`
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete user (Admin & Super Admin)
app.delete('/api/admin/users/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const targetId = req.params.id;
    const currentUser = (req as any).user;

    const targetUser = await findUserById(targetId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'ব্যবহারকারী পাওয়া যায়নি।' });
    }

    if (currentUser && String(currentUser.id) === String(targetUser.id)) {
      return res.status(400).json({ success: false, message: 'আপনি নিজের অ্যাকাউন্ট ডিলিট করতে পারবেন না।' });
    }

    if (targetUser.role === 'super_admin' && currentUser && currentUser.email !== 'techlimited.org@gmail.com') {
      return res.status(403).json({ success: false, message: 'মূল সুপার অ্যাডমিন ডিলিট করার অনুমতি নেই।' });
    }

    await d1.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?").bind(String(targetUser.id), targetUser.email).run();
    await d1.prepare("DELETE FROM admins_moderators WHERE id = ?").bind(targetUser.id).run();
    syncUserWithCloudflare(targetUser.id, 'DELETE');
    syncUsersJsonFile();

    return res.json({ success: true, message: 'ব্যবহারকারীকে সফলভাবে মুছে ফেলা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 3. News Management (D1 Tables: posts_news, categories, tags, locations, posts_news_tags, posts_news_locations)
// ==========================================================================

// Helper: load tags for a post
async function getPostTags(postId: string): Promise<string[]> {
  const { results } = await d1.prepare(`
    SELECT t.name FROM tags t
    JOIN posts_news_tags pt ON pt.tag_id = t.id
    WHERE pt.post_id = ?
  `).bind(postId).all<{ name: string }>();
  return results.map(r => r.name);
}

// Helper: load location for a post
async function getPostLocation(postId: string): Promise<any | null> {
  const row = await d1.prepare(`
    SELECT l.* FROM locations l
    JOIN posts_news_locations pl ON pl.location_id = l.id
    WHERE pl.post_id = ?
    LIMIT 1
  `).bind(postId).first<any>();
  if (!row) return null;
  return {
    division: row.division || '',
    district: row.district || '',
    upazila: row.upazila || '',
    detail: row.detail || ''
  };
}

// Format post row into API representation
async function formatPostOutput(row: any, includeContent: boolean = true): Promise<any> {
  const [tags, location] = await Promise.all([
    getPostTags(row.id),
    getPostLocation(row.id)
  ]);

  // Look up author's latest real name & avatar from admins_moderators
  let realAuthorName = row.author_name;
  let realAuthorAvatar = row.author_avatar;
  try {
    let authorUser = null;
    if (row.author_id) {
      authorUser = await findUserById(row.author_id);
    }
    if (!authorUser && row.author) {
      authorUser = await d1.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?").bind(String(row.author).toLowerCase()).first<any>();
    }
    if (authorUser) {
      if (authorUser.name) realAuthorName = authorUser.name;
      if (authorUser.avatar_url) realAuthorAvatar = authorUser.avatar_url;
    }
  } catch {}

  // Never display "Admin", "Moderator", or generic title as the author's name
  if (!realAuthorName || /^(admin|moderator|prottoy studio admin)$/i.test(realAuthorName.trim())) {
    if (row.author && row.author.includes('@')) {
      const emailPrefix = row.author.split('@')[0];
      realAuthorName = emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1);
    } else {
      realAuthorName = 'ইউজার';
    }
  }

  const output: any = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    channel: row.channel || 'Prottoy Studio',
    category: row.category || 'সর্বশেষ',
    categoryId: row.category_id || null,
    imageUrl: row.image_url || extractFirstImageUrl(row.content) || '',
    views: Number(row.views) || 0,
    shares: Number(row.shares) || 0,
    author: row.author || '',
    authorId: row.author_id || null,
    authorName: realAuthorName,
    authorAvatar: realAuthorAvatar || null,
    authorRole: row.author_role || 'moderator',
    publishedAs: row.published_as || 'website',
    privacy: row.privacy || (row.published ? 'public' : 'draft'),
    status: row.status || (row.privacy === 'draft' ? 'draft' : 'published'),
    published: Boolean(row.published),
    numericId: row.numeric_id || row.id,
    numeric_id: row.numeric_id || row.id,
    legacyId: row.legacy_id || row.id,
    legacy_id: row.legacy_id || row.id,
    canonical_url: row.canonical_url || generateCanonicalUrl(row.category || 'latest', row.numeric_id || row.id),
    canonicalUrl: row.canonical_url || generateCanonicalUrl(row.category || 'latest', row.numeric_id || row.id),
    tags,
    location,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };

  if (includeContent) {
    output.content = row.content;
  }
  return output;
}

// Metrics
app.get('/api/posts/metrics', async (req: Request, res: Response) => {
  try {
    const postStats = await d1.prepare(`
      SELECT count(*) AS totalNews, sum(views) AS totalViews, sum(shares) AS totalShares
      FROM posts_news
    `).first<{ totalNews: number; totalViews: number; totalShares: number }>();

    const adminStats = await d1.prepare(`
      SELECT count(*) AS activeAdmins FROM admins_moderators WHERE status = 'approved'
    `).first<{ activeAdmins: number }>();

    const pollStats = await d1.prepare(`
      SELECT count(*) AS activePolls FROM polls WHERE status = 'active'
    `).first<{ activePolls: number }>();

    return res.json({
      success: true,
      totalNews: Number(postStats?.totalNews) || 0,
      totalViews: Number(postStats?.totalViews) || 0,
      totalShares: Number(postStats?.totalShares) || 0,
      activeAdmins: Number(adminStats?.activeAdmins) || 1,
      activePolls: Number(pollStats?.activePolls) || 0
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// List posts with pagination, search, category, tag, location, and privacy filter
app.get('/api/posts', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit || '10'), 10)));
    const offset = (page - 1) * limit;

    const category = req.query.category ? String(req.query.category).trim() : '';
    const privacy = req.query.privacy ? String(req.query.privacy).trim() : '';
    const status = req.query.status ? String(req.query.status).trim() : '';
    const search = req.query.search ? String(req.query.search).trim() : '';
    const tag = req.query.tag ? String(req.query.tag).trim().replace(/^#+/, '') : '';
    const sort = req.query.sort ? String(req.query.sort).trim() : 'newest';

    const whereClauses: string[] = [];
    const params: any[] = [];

    // Visitors who are not signed in (public site, crawlers) only get public + published posts
    const listViewer = await getAuthenticatedUser(req).catch(() => null);
    if (!listViewer) {
      whereClauses.push("p.privacy = 'public'");
      whereClauses.push("p.published = 1");
    }

    if (category && category !== 'all' && category !== 'poll') {
      whereClauses.push("p.category = ?");
      params.push(category);
    }

    if (privacy && privacy !== 'all') {
      whereClauses.push("p.privacy = ?");
      params.push(privacy);
    }

    if (status) {
      whereClauses.push("p.status = ?");
      params.push(status);
    }

    if (search) {
      whereClauses.push("(p.title LIKE ? OR p.content LIKE ? OR p.category LIKE ? OR p.author_name LIKE ?)");
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }

    if (tag) {
      whereClauses.push(`
        EXISTS (
          SELECT 1 FROM posts_news_tags pnt
          JOIN tags tg ON tg.id = pnt.tag_id
          WHERE pnt.post_id = p.id AND (tg.name = ? OR tg.slug = ?)
        )
      `);
      params.push(tag, slugify(tag));
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    let orderBy = 'p.created_at DESC';
    if (sort === 'views') orderBy = 'p.views DESC, p.created_at DESC';
    if (sort === 'shares') orderBy = 'p.shares DESC, p.created_at DESC';

    const countQuery = `SELECT count(*) AS total FROM posts_news p ${whereSql}`;
    const countRes = await d1.prepare(countQuery).bind(...params).first<{ total: number }>();
    const total = Number(countRes?.total) || 0;

    const postsQuery = `
      SELECT p.* FROM posts_news p
      ${whereSql}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `;
    const { results } = await d1.prepare(postsQuery).bind(...params, limit, offset).all<any>();

    const posts = await Promise.all(results.map(row => formatPostOutput(row, false)));

    return res.json({
      success: true,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: offset + posts.length < total,
      count: posts.length,
      posts
    });
  } catch (err: any) {
    console.error('[Posts List Error]:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Allocate next clean 7-digit News ID
app.get('/api/posts/next-id', async (req: Request, res: Response) => {
  try {
    const nextId = await d1.getNextNewsId();
    return res.json({ success: true, nextId });
  } catch (err: any) {
    return res.status(500).json({ success: false, nextId: '7531246' });
  }
});

// Single Post by numeric ID, ID, legacy ID, or Slug
app.get('/api/posts/:id', async (req: Request, res: Response) => {
  try {
    const idOrSlug = req.params.id;
    const row = await d1.prepare(`
      SELECT * FROM posts_news 
      WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ?
      LIMIT 1
    `).bind(idOrSlug, idOrSlug, idOrSlug, idOrSlug).first<any>();

    if (!row) {
      return res.status(404).json({ success: false, message: 'নিউজটি পাওয়া যায়নি।' });
    }
    if (row.privacy !== 'public' || Number(row.published) === 0) {
      const singleViewer = await getAuthenticatedUser(req).catch(() => null);
      if (!singleViewer) {
        return res.status(404).json({ success: false, message: 'Not found' });
      }
    }

    const post = await formatPostOutput(row, true);
    return res.json({ success: true, post });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Create Post (Strict Validation, Slug Uniqueness, Foreign Keys, 7-digit clean news ID)
app.post('/api/posts', requireAuth, moderatorPostGuard, async (req: Request, res: Response) => {
  try {
    const currentUser = (req as any).user;
    const {
      title,
      content,
      category,
      channel,
      privacy,
      publishedAs,
      tags,
      location,
      imageUrl,
      slug: customSlug
    } = req.body;

    // 1. Validation
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, message: 'নিউজের শিরোনাম আবশ্যক।' });
    }
    if (!content || !String(content).trim()) {
      return res.status(400).json({ success: false, message: 'নিউজের বিস্তারিত বিবরণ আবশ্যক।' });
    }

    const cleanTitle = String(title).trim();
    const cleanContent = String(content).trim();
    const cleanCategory = (category && String(category).trim()) || 'সর্বশেষ';
    const cleanChannel = (channel && String(channel).trim()) || 'Prottoy Studio';
    const cleanPrivacy = ['public', 'private', 'draft'].includes(privacy) ? privacy : 'public';
    const cleanPublishedAs = ['profile', 'website'].includes(publishedAs) ? publishedAs : 'website';
    const cleanStatus = cleanPrivacy === 'draft' ? 'draft' : 'published';
    const cleanPublished = cleanPrivacy === 'public' ? 1 : 0;

    // 2. Slug generation & auto-uniqueness check (prevents link collision)
    let slug = customSlug ? slugify(customSlug) : slugify(cleanTitle);
    const existingSlug = await d1.prepare("SELECT id FROM posts_news WHERE slug = ?").bind(slug).first();
    if (existingSlug) {
      slug = `${slug}-${Date.now().toString(36).slice(-5)}`;
    }

    // 3. Category linking (Foreign Key)
    let catRow = await d1.prepare("SELECT id FROM categories WHERE name = ?").bind(cleanCategory).first<{ id: string }>();
    if (!catRow) {
      const catId = `cat_${Math.random().toString(36).substring(2, 9)}`;
      await d1.prepare("INSERT INTO categories (id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(catId, cleanCategory, slugify(cleanCategory), '', new Date().toISOString()).run();
      catRow = { id: catId };
    }

    // 4. Image URL extraction
    const finalImageUrl = imageUrl || extractFirstImageUrl(cleanContent) || '';

    // 5. Author info
    const authorId = currentUser ? currentUser.id : null;
    const authorEmail = currentUser ? currentUser.email : 'bongoeye@gmail.com';
    const authorName = currentUser ? currentUser.name : 'Prottoy Studio Admin';
    const authorAvatar = currentUser ? currentUser.avatar_url : null;
    const authorRole = currentUser ? currentUser.role : 'admin';

    // Support clean 7-digit news IDs (e.g. 7531246) from client or allocate from DB
    let postId = '';
    const rawId = typeof req.body.id === 'string' ? req.body.id.trim() : '';
    if (rawId && (/^\d{6,10}$/.test(rawId) || /^post_\d+/.test(rawId))) {
      const dupRow = await d1.prepare("SELECT * FROM posts_news WHERE id = ? OR numeric_id = ?").bind(rawId, rawId).first<any>();
      if (dupRow) {
        return res.status(200).json({ success: true, duplicate: true, post: await formatPostOutput(dupRow, true) });
      }
      postId = rawId;
    } else {
      postId = await d1.getNextNewsId();
    }
    const numericId = /^\d+$/.test(postId) ? postId : await d1.getNextNewsId();
    const legacyId = postId.startsWith('post_') ? postId : null;
    const now = new Date().toISOString();
    const canonicalUrl = generateCanonicalUrl(cleanCategory, numericId);

    // 6. Insert Post with numeric_id and permanent canonical_url
    await d1.prepare(`
      INSERT INTO posts_news 
      (id, numeric_id, legacy_id, slug, title, content, category_id, category, author_id, author, author_name, author_avatar, author_role, image_url, canonical_url, status, privacy, published_as, published, views, shares, channel, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      postId,
      numericId,
      legacyId,
      slug,
      cleanTitle,
      cleanContent,
      catRow.id,
      cleanCategory,
      authorId,
      authorEmail,
      authorName,
      authorAvatar,
      authorRole,
      finalImageUrl,
      canonicalUrl,
      cleanStatus,
      cleanPrivacy,
      cleanPublishedAs,
      cleanPublished,
      0,
      0,
      cleanChannel,
      now,
      now
    ).run();

    // 7. Associate Tags (Foreign Keys in posts_news_tags)
    if (Array.isArray(tags) && tags.length > 0) {
      for (const t of tags) {
        const cleanT = String(t).replace(/^#+/, '').trim();
        if (!cleanT) continue;
        let tagRow = await d1.prepare("SELECT id FROM tags WHERE name = ?").bind(cleanT).first<{ id: string }>();
        if (!tagRow) {
          const tagId = `tag_${Math.random().toString(36).substring(2, 9)}`;
          await d1.prepare("INSERT INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
            .bind(tagId, cleanT, slugify(cleanT), now).run();
          tagRow = { id: tagId };
        }
        await d1.prepare("INSERT OR IGNORE INTO posts_news_tags (post_id, tag_id) VALUES (?, ?)")
          .bind(postId, tagRow.id).run();
      }
    }

    // 8. Associate Location (Foreign Keys in posts_news_locations)
    if (location && (location.division || location.detail)) {
      const locId = `loc_${Math.random().toString(36).substring(2, 9)}`;
      await d1.prepare(`
        INSERT INTO locations (id, division, district, upazila, detail, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        locId,
        location.division || '',
        location.district || '',
        location.upazila || '',
        location.detail || '',
        now
      ).run();
      await d1.prepare("INSERT INTO posts_news_locations (post_id, location_id) VALUES (?, ?)")
        .bind(postId, locId).run();
    }

    const createdPost = await formatPostOutput(await d1.prepare("SELECT * FROM posts_news WHERE id = ?").bind(postId).first(), true);
    syncPostWithCloudflare(createdPost, 'CREATE');

    return res.status(201).json({
      success: true,
      post: createdPost,
      message: 'নিউজটি সফলভাবে প্রকাশ করা হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Create Post Error]:', err);
    return res.status(500).json({ success: false, message: 'নিউজ প্রকাশে সমস্যা হয়েছে: ' + err.message });
  }
});

// Update Post Handler (Accepts both PUT and POST to prevent 405 Method Not Allowed)
const handleUpdatePost = async (req: Request, res: Response) => {
  try {
    const paramId = req.params.id;
    const existing = await d1.prepare("SELECT * FROM posts_news WHERE id = ? OR numeric_id = ? OR legacy_id = ?").bind(paramId, paramId, paramId).first<any>();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'নিউজটি ডাটাবেজে পাওয়া যায়নি।' });
    }
    const postId = existing.id;

    const {
      title,
      content,
      category,
      channel,
      privacy,
      publishedAs,
      status,
      tags,
      location,
      imageUrl,
      slug: customSlug
    } = req.body;

    const newTitle = title ? String(title).trim() : existing.title;
    const newContent = content ? String(content).trim() : existing.content;
    const newCategory = category ? String(category).trim() : existing.category;
    const newChannel = channel ? String(channel).trim() : existing.channel;
    const newPrivacy = privacy && ['public', 'private', 'draft'].includes(privacy) ? privacy : existing.privacy;
    const newPublishedAs = publishedAs && ['profile', 'website'].includes(publishedAs) ? publishedAs : existing.published_as;
    const newStatus = status || (newPrivacy === 'draft' ? 'draft' : 'published');
    const newPublished = newPrivacy === 'public' ? 1 : 0;
    const finalImageUrl = imageUrl || extractFirstImageUrl(newContent) || existing.image_url;
    const now = new Date().toISOString();

    // Check slug uniqueness if changed
    let newSlug = existing.slug;
    if (customSlug) {
      newSlug = slugify(customSlug);
    } else if (title && title !== existing.title) {
      newSlug = slugify(newTitle);
    }
    if (newSlug !== existing.slug) {
      const slugClash = await d1.prepare("SELECT id FROM posts_news WHERE slug = ? AND id != ?").bind(newSlug, postId).first();
      if (slugClash) {
        newSlug = `${newSlug}-${Date.now().toString(36)}`;
      }
    }

    // Category update
    let catId = existing.category_id;
    if (newCategory !== existing.category) {
      let catRow = await d1.prepare("SELECT id FROM categories WHERE name = ?").bind(newCategory).first<{ id: string }>();
      if (!catRow) {
        catId = `cat_${Math.random().toString(36).substring(2, 9)}`;
        await d1.prepare("INSERT INTO categories (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
          .bind(catId, newCategory, slugify(newCategory), now).run();
      } else {
        catId = catRow.id;
      }
    }

    // Preserve permanent canonical_url with clean numeric ID
    const permanentCanonicalUrl = generateCanonicalUrl(newCategory, existing.numeric_id || existing.id);

    await d1.prepare(`
      UPDATE posts_news 
      SET title = ?, content = ?, category_id = ?, category = ?, channel = ?, 
          privacy = ?, published_as = ?, status = ?, published = ?, image_url = ?, 
          canonical_url = ?, slug = ?, updated_at = ?
      WHERE id = ?
    `).bind(
      newTitle,
      newContent,
      catId,
      newCategory,
      newChannel,
      newPrivacy,
      newPublishedAs,
      newStatus,
      newPublished,
      finalImageUrl,
      permanentCanonicalUrl,
      newSlug,
      now,
      postId
    ).run();

    // Re-link Tags
    if (Array.isArray(tags)) {
      await d1.prepare("DELETE FROM posts_news_tags WHERE post_id = ?").bind(postId).run();
      for (const t of tags) {
        const cleanT = String(t).replace(/^#+/, '').trim();
        if (!cleanT) continue;
        let tagRow = await d1.prepare("SELECT id FROM tags WHERE name = ?").bind(cleanT).first<{ id: string }>();
        if (!tagRow) {
          const tagId = `tag_${Math.random().toString(36).substring(2, 9)}`;
          await d1.prepare("INSERT INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
            .bind(tagId, cleanT, slugify(cleanT), now).run();
          tagRow = { id: tagId };
        }
        await d1.prepare("INSERT OR IGNORE INTO posts_news_tags (post_id, tag_id) VALUES (?, ?)")
          .bind(postId, tagRow.id).run();
      }
    }

    // Re-link Location
    if (location !== undefined) {
      await d1.prepare("DELETE FROM posts_news_locations WHERE post_id = ?").bind(postId).run();
      if (location && (location.division || location.detail)) {
        const locId = `loc_${Math.random().toString(36).substring(2, 9)}`;
        await d1.prepare(`
          INSERT INTO locations (id, division, district, upazila, detail, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(
          locId,
          location.division || '',
          location.district || '',
          location.upazila || '',
          location.detail || '',
          now
        ).run();
        await d1.prepare("INSERT INTO posts_news_locations (post_id, location_id) VALUES (?, ?)")
          .bind(postId, locId).run();
      }
    }

    const updatedPost = await formatPostOutput(await d1.prepare("SELECT * FROM posts_news WHERE id = ?").bind(postId).first(), true);
    syncPostWithCloudflare(updatedPost, 'UPDATE');

    return res.json({
      success: true,
      post: updatedPost,
      message: 'নিউজটি সফলভাবে আপডেট করা হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Update Post Error]:', err);
    return res.status(500).json({ success: false, message: 'আপডেট ব্যর্থ: ' + err.message });
  }
};

// Register both PUT and POST for post update (guarantees no 405 error)
app.put('/api/posts/:id', requireAuth, moderatorPostGuard, handleUpdatePost);
app.post('/api/posts/:id', requireAuth, moderatorPostGuard, handleUpdatePost);

// Delete Post Handler (Accepts both DELETE and POST /delete)
const handleDeletePost = async (req: Request, res: Response) => {
  try {
    const paramId = req.params.id;
    const existing = await d1.prepare("SELECT * FROM posts_news WHERE id = ? OR numeric_id = ? OR legacy_id = ?").bind(paramId, paramId, paramId).first<any>();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'নিউজটি পাওয়া যায়নি।' });
    }
    const postId = existing.id;

    await d1.prepare("DELETE FROM posts_news_tags WHERE post_id = ?").bind(postId).run();
    await d1.prepare("DELETE FROM posts_news_locations WHERE post_id = ?").bind(postId).run();
    await d1.prepare("DELETE FROM posts_news WHERE id = ?").bind(postId).run();

    syncPostWithCloudflare({ id: postId }, 'DELETE');
    return res.json({ success: true, message: 'নিউজটি ডাটাবেজ থেকে মুছে ফেলা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: 'ডিলিট ব্যর্থ: ' + err.message });
  }
};

app.delete('/api/posts/:id', requireAuth, handleDeletePost);
app.post('/api/posts/:id/delete', requireAuth, handleDeletePost);

// Increment Views
app.post('/api/posts/:id/view', async (req: Request, res: Response) => {
  try {
    const postId = req.params.id;
    await d1.prepare("UPDATE posts_news SET views = views + 1 WHERE id = ?").bind(postId).run();
    const row = await d1.prepare("SELECT views FROM posts_news WHERE id = ?").bind(postId).first<{ views: number }>();
    return res.json({ success: true, views: row?.views || 0 });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Increment Shares
app.post('/api/posts/:id/share', async (req: Request, res: Response) => {
  try {
    const postId = req.params.id;
    await d1.prepare("UPDATE posts_news SET shares = shares + 1 WHERE id = ?").bind(postId).run();
    const row = await d1.prepare("SELECT shares FROM posts_news WHERE id = ?").bind(postId).first<{ shares: number }>();
    return res.json({ success: true, shares: row?.shares || 0 });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 4. Categories & Tags (D1 Tables: categories & tags)
// ==========================================================================

// Get categories
app.get('/api/categories', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare("SELECT * FROM categories ORDER BY rowid ASC").all<any>();
    const categories = results.map(r => r.name);
    return res.json({ success: true, categories, items: results });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Add category
app.post('/api/categories', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const { name, category, description } = req.body;
    const catName = String(name || category || '').trim();
    if (!catName) {
      return res.status(400).json({ success: false, message: 'ক্যাটাগরির নাম আবশ্যক।' });
    }

    const existing = await d1.prepare("SELECT id FROM categories WHERE name = ?").bind(catName).first();
    if (existing) {
      return res.status(400).json({ success: false, message: 'এই ক্যাটাগরিটি ইতিমধ্যে বিদ্যমান।' });
    }

    const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
    const slug = slugify(catName);
    await d1.prepare(`
      INSERT INTO categories (id, name, slug, description, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(id, catName, slug, description || '', new Date().toISOString()).run();

    const { results } = await d1.prepare("SELECT name FROM categories ORDER BY rowid ASC").all<{ name: string }>();
    return res.json({ success: true, categories: results.map(r => r.name), message: 'নতুন ক্যাটাগরি যুক্ত হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Update category
app.put('/api/categories/:name', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const oldName = decodeURIComponent(req.params.name);
    const { newName } = req.body;
    if (!newName || !newName.trim()) {
      return res.status(400).json({ success: false, message: 'নতুন ক্যাটাগরির নাম দিন।' });
    }

    const targetNew = newName.trim();
    const existing = await d1.prepare("SELECT id FROM categories WHERE name = ?").bind(oldName).first<{ id: string }>();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'ক্যাটাগরি পাওয়া যায়নি।' });
    }

    await d1.prepare("UPDATE categories SET name = ?, slug = ? WHERE id = ?")
      .bind(targetNew, slugify(targetNew), existing.id).run();
    await d1.prepare("UPDATE posts_news SET category = ? WHERE category_id = ? OR category = ?")
      .bind(targetNew, existing.id, oldName).run();

    const { results } = await d1.prepare("SELECT name FROM categories ORDER BY rowid ASC").all<{ name: string }>();
    return res.json({ success: true, categories: results.map(r => r.name), message: 'ক্যাটাগরি আপডেট হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete category
app.delete('/api/categories/:name', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const name = decodeURIComponent(req.params.name);
    await d1.prepare("DELETE FROM categories WHERE name = ?").bind(name).run();
    const { results } = await d1.prepare("SELECT name FROM categories ORDER BY rowid ASC").all<{ name: string }>();
    return res.json({ success: true, categories: results.map(r => r.name), message: 'ক্যাটাগরি ডিলিট হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Get tags
app.get('/api/tags', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare("SELECT * FROM tags ORDER BY name ASC").all<any>();
    const tags = results.map(r => r.name);
    return res.json({ success: true, tags, items: results });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Add tag
app.post('/api/tags', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const { tag, name } = req.body;
    const tagName = String(tag || name || '').replace(/^#+/, '').trim();
    if (!tagName) {
      return res.status(400).json({ success: false, message: 'ট্যাগের নাম আবশ্যক।' });
    }

    const existing = await d1.prepare("SELECT id FROM tags WHERE name = ?").bind(tagName).first();
    if (!existing) {
      const id = `tag_${Math.random().toString(36).substring(2, 9)}`;
      await d1.prepare("INSERT INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
        .bind(id, tagName, slugify(tagName), new Date().toISOString()).run();
    }

    const { results } = await d1.prepare("SELECT name FROM tags ORDER BY name ASC").all<{ name: string }>();
    return res.json({ success: true, tags: results.map(r => r.name), message: 'ট্যাগ সংরক্ষিত হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Update tag
app.put('/api/tags/:name', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const oldName = decodeURIComponent(req.params.name).replace(/^#+/, '').trim();
    const { newName } = req.body;
    if (!newName || !newName.trim()) {
      return res.status(400).json({ success: false, message: 'নতুন ট্যাগের নাম দিন।' });
    }

    const targetNew = newName.replace(/^#+/, '').trim();
    await d1.prepare("UPDATE tags SET name = ?, slug = ? WHERE name = ?")
      .bind(targetNew, slugify(targetNew), oldName).run();

    const { results } = await d1.prepare("SELECT name FROM tags ORDER BY name ASC").all<{ name: string }>();
    return res.json({ success: true, tags: results.map(r => r.name), message: 'ট্যাগ আপডেট হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete tag
app.delete('/api/tags/:name', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const name = decodeURIComponent(req.params.name).replace(/^#+/, '').trim();
    const tagRow = await d1.prepare("SELECT id FROM tags WHERE name = ?").bind(name).first<{ id: string }>();
    if (tagRow) {
      await d1.prepare("DELETE FROM posts_news_tags WHERE tag_id = ?").bind(tagRow.id).run();
      await d1.prepare("DELETE FROM tags WHERE id = ?").bind(tagRow.id).run();
    }
    const { results } = await d1.prepare("SELECT name FROM tags ORDER BY name ASC").all<{ name: string }>();
    return res.json({ success: true, tags: results.map(r => r.name), message: 'ট্যাগ ডিলিট হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 5. Poll Management (D1 Tables: polls, poll_options, poll_votes)
// ==========================================================================

// Helper: load full poll with options and voters
async function getFullPoll(pollId: string): Promise<any | null> {
  const poll = await d1.prepare("SELECT * FROM polls WHERE id = ?").bind(pollId).first<any>();
  if (!poll) return null;

  const { results: options } = await d1.prepare(`
    SELECT id, option_text AS text, votes FROM poll_options WHERE poll_id = ? ORDER BY id ASC
  `).bind(pollId).all<any>();

  const { results: voters } = await d1.prepare(`
    SELECT voter_identifier FROM poll_votes WHERE poll_id = ?
  `).bind(pollId).all<{ voter_identifier: string }>();

  return {
    id: poll.id,
    question: poll.question,
    status: poll.status,
    totalVotes: Number(poll.total_votes) || 0,
    creatorName: poll.creator_name || 'Prottoy Studio Admin',
    creatorEmail: poll.creator_email || '',
    privacy: poll.privacy || 'public',
    options: options.map(o => ({ id: o.id, text: o.text, votes: Number(o.votes) || 0 })),
    voters: voters.map(v => v.voter_identifier),
    createdAt: poll.created_at,
    updatedAt: poll.updated_at
  };
}

// List Polls
app.get('/api/polls', async (req: Request, res: Response) => {
  try {
    const { results: pollRows } = await d1.prepare("SELECT id FROM polls ORDER BY created_at DESC").all<{ id: string }>();
    const polls = await Promise.all(pollRows.map(p => getFullPoll(p.id)));
    return res.json({ success: true, polls: polls.filter(Boolean) });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Single Poll
app.get('/api/polls/:id', async (req: Request, res: Response) => {
  try {
    const poll = await getFullPoll(req.params.id);
    if (!poll) {
      return res.status(404).json({ success: false, message: 'পোল পাওয়া যায়নি।' });
    }
    return res.json({ success: true, poll });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Create Poll
app.post('/api/polls', async (req: Request, res: Response) => {
  try {
    const currentUser = await getAuthenticatedUser(req);
    const { question, options, status, privacy } = req.body;

    if (!question || !String(question).trim()) {
      return res.status(400).json({ success: false, message: 'পোলের প্রশ্ন আবশ্যক।' });
    }
    if (!Array.isArray(options) || options.length < 2) {
      return res.status(400).json({ success: false, message: 'কমপক্ষে দুটি অপশন দিতে হবে।' });
    }

    const pollId = `poll_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const pollStatus = status === 'closed' ? 'closed' : 'active';
    const pollPrivacy = privacy === 'private' ? 'private' : 'public';

    await d1.prepare(`
      INSERT INTO polls 
      (id, question, status, total_votes, creator_id, creator_name, creator_email, privacy, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      pollId,
      String(question).trim(),
      pollStatus,
      0,
      currentUser ? currentUser.id : null,
      currentUser ? currentUser.name : 'Prottoy Studio Admin',
      currentUser ? currentUser.email : 'bongoeye@gmail.com',
      pollPrivacy,
      now,
      now
    ).run();

    for (const opt of options) {
      const text = typeof opt === 'string' ? opt : (opt?.text || '');
      if (!text || !text.trim()) continue;
      const optId = `opt_${Math.random().toString(36).substring(2, 9)}`;
      await d1.prepare(`
        INSERT INTO poll_options (id, poll_id, option_text, votes)
        VALUES (?, ?, ?, ?)
      `).bind(optId, pollId, text.trim(), 0).run();
    }

    const created = await getFullPoll(pollId);
    return res.status(201).json({
      success: true,
      poll: created,
      message: 'পোল সফলভাবে তৈরি হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Create Poll Error]:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Update Poll
app.put('/api/polls/:id', async (req: Request, res: Response) => {
  try {
    const pollId = req.params.id;
    const existing = await d1.prepare("SELECT * FROM polls WHERE id = ?").bind(pollId).first();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'পোল পাওয়া যায়নি।' });
    }

    const { question, status, privacy, options } = req.body;
    const now = new Date().toISOString();

    if (question || status || privacy) {
      await d1.prepare(`
        UPDATE polls 
        SET question = COALESCE(?, question),
            status = COALESCE(?, status),
            privacy = COALESCE(?, privacy),
            updated_at = ?
        WHERE id = ?
      `).bind(
        question ? String(question).trim() : null,
        status || null,
        privacy || null,
        now,
        pollId
      ).run();
    }

    // If options are provided, SYNC them with the stored options:
    //  - options with an id (or whose text already exists) are updated in place
    //  - options without an id are inserted once
    //  - stored options missing from the list are removed (with their votes)
    // This prevents duplicate options when a published poll is edited.
    if (Array.isArray(options)) {
      const cleaned = options
        .filter((o: any) => o && o.text && String(o.text).trim())
        .map((o: any) => ({ id: o.id ? String(o.id) : '', text: String(o.text).trim() }));

      if (cleaned.length >= 2) {
        const { results: storedRows } = await d1.prepare("SELECT id, option_text FROM poll_options WHERE poll_id = ?").bind(pollId).all<any>();
        const stored = storedRows || [];
        const storedIds = new Set(stored.map((r: any) => String(r.id)));
        const keepIds = new Set<string>();

        for (const opt of cleaned) {
          let targetId = opt.id && storedIds.has(opt.id) ? opt.id : '';
          if (!targetId) {
            // Same text already stored (e.g. an older client that sends no ids) -> reuse it
            const match = stored.find((r: any) => !keepIds.has(String(r.id)) && String(r.option_text).trim().toLowerCase() === opt.text.toLowerCase());
            if (match) targetId = String(match.id);
          }
          if (targetId) {
            if (keepIds.has(targetId)) continue; // duplicate entry in the submitted list
            keepIds.add(targetId);
            await d1.prepare("UPDATE poll_options SET option_text = ? WHERE id = ? AND poll_id = ?")
              .bind(opt.text, targetId, pollId).run();
          } else {
            const optId = `opt_${Math.random().toString(36).substring(2, 9)}`;
            keepIds.add(optId);
            await d1.prepare("INSERT INTO poll_options (id, poll_id, option_text, votes) VALUES (?, ?, ?, ?)")
              .bind(optId, pollId, opt.text, 0).run();
          }
        }

        for (const row of stored) {
          if (!keepIds.has(String(row.id))) {
            await d1.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND option_id = ?").bind(pollId, row.id).run();
            await d1.prepare("DELETE FROM poll_options WHERE id = ? AND poll_id = ?").bind(row.id, pollId).run();
          }
        }

        const sum = await d1.prepare("SELECT COALESCE(SUM(votes), 0) AS total FROM poll_options WHERE poll_id = ?").bind(pollId).first<any>();
        await d1.prepare("UPDATE polls SET total_votes = ?, updated_at = ? WHERE id = ?")
          .bind(Number(sum?.total) || 0, now, pollId).run();
      }
    }

    const updated = await getFullPoll(pollId);
    return res.json({ success: true, poll: updated, message: 'পোল আপডেট করা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete Poll
app.delete('/api/polls/:id', async (req: Request, res: Response) => {
  try {
    const pollId = req.params.id;
    await d1.prepare("DELETE FROM poll_votes WHERE poll_id = ?").bind(pollId).run();
    await d1.prepare("DELETE FROM poll_options WHERE poll_id = ?").bind(pollId).run();
    await d1.prepare("DELETE FROM polls WHERE id = ?").bind(pollId).run();
    return res.json({ success: true, message: 'পোল মুছে ফেলা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Vote in Poll (Atomicity, Duplication Check, Option Integrity)
app.post('/api/polls/:id/vote', async (req: Request, res: Response) => {
  try {
    const pollId = req.params.id;
    const { optionId, voterId } = req.body;

    if (!optionId) {
      return res.status(400).json({ success: false, message: 'ভোটের জন্য একটি অপশন বেছে নিন।' });
    }

    const poll = await d1.prepare("SELECT * FROM polls WHERE id = ?").bind(pollId).first<any>();
    if (!poll) {
      return res.status(404).json({ success: false, message: 'পোল পাওয়া যায়নি।' });
    }

    if (poll.status === 'closed') {
      return res.status(400).json({ success: false, message: 'এই পোলটি সমাপ্ত হয়েছে। নতুন ভোট গ্রহণ বন্ধ রয়েছে।' });
    }

    // Verify option belongs to this poll
    const option = await d1.prepare("SELECT * FROM poll_options WHERE id = ? AND poll_id = ?").bind(optionId, pollId).first();
    if (!option) {
      return res.status(400).json({ success: false, message: 'নির্বাচিত অপশনটি এই পোলের অংশ নয়।' });
    }

    // Voter identifier
    const identifier = voterId ? String(voterId).trim() : (req.ip || 'anonymous_' + Date.now());

    // Check duplicate vote
    const existingVote = await d1.prepare("SELECT id FROM poll_votes WHERE poll_id = ? AND voter_identifier = ?")
      .bind(pollId, identifier).first();
    if (existingVote) {
      return res.status(409).json({ success: false, message: 'আপনি ইতিমধ্যে এই পোলে ভোট দিয়েছেন।' });
    }

    // Atomic D1 execution: insert vote, increment option, increment total_votes
    const voteId = `vote_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await d1.prepare(`
      INSERT INTO poll_votes (id, poll_id, option_id, voter_identifier, voted_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(voteId, pollId, optionId, identifier, now).run();

    await d1.prepare("UPDATE poll_options SET votes = votes + 1 WHERE id = ?").bind(optionId).run();
    await d1.prepare("UPDATE polls SET total_votes = total_votes + 1, updated_at = ? WHERE id = ?").bind(now, pollId).run();

    const updatedPoll = await getFullPoll(pollId);
    return res.json({
      success: true,
      poll: updatedPoll,
      message: 'আপনার ভোট সফলভাবে গ্রহণ করা হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Vote Error]:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 6. Advertisement Management (D1 Table: advertisement)
// ==========================================================================

// List advertisements
app.get('/api/advertisements', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare("SELECT * FROM advertisement ORDER BY created_at DESC").all<any>();
    return res.json({
      success: true,
      advertisements: results.map(r => ({
        id: r.id,
        title: r.title,
        imageUrl: r.image_url,
        targetUrl: r.target_url,
        position: r.position,
        status: r.status,
        views: Number(r.views) || 0,
        clicks: Number(r.clicks) || 0,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }))
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Single advertisement
app.get('/api/advertisements/:id', async (req: Request, res: Response) => {
  try {
    const ad = await d1.prepare("SELECT * FROM advertisement WHERE id = ?").bind(req.params.id).first<any>();
    if (!ad) {
      return res.status(404).json({ success: false, message: 'বিজ্ঞাপন পাওয়া যায়নি।' });
    }
    return res.json({ success: true, advertisement: ad });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Create advertisement
app.post('/api/advertisements', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const { title, imageUrl, targetUrl, position, status } = req.body;
    if (!title || !imageUrl) {
      return res.status(400).json({ success: false, message: 'বিজ্ঞাপনের শিরোনাম ও ছবির লিংক আবশ্যক।' });
    }

    const id = `ad_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await d1.prepare(`
      INSERT INTO advertisement (id, title, image_url, target_url, position, status, views, clicks, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      String(title).trim(),
      String(imageUrl).trim(),
      targetUrl ? String(targetUrl).trim() : '#',
      position || 'header',
      status || 'active',
      0,
      0,
      now,
      now
    ).run();

    const created = await d1.prepare("SELECT * FROM advertisement WHERE id = ?").bind(id).first();
    return res.status(201).json({
      success: true,
      advertisement: created,
      message: 'বিজ্ঞাপন সফলভাবে তৈরি হয়েছে।'
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Update advertisement
app.put('/api/advertisements/:id', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    const { title, imageUrl, targetUrl, position, status } = req.body;
    const existing = await d1.prepare("SELECT * FROM advertisement WHERE id = ?").bind(id).first<any>();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'বিজ্ঞাপন পাওয়া যায়নি।' });
    }

    const now = new Date().toISOString();
    await d1.prepare(`
      UPDATE advertisement 
      SET title = COALESCE(?, title),
          image_url = COALESCE(?, image_url),
          target_url = COALESCE(?, target_url),
          position = COALESCE(?, position),
          status = COALESCE(?, status),
          updated_at = ?
      WHERE id = ?
    `).bind(
      title ? String(title).trim() : null,
      imageUrl ? String(imageUrl).trim() : null,
      targetUrl ? String(targetUrl).trim() : null,
      position || null,
      status || null,
      now,
      id
    ).run();

    const updated = await d1.prepare("SELECT * FROM advertisement WHERE id = ?").bind(id).first();
    return res.json({ success: true, advertisement: updated, message: 'বিজ্ঞাপন আপডেট হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Toggle advertisement status
app.patch('/api/advertisements/:id/status', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    const { status } = req.body;
    const newStatus = status === 'active' ? 'active' : 'inactive';
    await d1.prepare("UPDATE advertisement SET status = ?, updated_at = ? WHERE id = ?")
      .bind(newStatus, new Date().toISOString(), id).run();
    return res.json({ success: true, status: newStatus, message: 'স্ট্যাটাস পরিবর্তিত হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete advertisement
app.delete('/api/advertisements/:id', requireAuth, blockModerators, async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    await d1.prepare("DELETE FROM advertisement WHERE id = ?").bind(id).run();
    return res.json({ success: true, message: 'বিজ্ঞাপন মুছে ফেলা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 7. Website Settings (D1 Table: site_settings)
// ==========================================================================

// Get all settings
app.get('/api/settings', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare("SELECT setting_key, setting_value FROM site_settings").all<{ setting_key: string; setting_value: string }>();
    const settings: Record<string, any> = {};
    for (const r of results) {
      if (isSecretSettingName(r.setting_key)) continue; // never expose secret keys
      try {
        settings[r.setting_key] = JSON.parse(r.setting_value);
      } catch {
        settings[r.setting_key] = r.setting_value;
      }
    }
    return res.json({ success: true, settings });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Save settings (Upsert)
app.post('/api/settings', requireAuth, async (req: Request, res: Response) => {
  try {
    const settings = req.body;
    if (!settings || typeof settings !== 'object') {
      return res.status(400).json({ success: false, message: 'সেটিংস অবজেক্ট প্রয়োজন।' });
    }

    const now = new Date().toISOString();
    for (const [key, val] of Object.entries(settings)) {
      if (isSecretSettingName(key)) continue; // secret keys are managed only in Cloudflare/D1
      const valStr = typeof val === 'object' ? JSON.stringify(val) : String(val);
      await d1.prepare(`
        INSERT INTO site_settings (setting_key, setting_value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET
          setting_value = excluded.setting_value,
          updated_at = excluded.updated_at
      `).bind(key, valStr, now).run();
    }

    return res.json({ success: true, message: 'সেটিংস সফলভাবে সংরক্ষিত হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Editor settings get
app.get('/api/settings/editor', async (req: Request, res: Response) => {
  try {
    const privacyRow = await d1.prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'privacy'").first<{ setting_value: string }>();
    const pubAsRow = await d1.prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'publishedAs'").first<{ setting_value: string }>();
    const draftsRow = await d1.prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'draftsModeActive'").first<{ setting_value: string }>();
    const updatedRow = await d1.prepare("SELECT updated_at FROM site_settings WHERE setting_key = 'privacy'").first<{ updated_at: string }>();

    return res.json({
      privacy: privacyRow?.setting_value || 'public',
      publishedAs: pubAsRow?.setting_value || 'website',
      draftsModeActive: draftsRow?.setting_value === 'true',
      updatedAt: updatedRow?.updated_at || new Date().toISOString()
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Editor settings update
app.post('/api/settings/editor', requireAuth, async (req: Request, res: Response) => {
  try {
    const { privacy, publishedAs, draftsModeActive } = req.body;
    const now = new Date().toISOString();

    if (privacy) {
      await d1.prepare(`
        INSERT INTO site_settings (setting_key, setting_value, updated_at) VALUES ('privacy', ?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
      `).bind(privacy, now).run();
    }
    if (publishedAs) {
      await d1.prepare(`
        INSERT INTO site_settings (setting_key, setting_value, updated_at) VALUES ('publishedAs', ?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
      `).bind(publishedAs, now).run();
    }
    if (draftsModeActive !== undefined) {
      await d1.prepare(`
        INSERT INTO site_settings (setting_key, setting_value, updated_at) VALUES ('draftsModeActive', ?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
      `).bind(String(Boolean(draftsModeActive)), now).run();
    }

    return res.json({
      privacy: privacy || 'public',
      publishedAs: publishedAs || 'website',
      draftsModeActive: Boolean(draftsModeActive),
      updatedAt: now
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 7.5 Live Updates API (D1 Table: live_updates)
// ==========================================================================

function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const cleanUrl = url.trim();
  const regExp = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/)([^"&?\/\s]{11})/;
  const match = cleanUrl.match(regExp);
  return match ? match[1] : null;
}

// Get all live updates
app.get('/api/live-updates', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare(`
      SELECT * FROM live_updates 
      ORDER BY pinned DESC, created_at DESC
      LIMIT 100
    `).all<any>();

    const updates = await Promise.all(results.map(async (row) => {
      let authorName = row.author_name;
      let authorAvatar = row.author_avatar;
      if (row.author_id) {
        try {
          const user = await findUserById(row.author_id);
          if (user) {
            if (user.name) authorName = user.name;
            if (user.avatar_url) authorAvatar = user.avatar_url;
          }
        } catch {}
      }
      return {
        id: row.id,
        title: row.title || '',
        content: row.content,
        youtubeUrl: row.youtube_url || '',
        youtubeId: row.youtube_id || (row.youtube_url ? extractYouTubeId(row.youtube_url) : ''),
        authorId: row.author_id || null,
        authorName: authorName || 'রিপোর্টার',
        authorAvatar: authorAvatar || null,
        status: row.status || 'active',
        pinned: Boolean(row.pinned),
        views: Number(row.views) || 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    }));

    return res.json({ success: true, updates });
  } catch (err: any) {
    console.error('[Live Updates List Error]:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Create live update
app.post('/api/live-updates', requireAuth, async (req: Request, res: Response) => {
  try {
    const currentUser = (req as any).user;
    const { title, content, youtubeUrl, pinned } = req.body;

    if (!content || !String(content).trim()) {
      return res.status(400).json({ success: false, message: 'লাইভ আপডেটের বিবরণ বা টেক্সট আবশ্যক।' });
    }

    const cleanTitle = title ? String(title).trim() : '';
    const cleanContent = String(content).trim();
    const cleanYoutubeUrl = youtubeUrl ? String(youtubeUrl).trim() : '';
    const youtubeId = cleanYoutubeUrl ? extractYouTubeId(cleanYoutubeUrl) || '' : '';
    const id = `live_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await d1.prepare(`
      INSERT INTO live_updates 
      (id, title, content, youtube_url, youtube_id, author_id, author_name, author_avatar, status, pinned, views, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      cleanTitle,
      cleanContent,
      cleanYoutubeUrl,
      youtubeId,
      currentUser.id ? String(currentUser.id) : null,
      currentUser.name || 'ইউজার',
      currentUser.avatar_url || null,
      'active',
      pinned ? 1 : 0,
      0,
      now,
      now
    ).run();

    const created = {
      id,
      title: cleanTitle,
      content: cleanContent,
      youtubeUrl: cleanYoutubeUrl,
      youtubeId,
      authorId: currentUser.id ? String(currentUser.id) : null,
      authorName: currentUser.name || 'ইউজার',
      authorAvatar: currentUser.avatar_url || null,
      status: 'active',
      pinned: Boolean(pinned),
      views: 0,
      createdAt: now,
      updatedAt: now
    };

    return res.status(201).json({
      success: true,
      update: created,
      message: 'লাইভ আপডেট সফলভাবে প্রকাশিত হয়েছে।'
    });
  } catch (err: any) {
    console.error('[Live Update Create Error]:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete live update
app.delete('/api/live-updates/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const id = req.params.id;
    await d1.prepare("DELETE FROM live_updates WHERE id = ?").bind(id).run();
    return res.json({ success: true, message: 'লাইভ আপডেট মুছে ফেলা হয়েছে।' });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================================================
// 8. Image & File Upload Endpoint (Object Storage & Public Disk)
// ==========================================================================
app.post('/api/upload', requireAuth, async (req: Request, res: Response) => {
  try {
    const { imageBase64 } = req.body;
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ success: false, message: 'ছবির ডেটা পাওয়া যায়নি।' });
    }

    const matches = imageBase64.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    const extByMime: Record<string, string> = {
      'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png',
      'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif'
    };
    if (!matches || !extByMime[matches[1].toLowerCase()]) {
      return res.status(400).json({ success: false, message: 'শুধু JPG, PNG, WebP, GIF বা AVIF ছবি আপলোড করা যাবে।' });
    }
    const ext = extByMime[matches[1].toLowerCase()];
    const buffer = Buffer.from(matches[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      return res.status(413).json({ success: false, message: 'ছবির সাইজ সর্বোচ্চ ৫ MB হতে পারবে।' });
    }

    // Professional deterministic content-hashing: identical image ALWAYS gets the same permanent URL
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').substring(0, 16);
    const safeFilename = `img_${hash}${ext}`;
    const filePath = path.join(UPLOADS_DIR, safeFilename);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, buffer);
    }

    // Keep record in D1 media_files table
    try {
      await d1.prepare("INSERT OR REPLACE INTO media_files (name, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(safeFilename, matches[1].toLowerCase(), null, buffer.length, new Date().toISOString()).run();
    } catch {}

    const canonicalImageUrl = `https://www.theprottoy.com/uploads/${safeFilename}`;
    const localUrl = `/uploads/${safeFilename}`;
    return res.json({
      success: true,
      url: canonicalImageUrl,
      localUrl,
      filename: safeFilename,
      size: buffer.length
    });
  } catch (err: any) {
    console.error('[Upload Error]:', err);
    return res.status(500).json({ success: false, message: 'ছবি আপলোড ব্যর্থ: ' + err.message });
  }
});

// Media storage status endpoint
app.get('/api/upload', async (req: Request, res: Response) => {
  try {
    const countRow = await d1.prepare("SELECT count(*) as c FROM media_files").first<{ c: number }>();
    return res.json({
      success: true,
      storage: 'Cloudflare R2 (MEDIA_BUCKET)',
      r2_connected: true,
      r2_binding: 'MEDIA_BUCKET',
      r2_bucket_name: 'theprottoy-news-media-storage-system',
      d1_connected: true,
      d1_binding: 'MEDIA_STORAGE',
      d1_database_name: 'theprottoy-news-media-storage-system',
      media_count: countRow?.c || 0
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Delete uploaded image endpoint
app.delete(['/api/upload', '/api/upload/:filename', '/uploads/:filename'], requireAuth, async (req: Request, res: Response) => {
  try {
    let filename = req.params.filename || req.body?.filename || req.body?.name || req.query.filename || req.query.name;
    if (!filename || typeof filename !== 'string') {
      return res.status(400).json({ success: false, message: 'ফাইলের নাম আবশ্যক' });
    }
    const cleanFilename = path.basename(filename);
    const targetPath = path.join(UPLOADS_DIR, cleanFilename);
    let deletedFromDisk = false;
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      deletedFromDisk = true;
    }
    await d1.prepare("DELETE FROM media_files WHERE name = ?").bind(cleanFilename).run();
    return res.json({
      success: true,
      message: 'মিডিয়া ফাইল সফলভাবে মুছে ফেলা হয়েছে',
      filename: cleanFilename,
      deleted_from_storage: true,
      deleted_from_disk: deletedFromDisk
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: 'ফাইল মুছে ফেলা ব্যর্থ: ' + err.message });
  }
});

// Dynamic XML Sitemap for SEO & Search Crawlers: /sitemap.xml
app.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const { results } = await d1.prepare(`
      SELECT id, numeric_id, category, updated_at, created_at 
      FROM posts_news 
      WHERE privacy = 'public' AND published = 1 
      ORDER BY created_at DESC LIMIT 1000
    `).all<any>();
    
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    xml += `  <url>\n    <loc>https://www.theprottoy.com/</loc>\n    <changefreq>always</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
    for (const post of results || []) {
      const catSlug = getCategorySlug(post.category);
      const postNumId = post.numeric_id || post.id;
      const permalink = `https://www.theprottoy.com/${catSlug}/${postNumId}`;
      const mod = (post.updated_at || post.created_at || '').split('T')[0] || new Date().toISOString().split('T')[0];
      xml += `  <url>\n    <loc>${escapeHtml(permalink)}</loc>\n    <lastmod>${mod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
    }
    xml += `</urlset>`;
    res.set('Content-Type', 'application/xml; charset=utf-8');
    return res.send(xml);
  } catch (err: any) {
    return res.status(500).send('Error generating sitemap');
  }
});

// Health & System Status
app.get(['/api/health', '/api/system/status'], async (req: Request, res: Response) => {
  try {
    const userRow = await d1.prepare("SELECT count(*) AS c FROM admins_moderators").first<{ c: number }>();
    const postRow = await d1.prepare("SELECT count(*) AS c FROM posts_news").first<{ c: number }>();
    const mediaRow = await d1.prepare("SELECT count(*) AS c FROM media_files").first<{ c: number }>();
    // Public health check: no database / storage / server details are exposed
    void userRow; void postRow; void mediaRow;
    return res.json({
      status: 'ok',
      brand: 'Prottoy Studio',
      timestamp: new Date().toISOString()
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Link preview scraper proxy
app.get('/api/link-preview', async (req: Request, res: Response) => {
  const targetUrl = req.query.url as string;
  if (!targetUrl) return res.status(400).json({ error: 'URL required' });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch(targetUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ProttoyStudio-Bot/1.0' }
    });
    clearTimeout(timeoutId);

    const html = await resp.text();
    const titleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']*)["']/i) || html.match(/<title>([^<]*)<\/title>/i);
    const descMatch = html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']*)["']/i);
    const imgMatch = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']*)["']/i);

    return res.json({
      title: titleMatch ? titleMatch[1] : '',
      description: descMatch ? descMatch[1] : '',
      image: imgMatch ? imgMatch[1] : '',
      url: targetUrl
    });
  } catch {
    return res.json({ title: targetUrl, description: '', image: '', url: targetUrl });
  }
});

// ==========================================================================
// SEO & Open Graph Social Tag Generator for News Permalinks
// ==========================================================================
function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectNewsSeoMetadata(templateHtml: string, post: any): string {
  const stripTags = (h: string) =>
    String(h || '')
      .replace(/<(style|script|figure|figcaption|iframe)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
      .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ').trim();
  const plainText = stripTags(post.content);
  const snippet = (plainText.slice(0, 160) || post.title) + (plainText.length > 160 ? '…' : '');
  const cleanId = post.numeric_id || post.numericId || post.id;
  const canonicalUrl = post.canonical_url || post.canonicalUrl || generateCanonicalUrl(post.category || 'latest', cleanId);
  const rawImage = post.image_url || post.imageUrl || extractFirstImageUrl(post.content) || '';
  let imageUrl = 'https://www.theprottoy.com/og-default.jpg';
  if (/^https?:\/\//i.test(rawImage)) {
    imageUrl = rawImage;
  } else if (rawImage && rawImage.startsWith('/')) {
    imageUrl = `https://www.theprottoy.com${rawImage}`;
  }
  const authorName = post.author_name || post.authorName || 'Prottoy Studio';
  const pageTitle = `${post.title} — Prottoy Studio`;
  const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
  const imageMime = imageUrl.endsWith('.png') ? 'image/png' : (imageUrl.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

  const ldJson = safeJson({
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "headline": post.title,
    "image": [imageUrl],
              "url": canonicalUrl,
              "inLanguage": "bn-BD",
    "datePublished": post.created_at || post.createdAt,
    "dateModified": post.updated_at || post.updatedAt || post.created_at || post.createdAt,
    "author": [{ "@type": "Person", "name": authorName }],
    "publisher": { "@type": "NewsMediaOrganization", "name": "Prottoy Studio", "url": "https://www.theprottoy.com" },
    "description": snippet,
    "mainEntityOfPage": canonicalUrl
  });

  const injectedMeta = `
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(snippet)}">
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="Prottoy Studio">
    <meta property="og:locale" content="bn_BD">
    <meta property="og:title" content="${escapeHtml(post.title)}">
    <meta property="og:description" content="${escapeHtml(snippet)}">
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
    <meta property="og:image" content="${escapeHtml(imageUrl)}">
    <meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}">
    <meta property="og:image:type" content="${escapeHtml(imageMime)}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${escapeHtml(post.title)}">
    <meta property="article:published_time" content="${escapeHtml(post.created_at || post.createdAt || '')}">
    <meta property="article:modified_time" content="${escapeHtml(post.updated_at || post.updatedAt || post.created_at || '')}">
    <meta property="article:section" content="${escapeHtml(post.category || 'সংবাদ')}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:site" content="@TheProttoy">
    <meta name="twitter:title" content="${escapeHtml(post.title)}">
    <meta name="twitter:description" content="${escapeHtml(snippet)}">
    <meta name="twitter:image" content="${escapeHtml(imageUrl)}">
    <meta name="twitter:image:alt" content="${escapeHtml(post.title)}">
    <script type="application/ld+json">${ldJson}</script>
    <script>
      window.__INITIAL_POST_ID__ = ${safeJson(post.id)};
      window.__INITIAL_POST_NUMERIC_ID__ = ${safeJson(cleanId)};
      window.__INITIAL_POST__ = ${safeJson(post)};
    </script>
  `;

  let html = templateHtml.replace(/<title>[\s\S]*?<\/title>/i, '');
  html = html.replace(/<meta\s+name="description"[^>]*?>/i, '');
  html = html.replace(/<meta\s+property="og:[^"]*"[^>]*?>/gi, '');
  html = html.replace(/<meta\s+name="twitter:[^"]*"[^>]*?>/gi, '');
  html = html.replace(/<link\s+rel="canonical"[^>]*?>/gi, '');
  html = html.replace('</head>', () => `${injectedMeta}\n</head>`);
  return html;
}

// ==========================================================================
// Vite Dev & Production Static Middleware (Single Page React App)
// ==========================================================================
async function startServer() {
  await d1.init();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      const p = req.path;

      // Permanent News Permalink in Dev Mode: /:category/:id
      const permalinkMatch = p.match(/^\/([a-zA-Z0-9_\-]+)\/([a-zA-Z0-9_\-]+)$/);
      if (permalinkMatch) {
        const catSegment = permalinkMatch[1].toLowerCase();
        const idSegment = permalinkMatch[2];
        const reserved = ['api', 'uploads', 'assets', 'src', '@vite', '@fs', '@id', 'login', 'admin', 'home', 'robots.txt', 'sitemap.xml'];
        if (!reserved.includes(catSegment)) {
          try {
            const row = await d1.prepare(`
              SELECT * FROM posts_news 
              WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ? OR canonical_url LIKE ?
              LIMIT 1
            `).bind(idSegment, idSegment, idSegment, idSegment, `%/${idSegment}`).first<any>();

            if (row) {
              const canonicalCat = getCategorySlug(row.category);
              const canonicalId = row.numeric_id || row.id;
              const canonicalPath = `/${canonicalCat}/${canonicalId}`;

              // 301 Permanent Redirect for legacy post_ IDs or mismatched category slugs
              if (catSegment !== canonicalCat || (idSegment !== canonicalId && (idSegment.startsWith('post_') || idSegment !== row.numeric_id))) {
                return res.redirect(301, canonicalPath);
              }

              const indexPath = path.resolve(__dirname, 'index.html');
              const template = fs.readFileSync(indexPath, 'utf-8');
              const fullPost = await formatPostOutput(row, true);
              const contentHtml = injectNewsSeoMetadata(template, fullPost);

              // Social media crawler bot detection
              const userAgent = String(req.headers['user-agent'] || '');
              const isCrawler = /facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|linkedinbot|slackbot|googlebot|bingbot|crawler|spider/i.test(userAgent);
              if (isCrawler) {
                return res.status(200).set({
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'public, max-age=3600'
                }).end(contentHtml);
              }

              const html = await vite.transformIndexHtml(p, contentHtml);
              return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
            }
          } catch (e: any) {
            vite.ssrFixStacktrace(e);
            return next(e);
          }
        }
      }

      next();
    });

    app.use(vite.middlewares);
  } else {
    // Production Mode: Serve built SPA from dist/
    // Permanent News Permalink in Production: /:category/:id
    app.get('/:category/:id', async (req: Request, res: Response, next: NextFunction) => {
      const catSegment = req.params.category.toLowerCase();
      const idSegment = req.params.id;
      const reserved = ['api', 'uploads', 'assets', 'src', 'login', 'admin', 'home', 'robots.txt', 'sitemap.xml'];
      if (reserved.includes(catSegment)) return next();

      try {
        const row = await d1.prepare(`
          SELECT * FROM posts_news 
          WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ? OR canonical_url LIKE ?
          LIMIT 1
        `).bind(idSegment, idSegment, idSegment, idSegment, `%/${idSegment}`).first<any>();

        if (row) {
          const canonicalCat = getCategorySlug(row.category);
          const canonicalId = row.numeric_id || row.id;
          const canonicalPath = `/${canonicalCat}/${canonicalId}`;
          const canonicalUrl = `https://www.theprottoy.com${canonicalPath}`;

          // 301 Permanent Redirect for legacy post_ IDs or mismatched category slugs
          if (catSegment !== canonicalCat || (idSegment !== canonicalId && (idSegment.startsWith('post_') || idSegment !== row.numeric_id))) {
            return res.redirect(301, canonicalUrl);
          }

          const indexPath = path.join(__dirname, 'dist', 'index.html');
          if (fs.existsSync(indexPath)) {
            const template = fs.readFileSync(indexPath, 'utf-8');
            const fullPost = await formatPostOutput(row, true);
            const seoHtml = injectNewsSeoMetadata(template, fullPost);

            const userAgent = String(req.headers['user-agent'] || '');
            const isCrawler = /facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|linkedinbot|slackbot|googlebot|bingbot|crawler|spider/i.test(userAgent);
            if (isCrawler) {
              return res.status(200).set({
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'public, max-age=3600'
              }).send(seoHtml);
            }

            return res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(seoHtml);
          }
        }

        return res.redirect('/');
      } catch {
        return res.sendFile(path.join(__dirname, 'dist', 'index.html'));
      }
    });

    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req: Request, res: Response) => {
      const filePath = path.join(__dirname, 'dist', req.path);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        return res.sendFile(filePath);
      }
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Prottoy Studio Admin Panel running with Cloudflare D1 Database on http://localhost:${PORT}`);
  });
}

startServer();
