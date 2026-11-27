/**
 * Cloudflare Worker Backend for Prottoy Studio Admin Panel & Homepage
 * Production Backend directly integrated with Cloudflare D1 Database
 */

const USER_PANEL_URL = "https://news724media-theprottoy-world-999.techlimited-org.workers.dev";
const COOKIE_NAME = "bongoeye_auth_session";

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS, PATCH",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Auth, Cookie, Cache-Control, Pragma",
    "Access-Control-Expose-Headers": "Set-Cookie",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonResponse(data, status = 200, cors = {}, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      "Pragma": "no-cache",
      "Expires": "0",
      ...cors,
      ...extraHeaders
    },
  });
}

const DB_NOT_CONNECTED_MSG = "ক্লাউডফ্লেয়ার D1 ডাটাবেজ বাইন্ডিং সংযুক্ত পাওয়া যায়নি (Database not connected)। Cloudflare Dashboard-এ Worker বা Pages-এর Settings -> Bindings-এ 'MEDIA_STORAGE' নামে 'theprottoy-news-media-storage-system' ডাটাবেজটি Bind করুন।";

function isD1Database(target) {
  return !!(target && typeof target === "object" && (
    typeof target.prepare === "function" ||
    typeof target.batch === "function" ||
    typeof target.exec === "function" ||
    typeof target.dump === "function"
  ));
}

function getDatabase(env) {
  if (!env || typeof env !== "object") return null;

  // 1. Check all standard and known binding names (MEDIA_STORAGE prioritized)
  const directNames = [
    "MEDIA_STORAGE", "MEDIA-STORAGE", "media_storage", "media-storage",
    "theprottoy-news-media-storage-system", "theprottoy_news_media_storage_system",
    "DB", "db", "bongoeye-db", "bongoeye_db", "BONGOEYE_DB",
    "bongoeye", "BONGOEYE", "DATABASE", "database",
    "d1", "D1", "d1_database", "D1_DATABASE",
    "FM", "fm", "prod_db", "PROD_DB", "sqlite", "SQLITE"
  ];

  for (const name of directNames) {
    try {
      const target = env[name];
      if (isD1Database(target)) return target;
    } catch {}
  }

  // 2. Scan all properties in env
  try {
    const allKeys = Object.getOwnPropertyNames(env);
    for (const key of allKeys) {
      try {
        const val = env[key];
        if (isD1Database(val)) return val;
      } catch {}
    }
  } catch {}

  // 3. Scan globalThis if defined
  if (typeof globalThis !== "undefined") {
    for (const name of directNames) {
      try {
        const target = globalThis[name];
        if (isD1Database(target)) return target;
      } catch {}
    }
  }

  return null;
}

// Safe parameter binder to prevent Cloudflare D1 SQLITE_MISMATCH from undefined/boolean types
function safeBind(stmt, ...params) {
  const sanitized = params.map(p => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
  return stmt.bind(...sanitized);
}

// Helper: Parse cookie from Cloudflare Worker Request
function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

// Safe user search by ID supporting both INTEGER primary key and legacy TEXT IDs
async function findUserById(db, id) {
  if (id === undefined || id === null) return null;
  const strId = String(id).trim();
  const numId = Number(strId);
  
  if (!isNaN(numId) && Number.isInteger(numId) && numId > 0) {
    try {
      const u = await safeBind(db.prepare("SELECT * FROM admins_moderators WHERE id = ?"), numId).first();
      if (u) return u;
    } catch {}
  }
  
  try {
    const u = await safeBind(db.prepare("SELECT * FROM admins_moderators WHERE id = ?"), strId).first();
    if (u) return u;
  } catch {}
  
  return null;
}

let d1Initialized = false;
let d1InitError = null;

async function ensureTables(db) {
  if (d1Initialized || !db) return;
  try {
    // 1. Safe handling of any leftover admins_moderators_fix table from previous migrations
    try {
      const fixCheck = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admins_moderators_fix'").first();
      if (fixCheck) {
        const mainCheck = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='admins_moderators'").first();
        if (mainCheck) {
          const mainCount = (await db.prepare("SELECT count(*) as c FROM admins_moderators").first())?.c || 0;
          if (mainCount > 0) {
            await db.prepare("DROP TABLE IF EXISTS admins_moderators_fix").run();
            console.log("[D1 Maintenance] Cleaned up temporary admins_moderators_fix table.");
          }
        } else {
          await db.prepare("ALTER TABLE admins_moderators_fix RENAME TO admins_moderators").run();
        }
      }
    } catch (fixErr) {
      console.warn("[D1 Maintenance] Notice during fix table check:", fixErr.message);
    }

    // 2. Ensure canonical admins_moderators table exists (INTEGER PRIMARY KEY AUTOINCREMENT)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS admins_moderators (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'moderator',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        salt TEXT,
        phone TEXT DEFAULT '',
        avatar_url TEXT DEFAULT NULL,
        approved_at TEXT DEFAULT NULL,
        approved_by TEXT DEFAULT NULL,
        last_login TEXT DEFAULT NULL
      )
    `).run();

    try {
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_admins_moderators_email ON admins_moderators(email)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_admins_moderators_status ON admins_moderators(status)").run();
    } catch {}

    // 3. Safe, non-destructive Column Migration for admins_moderators
    try {
      const adminCols = await db.prepare("PRAGMA table_info(admins_moderators)").all();
      if (adminCols && adminCols.results) {
        const colNames = adminCols.results.map(c => c.name.toLowerCase());
        const missingCols = [
          { name: "salt", def: "TEXT" },
          { name: "phone", def: "TEXT DEFAULT ''" },
          { name: "avatar_url", def: "TEXT DEFAULT NULL" },
          { name: "approved_at", def: "TEXT DEFAULT NULL" },
          { name: "approved_by", def: "TEXT DEFAULT NULL" },
          { name: "last_login", def: "TEXT DEFAULT NULL" },
          { name: "role", def: "TEXT NOT NULL DEFAULT 'moderator'" },
          { name: "status", def: "TEXT NOT NULL DEFAULT 'pending'" },
          { name: "created_at", def: "DATETIME DEFAULT CURRENT_TIMESTAMP" }
        ];

        for (const col of missingCols) {
          if (!colNames.includes(col.name.toLowerCase())) {
            console.log(`[D1 Migration] Adding column ${col.name} to admins_moderators...`);
            try {
              await db.prepare(`ALTER TABLE admins_moderators ADD COLUMN ${col.name} ${col.def}`).run();
            } catch (addErr) {
              console.warn(`[D1 Migration] Could not add column ${col.name}:`, addErr.message);
            }
          }
        }
      }
    } catch (colErr) {
      console.warn("[D1 Migration] admins_moderators column inspection notice:", colErr.message);
    }

    // 4. Ensure sessions table exists & is properly structured
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )
    `).run();

    try {
      const sessCols = await db.prepare("PRAGMA table_info(sessions)").all();
      if (sessCols && sessCols.results) {
        const colNames = sessCols.results.map(c => c.name.toLowerCase());
        if (!colNames.includes("user_id")) {
          try {
            await db.prepare("ALTER TABLE sessions ADD COLUMN user_id TEXT").run();
          } catch {}
          if (colNames.includes("userid")) {
            try {
              await db.prepare("UPDATE sessions SET user_id = userId WHERE user_id IS NULL").run();
            } catch {}
          }
        }
        if (!colNames.includes("email")) {
          try { await db.prepare("ALTER TABLE sessions ADD COLUMN email TEXT").run(); } catch {}
        }
        if (!colNames.includes("role")) {
          try { await db.prepare("ALTER TABLE sessions ADD COLUMN role TEXT").run(); } catch {}
        }
        if (!colNames.includes("status")) {
          try { await db.prepare("ALTER TABLE sessions ADD COLUMN status TEXT").run(); } catch {}
        }
        if (!colNames.includes("created_at")) {
          try { await db.prepare("ALTER TABLE sessions ADD COLUMN created_at TEXT").run(); } catch {}
        }
        if (!colNames.includes("expires_at")) {
          try { await db.prepare("ALTER TABLE sessions ADD COLUMN expires_at TEXT").run(); } catch {}
        }
      }
    } catch (sessErr) {
      console.warn("[D1 Migration] sessions migration notice:", sessErr.message);
    }

    // 5. Ensure categories, tags, locations tables
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        created_at TEXT NOT NULL
      )
    `).run();
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug)").run(); } catch {}

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )
    `).run();
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_tags_slug ON tags(slug)").run(); } catch {}

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS locations (
        id TEXT PRIMARY KEY,
        division TEXT DEFAULT '',
        district TEXT DEFAULT '',
        upazila TEXT DEFAULT '',
        detail TEXT DEFAULT '',
        created_at TEXT NOT NULL
      )
    `).run();

    // 6. Ensure posts_news table
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS posts_news (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category_id TEXT,
        category TEXT DEFAULT 'সর্বশেষ',
        author_id TEXT,
        author TEXT DEFAULT '',
        author_name TEXT DEFAULT '',
        author_avatar TEXT DEFAULT NULL,
        author_role TEXT DEFAULT 'moderator',
        image_url TEXT DEFAULT '',
        canonical_url TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'published',
        privacy TEXT NOT NULL DEFAULT 'public',
        published_as TEXT NOT NULL DEFAULT 'profile',
        published INTEGER DEFAULT 1,
        views INTEGER DEFAULT 0,
        shares INTEGER DEFAULT 0,
        channel TEXT DEFAULT 'Prottoy Studio',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `).run();

    try {
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_slug ON posts_news(slug)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_status ON posts_news(status)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_created_at ON posts_news(created_at DESC)").run();
    } catch {}

    try {
      const pCols = await db.prepare("PRAGMA table_info(posts_news)").all();
      if (pCols && pCols.results) {
        const colNames = pCols.results.map(c => c.name.toLowerCase());
        if (!colNames.includes("numeric_id")) {
          await db.prepare("ALTER TABLE posts_news ADD COLUMN numeric_id TEXT").run();
        }
        if (!colNames.includes("legacy_id")) {
          await db.prepare("ALTER TABLE posts_news ADD COLUMN legacy_id TEXT").run();
        }
        if (!colNames.includes("canonical_url")) {
          await db.prepare("ALTER TABLE posts_news ADD COLUMN canonical_url TEXT").run();
        }
      }
    } catch {}
    try {
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_numeric_id ON posts_news(numeric_id)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_legacy_id ON posts_news(legacy_id)").run();
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_posts_news_canonical_url ON posts_news(canonical_url)").run();
    } catch {}

    // Backfill numeric_id, legacy_id & canonical_url for existing posts
    try {
      const unmapped = await db.prepare("SELECT id, category, numeric_id, legacy_id FROM posts_news ORDER BY created_at ASC").all();
      if (unmapped && unmapped.results && unmapped.results.length > 0) {
        let currentSeq = 7531230;
        for (const r of unmapped.results) {
          let numId = r.numeric_id;
          if (!numId || !/^\d{6,10}$/.test(String(numId))) {
            const numMatch = String(r.id).match(/\d{6,10}/);
            numId = numMatch ? numMatch[0] : String(currentSeq++);
          }
          const legId = r.legacy_id || r.id;
          const cUrl = generateCanonicalUrl(r.category, numId);
          await safeBind(
            db.prepare("UPDATE posts_news SET numeric_id = ?, legacy_id = ?, canonical_url = ? WHERE id = ?"),
            numId, legId, cUrl, r.id
          ).run();
        }
      }
    } catch {}

    // 7. Posts News Junction Tables
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS posts_news_tags (
        post_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (post_id, tag_id)
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS posts_news_locations (
        post_id TEXT NOT NULL,
        location_id TEXT NOT NULL,
        PRIMARY KEY (post_id, location_id)
      )
    `).run();

    // 7b. Uploaded images (used when no R2 bucket is bound) and live updates
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS media_files (
        name TEXT PRIMARY KEY,
        mime TEXT NOT NULL,
        data TEXT NOT NULL,
        size INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS live_updates (
        id TEXT PRIMARY KEY,
        title TEXT DEFAULT '',
        content TEXT NOT NULL,
        youtube_url TEXT DEFAULT '',
        youtube_id TEXT DEFAULT '',
        author_id TEXT,
        author_name TEXT DEFAULT '',
        author_avatar TEXT DEFAULT NULL,
        status TEXT DEFAULT 'active',
        pinned INTEGER DEFAULT 0,
        views INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `).run();

    // 8. Polls, Poll Options, Poll Votes
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS polls (
        id TEXT PRIMARY KEY,
        question TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        total_votes INTEGER DEFAULT 0,
        creator_id TEXT,
        creator_name TEXT DEFAULT '',
        creator_email TEXT DEFAULT '',
        privacy TEXT DEFAULT 'public',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS poll_options (
        id TEXT PRIMARY KEY,
        poll_id TEXT NOT NULL,
        option_text TEXT NOT NULL,
        votes INTEGER DEFAULT 0
      )
    `).run();
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_poll_options_poll_id ON poll_options(poll_id)").run(); } catch {}

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS poll_votes (
        id TEXT PRIMARY KEY,
        poll_id TEXT NOT NULL,
        option_id TEXT NOT NULL,
        voter_identifier TEXT NOT NULL,
        voted_at TEXT NOT NULL,
        UNIQUE(poll_id, voter_identifier)
      )
    `).run();
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_voter ON poll_votes(poll_id, voter_identifier)").run(); } catch {}

    // 9. Advertisements and Site Settings
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS advertisement (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        image_url TEXT NOT NULL,
        target_url TEXT NOT NULL,
        position TEXT NOT NULL DEFAULT 'header',
        status TEXT NOT NULL DEFAULT 'active',
        views INTEGER DEFAULT 0,
        clicks INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `).run();
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_advertisement_status ON advertisement(status)").run(); } catch {}

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS site_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `).run();

    // 10. Default Seed Data: Categories
    try {
      const catCount = (await db.prepare("SELECT count(*) as c FROM categories").first())?.c || 0;
      if (catCount === 0) {
        const defaultCats = PROTTOY_CATEGORIES;
        const now = new Date().toISOString();
        for (const cat of defaultCats) {
          const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
          await safeBind(
            db.prepare("INSERT OR IGNORE INTO categories (id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?)"),
            id, cat, slugify(cat), '', now
          ).run();
        }
      }
    } catch {}

    // 11. Default Seed Data: Tags
    try {
      const tagCount = (await db.prepare("SELECT count(*) as c FROM tags").first())?.c || 0;
      if (tagCount === 0) {
        const defaultTags = [
          "ব্রেকিং", "রাজনীতি", "বাংলাদেশ", "জাতীয়", "আন্তর্জাতিক", 
          "খেলাধুলা", "বাণিজ্য", "প্রযুক্তি", "শিক্ষা", "বিনোদন", 
          "স্বাস্থ্য", "মতামত", "ঢাকা", "চট্টগ্রাম", "সিলেট", "অর্থনীতি", "আবহাওয়া"
        ];
        const now = new Date().toISOString();
        for (const tag of defaultTags) {
          const id = `tag_${Math.random().toString(36).substring(2, 9)}`;
          await safeBind(
            db.prepare("INSERT OR IGNORE INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)"),
            id, tag, slugify(tag), now
          ).run();
        }
      }
    } catch {}

    // 10b. One-time update: only the Prottoy Studio category set
    try {
      const catFlag = await safeBind(db.prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?"), '_migration_categories_v2').first();
      if (!catFlag) {
        await applyProttoyCategorySet(db);
        await safeBind(
          db.prepare("INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)"),
          '_migration_categories_v2', '1', new Date().toISOString()
        ).run();
      }
    } catch (e) {
      console.error("[Category migration]", e);
    }

    // 10c. One-time update: legacy app names in stored data -> Prottoy Studio
    try {
      const brandFlag = await safeBind(db.prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?"), '_migration_brand_v1').first();
      if (!brandFlag) {
        await applyProttoyBrandRename(db);
        await safeBind(
          db.prepare("INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)"),
          '_migration_brand_v1', '1', new Date().toISOString()
        ).run();
      }
    } catch (e) {
      console.error("[Brand migration]", e);
    }

    // 12. Default Seed Data: Advertisement
    try {
      const adCount = (await db.prepare("SELECT count(*) as c FROM advertisement").first())?.c || 0;
      if (adCount === 0) {
        const now = new Date().toISOString();
        await safeBind(
          db.prepare(`
            INSERT OR IGNORE INTO advertisement 
            (id, title, image_url, target_url, position, status, views, clicks, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `),
          'ad_bongoeye_banner',
          'Prottoy Studio Official Telegram Channel',
          'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=1200&auto=format&fit=crop&q=80',
          'https://t.me/BongoEye',
          'header',
          'active',
          1250,
          84,
          now,
          now
        ).run();
      }
    } catch {}

    // 13. Ensure system owner techlimited.org@gmail.com is present & approved
    // Compatible with AUTOINCREMENT integer ID (omits id column)
    try {
      const owner = await safeBind(db.prepare("SELECT id FROM admins_moderators WHERE lower(email) = ?"), "techlimited.org@gmail.com").first();
      if (!owner) {
        const salt = "c1565188a822eaa00c31514754d8c62b";
        const hash = await hashPasswordWebCrypto("Admin123456!", salt);
        const now = new Date().toISOString();
        try {
          await safeBind(
            db.prepare(`
              INSERT INTO admins_moderators 
              (name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `),
            'Tech Limited Admin',
            'techlimited.org@gmail.com',
            hash,
            salt,
            'super_admin',
            'approved',
            '+880 1700-000000',
            null,
            now,
            'system_init',
            null,
            now
          ).run();
        } catch {
          // Fallback if legacy table strictly requires manual id
          await safeBind(
            db.prepare(`
              INSERT INTO admins_moderators 
              (id, name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `),
            "1000000001",
            'Tech Limited Admin',
            'techlimited.org@gmail.com',
            hash,
            salt,
            'super_admin',
            'approved',
            '+880 1700-000000',
            null,
            now,
            'system_init',
            null,
            now
          ).run();
        }
      }
    } catch (e) {
      console.warn("[D1] owner seed notice:", e.message);
    }

    d1Initialized = true;
    d1InitError = null;
  } catch (err) {
    console.error("[D1 Initialization/Migration Error]:", err);
    d1InitError = err;
    throw err;
  }
}

// Must stay identical to the user panel's CATEGORY_TO_SLUG so both sides build the same URLs
const CATEGORY_SLUG_MAP = {
  'জাতীয়': 'national', 'national': 'national',
  'বাংলাদেশ': 'national', 'bangladesh': 'national',
  'রাজনীতি': 'politics', 'politics': 'politics',
  'আন্তর্জাতিক': 'international', 'বিশ্ব': 'international', 'international': 'international', 'world': 'international',
  'অর্থনীতি': 'economy', 'economy': 'economy',
  'বাণিজ্য': 'business', 'business': 'business',
  'খেলাধুলা': 'sports', 'খেলা': 'sports', 'sports': 'sports',
  'সারাদেশ': 'all-bangladesh', 'all-bangladesh': 'all-bangladesh',
  'এলাকার খবর': 'regional', 'regional': 'regional',
  'বিনোদন': 'entertainment', 'entertainment': 'entertainment',
  'তথ্যপ্রযুক্তি': 'tech', 'প্রযুক্তি': 'tech', 'technology': 'tech', 'tech': 'tech',
  'বিজ্ঞান ও তথ্যপ্রযুক্তি': 'scitech',
  'বিজ্ঞান ও প্রযুক্তি': 'science', 'বিজ্ঞান': 'science', 'science': 'science',
  'জীবনযাপন': 'lifestyle', 'লাইফস্টাইল': 'lifestyle', 'lifestyle': 'lifestyle',
  'মতামত': 'opinion', 'opinion': 'opinion',
  'সম্পাদকীয়': 'editorial', 'editorial': 'editorial',
  'ইসলাম ও জীবন': 'religion', 'ধর্ম': 'religion', 'religion': 'religion',
  'শিক্ষাঙ্গন': 'campus', 'campus': 'campus',
  'শিক্ষা': 'education', 'education': 'education',
  'স্বাস্থ্য': 'health', 'health': 'health',
  'চাকরি': 'jobs', 'jobs': 'jobs',
  'প্রবাস': 'probash', 'probash': 'probash',
  'বিশেষ প্রতিবেদন': 'special', 'special': 'special',
  'জনপ্রিয় সংবাদ': 'popular', 'popular': 'popular',
  'সর্বশেষ': 'latest', 'latest': 'latest',
  'ব্রেকিং নিউজ': 'breaking', 'ব্রেকিং': 'breaking', 'breaking': 'breaking'
};

function getCategorySlug(category) {
  if (!category) return 'national';
  const clean = String(category).trim();
  const lower = clean.toLowerCase();
  if (CATEGORY_SLUG_MAP[clean]) return CATEGORY_SLUG_MAP[clean];
  if (CATEGORY_SLUG_MAP[lower]) return CATEGORY_SLUG_MAP[lower];
  return 'national';
}

// The permanent link is fixed when a story is first published and never changes afterwards (even if the
// editor later moves the story to another category): read the category part from the stored canonical_url.
function stableCategorySlug(row) {
  try {
    const m = String((row && row.canonical_url) || "").match(/^https:\/\/www\.theprottoy\.com\/([a-z0-9-]+)\/[A-Za-z0-9_-]+$/);
    if (m) return m[1];
  } catch {}
  return getCategorySlug(row && row.category);
}

function generateCanonicalUrl(category, id) {
  const catSlug = getCategorySlug(category);
  return `https://www.theprottoy.com/${catSlug}/${id}`;
}

async function getNextNewsId(db) {
  if (!db) return "7531246";
  try {
    const row = await db.prepare("SELECT numeric_id FROM posts_news WHERE numeric_id IS NOT NULL AND numeric_id != '' ORDER BY CAST(numeric_id AS INTEGER) DESC LIMIT 1").first();
    if (row && row.numeric_id) {
      const parsed = parseInt(row.numeric_id, 10);
      if (!isNaN(parsed) && parsed >= 7531200) {
        return String(parsed + 1);
      }
    }
  } catch (err) {
    console.warn("[D1] getNextNewsId warning:", err && err.message);
  }
  return "7531246";
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}


// Prottoy Studio standard news categories (display order matters)
const PROTTOY_CATEGORIES = [
  "সর্বশেষ", "জাতীয়", "রাজনীতি", "আন্তর্জাতিক", "অর্থনীতি", "সারাদেশ", "খেলাধুলা", "বিনোদন", "তথ্যপ্রযুক্তি", "জীবনযাপন", "মতামত", "ব্রেকিং নিউজ", "ইসলাম ও জীবন", "শিক্ষাঙ্গন", "চাকরি", "বিজ্ঞান ও প্রযুক্তি"
];

// Old category name -> new category name (used once when migrating existing posts)
const LEGACY_CATEGORY_MAP = {
  "বাংলাদেশ": "জাতীয়",
  "bangladesh": "জাতীয়",
  "national": "জাতীয়",
  "বাণিজ্য": "অর্থনীতি",
  "business": "অর্থনীতি",
  "economy": "অর্থনীতি",
  "প্রযুক্তি": "তথ্যপ্রযুক্তি",
  "technology": "তথ্যপ্রযুক্তি",
  "শিক্ষা": "শিক্ষাঙ্গন",
  "বিজ্ঞান": "বিজ্ঞান ও প্রযুক্তি",
  "science": "বিজ্ঞান ও প্রযুক্তি",
  "স্বাস্থ্য": "জীবনযাপন",
  "lifestyle": "জীবনযাপন",
  "sports": "খেলাধুলা",
  "entertainment": "বিনোদন",
  "news": "সর্বশেষ",
  "ব্রেকিং": "ব্রেকিং নিউজ"
};

// Previous app names that must be replaced by "Prottoy Studio" in stored data
const LEGACY_BRAND_NAMES = ['BongoEye', 'ProttoyEditor', 'EditorProttoy News Portal', 'The Prottoy'];
const BRAND_NAME_COLUMNS = [
  ['posts_news', 'channel'],
  ['posts_news', 'author_name'],
  ['admins_moderators', 'name'],
  ['polls', 'creator_name'],
  ['advertisement', 'title']
];

// One-time: rename legacy app names stored in existing data to "Prottoy Studio"
async function applyProttoyBrandRename(db) {
  for (const [table, col] of BRAND_NAME_COLUMNS) {
    for (const legacy of LEGACY_BRAND_NAMES) {
      try {
        await safeBind(
          db.prepare(`UPDATE ${table} SET ${col} = replace(${col}, ?, 'Prottoy Studio') WHERE ${col} LIKE ?`),
          legacy, `%${legacy}%`
        ).run();
      } catch {}
    }
  }
  for (const legacy of LEGACY_BRAND_NAMES) {
    try {
      await safeBind(
        db.prepare("UPDATE site_settings SET setting_value = replace(setting_value, ?, 'Prottoy Studio') WHERE setting_key IN ('site_name', 'channel_name') AND setting_value LIKE ?"),
        legacy, `%${legacy}%`
      ).run();
    } catch {}
  }
}

// One-time: replace the old category list with the Prottoy Studio set and remap existing posts
async function applyProttoyCategorySet(db) {
  const now = new Date().toISOString();
  const rows = (await db.prepare("SELECT DISTINCT category FROM posts_news").all()).results || [];
  for (const r of rows) {
    const old = r.category == null ? '' : String(r.category).trim();
    if (old && PROTTOY_CATEGORIES.includes(old)) continue;
    const target = LEGACY_CATEGORY_MAP[old] || LEGACY_CATEGORY_MAP[old.toLowerCase()] || 'সর্বশেষ';
    if (old) {
      await safeBind(db.prepare("UPDATE posts_news SET category = ? WHERE category = ?"), target, r.category).run();
    } else {
      await safeBind(db.prepare("UPDATE posts_news SET category = ? WHERE category IS NULL OR trim(category) = ''"), target).run();
    }
  }
  await db.prepare("DELETE FROM categories").run();
  for (const name of PROTTOY_CATEGORIES) {
    const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
    await safeBind(
      db.prepare("INSERT OR IGNORE INTO categories (id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?)"),
      id, name, slugify(name), '', now
    ).run();
  }
  await db.prepare("UPDATE posts_news SET category_id = (SELECT id FROM categories WHERE categories.name = posts_news.category)").run();
}

function slugify(text) {
  if (!text) return `slug-${Date.now()}`;
  return text
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\s\-_]+/g, '-')
    .replace(/[^\u0980-\u09FFa-z0-9\-]/g, '')
    .replace(/\-+/g, '-')
    .replace(/^-+|-+$/g, '') || `article-${Date.now()}`;
}

async function hashPasswordWebCrypto(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), { name: "PBKDF2" }, false, ["deriveBits"]);
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 100000, hash: "SHA-512" },
    keyMaterial,
    512
  );
  return Array.from(new Uint8Array(derivedBits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function safeCompare(a, b) {
  if (!a || !b) return false;
  const strA = String(a).trim().toLowerCase();
  const strB = String(b).trim().toLowerCase();
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  return diff === 0;
}

async function verifyPassword(password, hash, salt) {
  try {
    const testHash = await hashPasswordWebCrypto(password, salt);
    return safeCompare(testHash, hash);
  } catch {
    return false;
  }
}

function isOwnerEmail(email) {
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

// ---------------------------------------------------------------------------
// Secret Key verification (single source of truth = Cloudflare Secrets + D1)
// - Every registration attempt re-reads the keys LIVE (no cache, no hard-coded keys)
// - Any D1 `site_settings` row / Cloudflare variable whose NAME contains "secret"
//   (or *_ADMIN_KEY / *_AUTH_TOKEN) is treated as a registration key.
// - Role is decided by the NAME: *SUPER* -> super_admin, *MOD* -> moderator,
//   *EDITOR* / *AUTH_TOKEN* -> super_admin, everything else -> admin
// - Exact match (case-sensitive, trimmed) in constant time.
// ---------------------------------------------------------------------------
const SECRET_NAME_RE = /secret|admin_key|auth_token|editor_key|registration_key/i;

function isSecretSettingName(name) {
  return SECRET_NAME_RE.test(String(name || ''));
}

function secretRoleFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('super')) return 'super';
  if (n.includes('mod')) return 'mod';
  if (n.includes('editor') || n.includes('auth_token')) return 'super';
  return 'admin';
}

function normalizeSecretValue(v) {
  if (v === null || v === undefined) return '';
  let s = String(v).trim();
  // value saved through JSON (e.g. "\"abc\"") -> unwrap it
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try { const p = JSON.parse(s); if (typeof p === 'string') s = p.trim(); } catch {}
  }
  return s;
}

function timingSafeEqualStr(a, b) {
  const x = String(a), y = String(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function collectSecretKeys(env, db) {
  const out = { super: [], admin: [], mod: [] };
  const add = (name, value) => {
    const v = normalizeSecretValue(value);
    if (!v) return;
    const bucket = secretRoleFromName(name);
    if (!out[bucket].includes(v)) out[bucket].push(v);
  };

  // 1) Cloudflare Secrets / variables (string values only; bindings are objects)
  try {
    for (const name of Object.keys(env || {})) {
      if (typeof env[name] === 'string' && isSecretSettingName(name)) add(name, env[name]);
    }
  } catch {}

  // 2) D1 database (read fresh on every call)
  if (db) {
    try {
      const rows = await db.prepare("SELECT setting_key, setting_value FROM site_settings").all();
      for (const r of (rows?.results || [])) {
        if (isSecretSettingName(r.setting_key)) add(r.setting_key, r.setting_value);
      }
    } catch {}
  }
  return out;
}

function evaluateSecretKey(key, cleanEmail, requestedRole, secrets) {
  const k = String(key || '').trim();
  const reqRole = String(requestedRole || '').trim().toLowerCase();

  if (!k) {
    const role = (reqRole === 'admin') ? 'admin' : 'moderator';
    return { isValid: false, isKeySupplied: false, role, status: 'pending', approvedBy: null };
  }

  const has = (list) => {
    let ok = false;
    for (const s of (list || [])) { if (timingSafeEqualStr(k, s)) ok = true; }
    return ok;
  };

  if (has(secrets?.super)) {
    return { isValid: true, isKeySupplied: true, role: 'super_admin', status: 'approved', approvedBy: 'super_admin_secret_key' };
  }
  if (has(secrets?.admin)) {
    const role = reqRole === 'moderator' ? 'moderator' : 'admin';
    return { isValid: true, isKeySupplied: true, role, status: 'approved', approvedBy: 'admin_secret_key' };
  }
  if (has(secrets?.mod)) {
    return { isValid: true, isKeySupplied: true, role: 'moderator', status: 'approved', approvedBy: 'moderator_secret_key' };
  }

  const role = (reqRole === 'admin') ? 'admin' : 'moderator';
  return { isValid: false, isKeySupplied: true, role, status: 'pending', approvedBy: null };
}

function sanitizeUser(u) {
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

async function getAuthUser(request, env) {
  const db = getDatabase(env);
  if (!db) return null;
  await ensureTables(db);

  let token = null;
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    token = getCookie(request, COOKIE_NAME);
  }
  if (!token) return null;

  try {
    const session = await safeBind(db.prepare("SELECT * FROM sessions WHERE token = ?"), token).first();
    if (!session) return null;
    const expiresAt = session.expires_at || session.expiresAt;
    if (expiresAt && new Date(expiresAt) <= new Date()) {
      try { await safeBind(db.prepare("DELETE FROM sessions WHERE token = ?"), token).run(); } catch {}
      return null;
    }

    const targetUserId = session.user_id !== undefined && session.user_id !== null ? session.user_id : session.userId;
    let user = await findUserById(db, targetUserId);
    if (!user && session.email) {
      user = await safeBind(db.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?"), String(session.email).toLowerCase()).first();
    }

    // Pending users must not be authenticated as valid active users
    if (user && user.status !== 'approved') {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}

// Helper: Full Poll object representation with options and voter identifiers
async function getFullPoll(db, pollId) {
  const poll = await safeBind(db.prepare("SELECT * FROM polls WHERE id = ?"), pollId).first();
  if (!poll) return null;
  const optRes = await safeBind(db.prepare("SELECT id, option_text AS text, votes FROM poll_options WHERE poll_id = ? ORDER BY id ASC"), pollId).all();
  const options = optRes?.results || [];
  const voteRes = await safeBind(db.prepare("SELECT voter_identifier FROM poll_votes WHERE poll_id = ?"), pollId).all();
  const voters = (voteRes?.results || []).map(v => v.voter_identifier);
  return {
    id: poll.id,
    question: poll.question,
    status: poll.status,
    totalVotes: Number(poll.total_votes) || 0,
    creatorName: poll.creator_name || 'Prottoy Studio Admin',
    creatorEmail: poll.creator_email || '',
    privacy: poll.privacy || 'public',
    options: options.map(o => ({ id: o.id, text: o.text, votes: Number(o.votes) || 0 })),
    voters,
    createdAt: poll.created_at,
    updatedAt: poll.updated_at
  };
}

// ==========================================================================
// SHARE-PREVIEW / MEDIA HELPERS (added: robust Open Graph + image storage)
// ==========================================================================
const SITE_URL = "https://www.theprottoy.com";
const SITE_NAME = "The Prottoy";
const SITE_HOST = "www.theprottoy.com";
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-default.jpg`;
const MAX_IMAGE_BYTES = 1300000; // keeps a base64 row safely under D1's 2 MB row limit
const ALLOWED_IMAGE_MIME = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png",
  "image/webp": "webp", "image/gif": "gif", "image/avif": "avif"
};

function decodeHtmlEntities(str) {
  if (!str) return "";
  const named = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };
  return String(str)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return " "; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch { return " "; } })
    .replace(/&([a-z]+);/gi, (m, n) => (named[n.toLowerCase()] !== undefined ? named[n.toLowerCase()] : m));
}

// HTML -> clean plain text (no image/figure/caption/script/style leftovers, entities decoded)
function htmlToPlainText(html) {
  if (!html) return "";
  const text = String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<figure[\s\S]*?<\/figure>/gi, " ")
    .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, " ")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, " ")
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li)\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(text).replace(/\s+/g, " ").trim();
}

function makeSnippet(html, fallback, max = 160) {
  const plain = htmlToPlainText(html);
  const base = plain || fallback || "";
  if (base.length <= max) return base;
  const cut = base.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + "…";
}

function isDataUri(u) { return typeof u === "string" && /^data:/i.test(u.trim()); }

// Returns an absolute http(s) URL or "" (never data:, blob:, javascript:)
function toAbsoluteUrl(u, base) {
  if (!u || typeof u !== "string") return "";
  const t = u.trim();
  if (!t || /^(data|blob|javascript|file):/i.test(t)) return "";
  try {
    const abs = new URL(t, base).toString();
    return /^https?:\/\//i.test(abs) ? abs : "";
  } catch { return ""; }
}

function extractContentImageSources(html) {
  const out = [];
  if (!html) return out;
  const re = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const src = (m[1] !== undefined ? m[1] : m[2]) || "";
    if (src.trim()) out.push(decodeHtmlEntities(src.trim()));
  }
  return out;
}

function youtubeThumbFromContent(html) {
  const m = String(html || "").match(/(?:youtube\.com\/embed\/|youtu\.be\/|youtube\.com\/watch\?[^"'\s]*v=)([a-zA-Z0-9_-]{11})/i);
  return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : "";
}

// Best crawler-friendly image for a post row. Data-URIs are served through /api/posts/:id/og-image.
function pickPostImage(row, apiOrigin) {
  const candidates = [];
  if (row.image_url) candidates.push(row.image_url);
  candidates.push(...extractContentImageSources(row.content));
  for (const c of candidates) {
    if (isDataUri(c)) continue;
    const abs = toAbsoluteUrl(c, apiOrigin);
    if (abs) return abs;
  }
  if (candidates.some(isDataUri)) {
    return `${apiOrigin}/api/posts/${encodeURIComponent(row.id)}/og-image`;
  }
  return youtubeThumbFromContent(row.content) || DEFAULT_OG_IMAGE;
}

function base64ToBytes(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function parseImageDataUri(dataUri) {
  const m = String(dataUri || "").match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME[mime]) return null; // SVG and unknown types are refused on purpose
  return { mime, base64: m[2].replace(/\s+/g, "") };
}

function isR2Bucket(target) {
  return !!(target && typeof target === "object" && !isD1Database(target) &&
    typeof target.put === "function" &&
    typeof target.get === "function" &&
    (typeof target.head === "function" || typeof target.delete === "function" || typeof target.list === "function"));
}

function getMediaBucket(env) {
  if (!env || typeof env !== "object") return null;

  // 1. Direct prioritized checks for MEDIA_BUCKET
  const bucketNames = [
    "MEDIA_BUCKET", "MEDIA-BUCKET", "media_bucket", "media-bucket",
    "theprottoy-news-media-storage-system", "theprottoy_news_media_storage_system",
    "MEDIA", "media", "BUCKET", "bucket", "R2", "r2",
    "MEDIA_STORAGE", "MEDIA-STORAGE"
  ];

  for (const name of bucketNames) {
    try {
      const target = env[name];
      if (isR2Bucket(target)) return target;
    } catch {}
  }

  // 2. Scan all properties in env
  try {
    for (const key of Object.getOwnPropertyNames(env)) {
      try {
        const v = env[key];
        if (isR2Bucket(v)) return v;
      } catch {}
    }
  } catch {}

  // 3. Scan globalThis if defined
  if (typeof globalThis !== "undefined") {
    for (const name of bucketNames) {
      try {
        const target = globalThis[name];
        if (isR2Bucket(target)) return target;
      } catch {}
    }
  }

  return null;
}

// Stores an image (R2 when a bucket is bound, otherwise D1) and returns an absolute public URL
async function storeImage(env, db, apiOrigin, mime, base64) {
  const ext = ALLOWED_IMAGE_MIME[mime] || "jpg";
  const bytes = base64ToBytes(base64);
  if (bytes.length > MAX_IMAGE_BYTES) {
    const err = new Error("ছবির সাইজ অনেক বড় (সর্বোচ্চ ১.৩ MB)। ছবিটি ছোট করে আবার চেষ্টা করুন।");
    err.code = "TOO_LARGE";
    throw err;
  }
  // Deterministic SHA-256 content hashing (e.g. img_3fa85f64b12d9876.jpg)
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hashHex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
  const name = `img_${hashHex}.${ext}`;
  const bucket = getMediaBucket(env);
  if (bucket) {
    await bucket.put(name, bytes, { httpMetadata: { contentType: mime } });
  }

  // Keep record in D1 media_files for tracking, admin queries, and fallback
  if (db) {
    try {
      await safeBind(
        db.prepare("INSERT OR REPLACE INTO media_files (name, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)"),
        name, mime, bucket ? null : base64, bytes.length, new Date().toISOString()
      ).run();
    } catch (e) {
      console.warn("[Media DB] Error recording media in D1:", e);
    }
  } else if (!bucket) {
    throw new Error("ডাটাবেজ বা R2 বাকেট সংযুক্ত নেই");
  }
  return { name, url: `${apiOrigin}/uploads/${name}`, size: bytes.length };
}

// Replaces every inline base64 <img> in HTML with a stored, absolute, crawler-readable URL
async function materializeContentImages(env, db, apiOrigin, html) {
  if (!html || typeof html !== "string" || !/src\s*=\s*["']data:image\//i.test(html)) return html;
  const re = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])(data:image\/[^"']+)\2/gi;
  const matches = [];
  let m;
  while ((m = re.exec(html)) !== null) matches.push({ full: m[0], head: m[1], quote: m[2], data: m[3] });
  let out = html;
  const done = new Map();
  for (const item of matches) {
    if (done.has(item.data)) { out = out.split(item.full).join(`${item.head}${item.quote}${done.get(item.data)}${item.quote}`); continue; }
    const parsed = parseImageDataUri(item.data);
    if (!parsed) continue;
    try {
      const stored = await storeImage(env, db, apiOrigin, parsed.mime, parsed.base64);
      done.set(item.data, stored.url);
      out = out.split(item.full).join(`${item.head}${item.quote}${stored.url}${item.quote}`);
    } catch (e) {
      console.warn("[materializeContentImages] skipped one image:", e && e.message);
    }
  }
  return out;
}

async function materializeSingleImage(env, db, apiOrigin, value) {
  if (!value || typeof value !== "string") return value || "";
  if (!isDataUri(value)) return value;
  const parsed = parseImageDataUri(value);
  if (!parsed) return "";
  try { return (await storeImage(env, db, apiOrigin, parsed.mime, parsed.base64)).url; } catch { return ""; }
}

// Chooses the stored thumbnail: explicit image first, otherwise first usable image in the body
function deriveThumbnail(explicit, content) {
  const list = [explicit, ...extractContentImageSources(content)].filter(Boolean);
  for (const c of list) { if (!isDataUri(c)) return c; }
  return "";
}

function isPubliclyVisible(row) {
  const privacy = String(row.privacy || "public").toLowerCase();
  const status = String(row.status || "published").toLowerCase();
  const published = row.published === undefined || row.published === null ? 1 : Number(row.published);
  return privacy === "public" && published !== 0 && status !== "draft";
}

function ogTag(prop, value, attr = "property") {
  return value === undefined || value === null || value === "" ? "" : `<meta ${attr}="${prop}" content="${escapeHtml(value)}">\n  `;
}

function guessImageMime(url) {
  const u = String(url || "").split("?")[0].toLowerCase();
  if (u.endsWith(".png")) return "image/png";
  if (u.endsWith(".webp")) return "image/webp";
  if (u.endsWith(".gif")) return "image/gif";
  if (u.endsWith(".avif")) return "image/avif";
  return "image/jpeg";
}

// Paths that need a signed-in (approved) user — mirrors the Express backend's requireAuth rules
// ==========================================================================
// MODERATOR RESTRICTIONS
// Moderators cannot manage categories, tags or advertisements, and can only
// use categories / tags that already exist when saving a news post.
// ==========================================================================
async function moderatorRestrictionError(db, request, pathname) {
  const method = request.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;

  if (pathname === "/api/categories" || /^\/api\/categories\/.+$/.test(pathname)) {
    return "মডারেটররা ক্যাটাগরি যুক্ত বা পরিবর্তন করতে পারবেন না।";
  }
  if (pathname === "/api/tags" || /^\/api\/tags\/.+$/.test(pathname)) {
    return "মডারেটররা ট্যাগ যুক্ত বা পরিবর্তন করতে পারবেন না।";
  }
  if (pathname === "/api/advertisements" || pathname === "/api/advertisement" || /^\/api\/advertisements?\/[^\/]+/.test(pathname)) {
    return "মডারেটররা বিজ্ঞাপন ব্যবস্থাপনা করতে পারবেন না।";
  }

  const isPostWrite =
    (pathname === "/api/posts" && method === "POST") ||
    (/^\/api\/posts\/[^\/]+$/.test(pathname) && pathname !== "/api/posts/metrics" && (method === "POST" || method === "PUT"));
  if (isPostWrite) {
    let body = null;
    try { body = await request.clone().json(); } catch { body = null; }
    if (body && typeof body === "object") {
      const cat = String(body.category || "").trim();
      if (cat) {
        const row = await safeBind(db.prepare("SELECT id FROM categories WHERE lower(name) = ?"), cat.toLowerCase()).first();
        if (!row) return "মডারেটররা নতুন ক্যাটাগরি তৈরি করতে পারবেন না। শুধুমাত্র বিদ্যমান ক্যাটাগরি ব্যবহার করুন।";
      }
      if (Array.isArray(body.tags)) {
        for (const raw of body.tags) {
          const name = String(raw || "").replace(/^#+/, "").trim();
          if (!name) continue;
          const row = await safeBind(db.prepare("SELECT id FROM tags WHERE lower(name) = ?"), name.toLowerCase()).first();
          if (!row) return "মডারেটররা নতুন ট্যাগ তৈরি করতে পারবেন না। শুধুমাত্র বিদ্যমান ট্যাগ ব্যবহার করুন।";
        }
      }
    }
  }
  return null;
}

function requiresAuth(pathname, method) {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (pathname === "/api/upload" || /^\/api\/upload(?:\/.*)?$/.test(pathname)) return true;
  if (pathname === "/api/posts") return method === "POST";
  if (/^\/api\/posts\/[^\/]+$/.test(pathname) && pathname !== "/api/posts/metrics") return true;
  if (/^\/api\/posts\/[^\/]+\/delete$/.test(pathname)) return true;
  if (pathname === "/api/categories" || /^\/api\/categories\/.+$/.test(pathname)) return true;
  if (pathname === "/api/tags" || /^\/api\/tags\/.+$/.test(pathname)) return true;
  if (pathname === "/api/advertisements" || pathname === "/api/advertisement" || /^\/api\/advertisements?\/[^\/]+/.test(pathname)) return true;
  if (pathname === "/api/settings" || pathname === "/api/settings/editor") return true;
  if (pathname === "/api/live-updates" || /^\/api\/live-updates\/[^\/]+$/.test(pathname)) return true;
  return false;
}

// ==========================================================================
// POST FORMATTING + TAGS / LOCATION / AUTHOR PERSISTENCE
// (the Worker used to drop tags, location & author, and returned only snake_case columns)
// ==========================================================================
function cleanTagName(t) { return String(t || "").replace(/^#+/, "").trim(); }

async function loadTagAndLocationMaps(db) {
  const tagMap = new Map();
  const locMap = new Map();
  try {
    const { results } = await db.prepare("SELECT pt.post_id AS post_id, t.name AS name FROM posts_news_tags pt JOIN tags t ON t.id = pt.tag_id").all();
    for (const r of results || []) {
      if (!tagMap.has(r.post_id)) tagMap.set(r.post_id, []);
      tagMap.get(r.post_id).push(r.name);
    }
  } catch {}
  try {
    const { results } = await db.prepare("SELECT pl.post_id AS post_id, l.division AS division, l.district AS district, l.upazila AS upazila, l.detail AS detail FROM posts_news_locations pl JOIN locations l ON l.id = pl.location_id").all();
    for (const r of results || []) {
      locMap.set(r.post_id, { division: r.division || "", district: r.district || "", upazila: r.upazila || "", detail: r.detail || "" });
    }
  } catch {}
  return { tagMap, locMap };
}

// Keeps every original column (user panel reads snake_case) and adds the camelCase fields the admin UI reads
function formatPostRow(r, tagMap, locMap) {
  const numId = r.numeric_id || r.numericId || r.id;
  const legId = r.legacy_id || r.legacyId || r.id;
  const canonical = `https://www.theprottoy.com/${stableCategorySlug(r)}/${numId}`;
  const thumb = r.image_url && !isDataUri(r.image_url) ? r.image_url : deriveThumbnail("", r.content);
  const emailLocal = r.author && String(r.author).includes("@") ? String(r.author).split("@")[0] : "";
  return {
    ...r,
    numericId: numId,
    numeric_id: numId,
    legacyId: legId,
    legacy_id: legId,
    canonical_url: canonical,
    canonicalUrl: canonical,
    imageUrl: thumb || r.image_url || "",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    authorName: r.author_name || (emailLocal ? emailLocal.charAt(0).toUpperCase() + emailLocal.slice(1) : ""),
    authorAvatar: r.author_avatar || null,
    authorRole: r.author_role || "moderator",
    publishedAs: r.published_as || "website",
    privacy: r.privacy || (Number(r.published) === 0 ? "draft" : "public"),
    published: Number(r.published) !== 0,
    views: Number(r.views) || 0,
    shares: Number(r.shares) || 0,
    tags: (tagMap && tagMap.get(r.id)) || [],
    location: (locMap && locMap.get(r.id)) || null
  };
}

// tags === undefined -> leave untouched; array -> replace.  location === undefined -> untouched; null/empty -> clear
async function savePostTagsAndLocation(db, postId, tags, location) {
  const now = new Date().toISOString();
  if (Array.isArray(tags)) {
    await safeBind(db.prepare("DELETE FROM posts_news_tags WHERE post_id = ?"), postId).run();
    const seen = new Set();
    for (const raw of tags) {
      const name = cleanTagName(raw);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      let tagRow = await safeBind(db.prepare("SELECT id FROM tags WHERE name = ?"), name).first();
      if (!tagRow) {
        const tagId = `tag_${Math.random().toString(36).substring(2, 9)}`;
        await safeBind(db.prepare("INSERT OR IGNORE INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)"), tagId, name, slugify(name) || tagId, now).run();
        tagRow = await safeBind(db.prepare("SELECT id FROM tags WHERE name = ?"), name).first();
      }
      if (tagRow) await safeBind(db.prepare("INSERT OR IGNORE INTO posts_news_tags (post_id, tag_id) VALUES (?, ?)"), postId, tagRow.id).run();
    }
  }
  if (location !== undefined) {
    const old = await safeBind(db.prepare("SELECT location_id FROM posts_news_locations WHERE post_id = ?"), postId).all();
    for (const o of (old && old.results) || []) {
      await safeBind(db.prepare("DELETE FROM locations WHERE id = ?"), o.location_id).run();
    }
    await safeBind(db.prepare("DELETE FROM posts_news_locations WHERE post_id = ?"), postId).run();
    if (location && (location.division || location.detail || location.district || location.upazila)) {
      const locId = `loc_${Math.random().toString(36).substring(2, 9)}`;
      await safeBind(
        db.prepare("INSERT INTO locations (id, division, district, upazila, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)"),
        locId, location.division || "", location.district || "", location.upazila || "", location.detail || "", now
      ).run();
      await safeBind(db.prepare("INSERT INTO posts_news_locations (post_id, location_id) VALUES (?, ?)"), postId, locId).run();
    }
  }
}

const POST_ID_PATTERN = /^post_\d{10,16}_[0-9a-f]{8}$/;

// Public origin used for absolute media URLs (override with the API_PUBLIC_URL variable if needed)
function getApiOrigin(request, env) {
  const configured = env && typeof env.API_PUBLIC_URL === "string" ? env.API_PUBLIC_URL.trim().replace(/\/+$/, "") : "";
  if (/^https?:\/\//i.test(configured)) return configured;
  return new URL(request.url).origin;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = getCorsHeaders(request);
    const db = getDatabase(env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // Canonical Domain: https://www.theprottoy.com
    // Enforce 301 Permanent Redirect from non-www (theprottoy.com) to www (www.theprottoy.com)
    if (url.hostname === "theprottoy.com") {
      return Response.redirect(`https://www.theprottoy.com${url.pathname}${url.search}`, 301);
    }

    // Standard Robots.txt
    if (url.pathname === "/robots.txt" && (request.method === "GET" || request.method === "HEAD")) {
      const robots = "User-agent: *\nAllow: /\n\nSitemap: https://www.theprottoy.com/sitemap.xml\n";
      return new Response(request.method === "HEAD" ? null : robots, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
          ...cors
        }
      });
    }

    // Standard XML Sitemap for News
    if (url.pathname === "/sitemap.xml" && (request.method === "GET" || request.method === "HEAD")) {
      let urls = [];
      if (db) {
        try {
          const { results } = await db.prepare("SELECT numeric_id, id, category, canonical_url, updated_at, created_at FROM posts_news WHERE status = 'published' AND (privacy = 'public' OR privacy IS NULL) ORDER BY created_at DESC LIMIT 1000").all();
          urls = results || [];
        } catch {}
      }
      const xmlItems = urls.map(p => {
        const pId = p.numeric_id || p.id;
        const cUrl = `https://www.theprottoy.com/${stableCategorySlug(p)}/${pId}`;
        const lastMod = (p.updated_at || p.created_at || new Date().toISOString()).split("T")[0];
        return `  <url>\n    <loc>${cUrl}</loc>\n    <lastmod>${lastMod}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>`;
      }).join("\n");
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://www.theprottoy.com/</loc>\n    <changefreq>hourly</changefreq>\n    <priority>1.0</priority>\n  </url>\n${xmlItems}\n</urlset>`;
      return new Response(request.method === "HEAD" ? null : xml, {
        status: 200,
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          ...cors
        }
      });
    }

    // Dynamic sequential 7-digit News ID endpoint for editor
    if (url.pathname === "/api/posts/next-id" && request.method === "GET") {
      const nextId = db ? await getNextNewsId(db) : "7531246";
      return jsonResponse({ success: true, nextId }, 200, cors);
    }

    // Ensure database schema and migrations are initialized
    if (db) {
      try {
        await ensureTables(db);
      } catch (err) {
        console.error("[Worker Init] Failed to ensure tables:", err.message);
        // Only block auth/admin requests if migration completely failed
        if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/api/admin/")) {
          return jsonResponse({
            success: false,
            message: "ডেটাবেজ ইনিশিয়ালাইজেশন ত্রুটি। অনুগ্রহ করে সার্ভার লগ পরীক্ষা করুন।"
          }, 503, cors);
        }
      }
    }

    // ======================================================================
    // Auth guard for every write endpoint (previously these were open to the public)
    // ======================================================================
    if (requiresAuth(url.pathname, request.method)) {
      if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
      const guardUser = await getAuthUser(request, env);
      if (!guardUser) {
        return jsonResponse({ success: false, message: "অনুমতি নেই। অনুগ্রহ করে লগইন করুন।" }, 401, cors);
      }
      if (guardUser.role === "moderator") {
        const denied = await moderatorRestrictionError(db, request, url.pathname);
        if (denied) return jsonResponse({ success: false, message: denied }, 403, cors);
      }
    }

    const apiOrigin = getApiOrigin(request, env);

    // ======================================================================
    // Image upload (stored in R2 when bound, otherwise in D1) -> absolute public URL
    // ======================================================================
    if (url.pathname === "/api/upload" && request.method === "POST") {
      try {
        if (!db && !getMediaBucket(env)) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const body = await request.json();
        const raw = body && (body.imageBase64 || body.image || body.data);
        const parsed = parseImageDataUri(raw);
        if (!parsed) {
          return jsonResponse({ success: false, message: "শুধু JPG, PNG, WebP, GIF বা AVIF ছবি আপলোড করা যাবে।" }, 400, cors);
        }
        const stored = await storeImage(env, db, apiOrigin, parsed.mime, parsed.base64);
        return jsonResponse({ success: true, url: stored.url, filename: stored.name, size: stored.size }, 200, cors);
      } catch (err) {
        const status = err && err.code === "TOO_LARGE" ? 413 : 500;
        return jsonResponse({ success: false, message: err.message || "ছবি আপলোড ব্যর্থ হয়েছে" }, status, cors);
      }
    }

    // Media status & info endpoint
    if (url.pathname === "/api/upload" && request.method === "GET") {
      const bucket = getMediaBucket(env);
      let mediaCount = 0;
      if (db) {
        try {
          const countRow = await db.prepare("SELECT count(*) as c FROM media_files").first();
          mediaCount = countRow?.c || 0;
        } catch {}
      }
      return jsonResponse({
        success: true,
        storage: bucket ? "Cloudflare R2" : (db ? "Cloudflare D1" : "none"),
        r2_connected: !!bucket,
        r2_binding: "MEDIA_BUCKET",
        r2_bucket_name: "theprottoy-news-media-storage-system",
        d1_connected: !!db,
        d1_binding: "MEDIA_STORAGE",
        d1_database_name: "theprottoy-news-media-storage-system",
        media_count: mediaCount
      }, 200, cors);
    }

    // Public image file endpoint: /uploads/:name
    const uploadFileMatch = url.pathname.match(/^\/uploads\/([A-Za-z0-9_.\-]+)$/);
    const apiUploadFileMatch = url.pathname.match(/^\/api\/upload(?:\/([A-Za-z0-9_.\-]+))?$/);

    // Delete image file endpoint: DELETE /uploads/:name or DELETE /api/upload/:name or DELETE /api/upload
    if ((uploadFileMatch && request.method === "DELETE") || (apiUploadFileMatch && request.method === "DELETE")) {
      let fileName = uploadFileMatch ? uploadFileMatch[1] : (apiUploadFileMatch ? apiUploadFileMatch[1] : null);
      if (!fileName && request.method === "DELETE") {
        try {
          const body = await request.json();
          fileName = body?.filename || body?.name || body?.key;
        } catch {}
        if (!fileName) {
          fileName = url.searchParams.get("filename") || url.searchParams.get("name") || url.searchParams.get("key");
        }
      }

      if (!fileName) {
        return jsonResponse({ success: false, message: "ফাইলের নাম আবশ্যক" }, 400, cors);
      }

      fileName = String(fileName).replace(/[^A-Za-z0-9_.\-]/g, "");

      let deletedFromR2 = false;
      let deletedFromD1 = false;

      const bucket = getMediaBucket(env);
      if (bucket && typeof bucket.delete === "function") {
        try {
          await bucket.delete(fileName);
          deletedFromR2 = true;
        } catch (r2Err) {
          console.warn("[Media Delete] R2 error:", r2Err);
        }
      }

      if (db) {
        try {
          await safeBind(db.prepare("DELETE FROM media_files WHERE name = ?"), fileName).run();
          deletedFromD1 = true;
        } catch (d1Err) {
          console.warn("[Media Delete] D1 error:", d1Err);
        }
      }

      return jsonResponse({
        success: true,
        message: "মিডিয়া ফাইল সফলভাবে মুছে ফেলা হয়েছে",
        filename: fileName,
        deleted_from_r2: deletedFromR2,
        deleted_from_d1: deletedFromD1
      }, 200, cors);
    }

    if (uploadFileMatch && (request.method === "GET" || request.method === "HEAD")) {
      const fileName = uploadFileMatch[1];
      const fileHeaders = {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "X-Content-Type-Options": "nosniff"
      };
      try {
        const bucket = getMediaBucket(env);
        if (bucket) {
          const obj = await bucket.get(fileName);
          if (obj) {
            return new Response(request.method === "HEAD" ? null : obj.body, {
              status: 200,
              headers: { ...fileHeaders, "Content-Type": (obj.httpMetadata && obj.httpMetadata.contentType) || guessImageMime(fileName) }
            });
          }
        }
        if (db) {
          const file = await safeBind(db.prepare("SELECT mime, data FROM media_files WHERE name = ?"), fileName).first();
          if (file) {
            const bytes = base64ToBytes(file.data);
            return new Response(request.method === "HEAD" ? null : bytes, {
              status: 200,
              headers: { ...fileHeaders, "Content-Type": file.mime || guessImageMime(fileName), "Content-Length": String(bytes.length) }
            });
          }
        }
      } catch (err) {
        console.error("[Uploads] serve error:", err && err.message);
      }
      return new Response("Not found", { status: 404, headers: { ...fileHeaders, "Content-Type": "text/plain; charset=utf-8" } });
    }

    // Image for a post's share card: /api/posts/:id/og-image (handles legacy inline base64 images)
    const ogImageMatch = url.pathname.match(/^\/api\/posts\/([^\/]+)\/og-image$/);
    if (ogImageMatch && (request.method === "GET" || request.method === "HEAD") && db) {
      try {
        const postRow = await safeBind(db.prepare("SELECT * FROM posts_news WHERE id = ? OR slug = ?"), decodeURIComponent(ogImageMatch[1]), decodeURIComponent(ogImageMatch[1])).first();
        if (postRow && isPubliclyVisible(postRow)) {
          const sources = [postRow.image_url, ...extractContentImageSources(postRow.content)].filter(Boolean);
          for (const src of sources) {
            if (isDataUri(src)) {
              const parsedImg = parseImageDataUri(src);
              if (!parsedImg) continue;
              const bytes = base64ToBytes(parsedImg.base64);
              return new Response(request.method === "HEAD" ? null : bytes, {
                status: 200,
                headers: {
                  "Content-Type": parsedImg.mime,
                  "Content-Length": String(bytes.length),
                  "Cache-Control": "public, max-age=86400",
                  "Access-Control-Allow-Origin": "*",
                  "Cross-Origin-Resource-Policy": "cross-origin"
                }
              });
            }
            const abs = toAbsoluteUrl(src, apiOrigin);
            if (abs) return Response.redirect(abs, 302);
          }
        }
      } catch (err) {
        console.error("[og-image] error:", err && err.message);
      }
      return Response.redirect(DEFAULT_OG_IMAGE, 302);
    }

    // Alias used by older clients: POST /api/posts/:id/delete
    const postDeleteAlias = url.pathname.match(/^\/api\/posts\/([^\/]+)\/delete$/);
    if (postDeleteAlias && request.method === "POST") {
      try {
        const delId = decodeURIComponent(postDeleteAlias[1]);
        await safeBind(db.prepare("DELETE FROM posts_news_tags WHERE post_id = ?"), delId).run();
        await safeBind(db.prepare("DELETE FROM posts_news_locations WHERE post_id = ?"), delId).run();
        await safeBind(db.prepare("DELETE FROM posts_news WHERE id = ?"), delId).run();
        return jsonResponse({ success: true, message: "নিউজ মুছে ফেলা হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // ======================================================================
    // Live updates (was missing from the Cloudflare Worker backend)
    // ======================================================================
    if (url.pathname === "/api/live-updates") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, updates: [] }, 200, cors);
        try {
          const { results } = await db.prepare("SELECT * FROM live_updates ORDER BY pinned DESC, created_at DESC LIMIT 100").all();
          const updates = (results || []).map(row => ({
            id: row.id,
            title: row.title || "",
            content: row.content,
            youtubeUrl: row.youtube_url || "",
            youtubeId: row.youtube_id || "",
            authorId: row.author_id || null,
            authorName: row.author_name || "রিপোর্টার",
            authorAvatar: row.author_avatar || null,
            status: row.status || "active",
            pinned: Boolean(row.pinned),
            views: Number(row.views) || 0,
            createdAt: row.created_at,
            updatedAt: row.updated_at
          }));
          return jsonResponse({ success: true, updates }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
      if (request.method === "POST") {
        try {
          const currentUser = await getAuthUser(request, env);
          const { title, content, youtubeUrl, pinned } = await request.json();
          if (!content || !String(content).trim()) {
            return jsonResponse({ success: false, message: "লাইভ আপডেটের বিবরণ বা টেক্সট আবশ্যক।" }, 400, cors);
          }
          const cleanUrl = youtubeUrl ? String(youtubeUrl).trim() : "";
          const ytMatch = cleanUrl.match(/(?:embed\/|watch\?[^"'\s]*v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/i);
          const ytId = ytMatch ? ytMatch[1] : "";
          const liveId = `live_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const nowIso = new Date().toISOString();
          await safeBind(db.prepare(`
            INSERT INTO live_updates (id, title, content, youtube_url, youtube_id, author_id, author_name, author_avatar, status, pinned, views, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 0, ?, ?)
          `),
            liveId, title ? String(title).trim() : "", String(content).trim(), cleanUrl, ytId,
            currentUser && currentUser.id !== undefined ? String(currentUser.id) : null,
            (currentUser && currentUser.name) || "ইউজার",
            (currentUser && currentUser.avatar_url) || null,
            pinned ? 1 : 0, nowIso, nowIso
          ).run();
          return jsonResponse({
            success: true,
            update: {
              id: liveId, title: title ? String(title).trim() : "", content: String(content).trim(),
              youtubeUrl: cleanUrl, youtubeId: ytId,
              authorId: currentUser && currentUser.id !== undefined ? String(currentUser.id) : null,
              authorName: (currentUser && currentUser.name) || "ইউজার",
              authorAvatar: (currentUser && currentUser.avatar_url) || null,
              status: "active", pinned: Boolean(pinned), views: 0, createdAt: nowIso, updatedAt: nowIso
            },
            message: "লাইভ আপডেট সফলভাবে প্রকাশিত হয়েছে।"
          }, 201, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }
    const liveDeleteMatch = url.pathname.match(/^\/api\/live-updates\/([^\/]+)$/);
    if (liveDeleteMatch && request.method === "DELETE") {
      try {
        await safeBind(db.prepare("DELETE FROM live_updates WHERE id = ?"), decodeURIComponent(liveDeleteMatch[1])).run();
        return jsonResponse({ success: true, message: "লাইভ আপডেট মুছে ফেলা হয়েছে।" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // ======================================================================
    // Dynamic Article Permalink + Open Graph / Twitter preview page: /:category/:id
    // ======================================================================
    const permalinkMatch = url.pathname.match(/^\/([^\/]+)\/([^\/]+)$/);
    if (permalinkMatch && (request.method === "GET" || request.method === "HEAD") && db) {
      let catSegment = "";
      let idSegment = "";
      try {
        catSegment = decodeURIComponent(permalinkMatch[1]).toLowerCase();
        idSegment = decodeURIComponent(permalinkMatch[2]);
      } catch {}
      const reserved = ["api", "uploads", "assets", "src", "login", "admin", "home", "favicon.ico", "node_modules", "@vite", "_worker.js", "robots.txt", "sitemap.xml"];
      if (idSegment && !reserved.includes(catSegment) && !/\.[a-z0-9]{2,5}$/i.test(idSegment)) {
        try {
          const row = await safeBind(
            db.prepare("SELECT * FROM posts_news WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ? LIMIT 1"),
            idSegment, idSegment, idSegment, idSegment
          ).first();

          if (row && isPubliclyVisible(row)) {
            const numId = row.numeric_id || row.id;
            const targetCat = stableCategorySlug(row);
            const canonicalUrl = `https://www.theprottoy.com/${targetCat}/${numId}`;

            // Enforce Permanent 301 Redirect if accessed via legacy ID or mismatched category
            if (idSegment !== numId || catSegment !== targetCat) {
              return Response.redirect(canonicalUrl, 301);
            }
            // Self-heal legacy posts that still carry inline base64 images
            if (/src\s*=\s*["']data:image\//i.test(row.content || "") && ctx && typeof ctx.waitUntil === "function") {
              ctx.waitUntil((async () => {
                try {
                  const healed = await materializeContentImages(env, db, apiOrigin, row.content);
                  if (healed && healed !== row.content) {
                    const thumb = deriveThumbnail(row.image_url, healed);
                    await safeBind(db.prepare("UPDATE posts_news SET content = ?, image_url = ? WHERE id = ?"), healed, thumb || row.image_url || "", row.id).run();
                  }
                } catch (e) { console.warn("[self-heal] failed:", e && e.message); }
              })());
            }

            const catSlug = targetCat;
            const title = row.title || "সংবাদ শিরোনাম";
            const snippet = makeSnippet(row.content, title, 160);
            const imageUrl = pickPostImage(row, apiOrigin);
            const isDefaultImage = imageUrl === DEFAULT_OG_IMAGE;
            const pageTitle = `${title} — ${SITE_NAME}`;
            const authorName = row.author_name || SITE_NAME;
            const published = row.created_at;
            const modified = row.updated_at || row.created_at;

            const ldJson = JSON.stringify({
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "mainEntityOfPage": { "@type": "WebPage", "@id": canonicalUrl },
              "headline": title,
              "image": [imageUrl],
              "url": canonicalUrl,
              "inLanguage": "bn-BD",
              "datePublished": published,
              "dateModified": modified,
              "author": [{ "@type": "Person", "name": authorName }],
              "publisher": {
                "@type": "NewsMediaOrganization",
                "name": SITE_NAME,
                "url": SITE_URL,
                "logo": { "@type": "ImageObject", "url": `${SITE_URL}/icon-512.png`, "width": 512, "height": 512 }
              },
              "description": snippet,
              "articleSection": row.category || ""
            }).replace(/</g, "\\u003c");

            // The body shown to human visitors must never contain heavy/unsafe inline data
            const safeBody = String(row.content || "").replace(/<script[\s\S]*?<\/script>/gi, "");

            const html = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(snippet)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
  <meta name="thumbnail" content="${escapeHtml(imageUrl)}">
  <meta itemprop="image" content="${escapeHtml(imageUrl)}">
  <link rel="image_src" href="${escapeHtml(imageUrl)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <!-- Open Graph / Facebook / WhatsApp / Telegram / LinkedIn -->
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${escapeHtml(SITE_NAME)}">
  <meta property="og:locale" content="bn_BD">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(snippet)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
  <meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}">
  <meta property="og:image:type" content="${escapeHtml(guessImageMime(imageUrl))}">
  <meta property="og:image:alt" content="${escapeHtml(title)}">
  ${isDefaultImage ? '<meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">' : ''}
  ${ogTag("article:published_time", published)}${ogTag("article:modified_time", modified)}${ogTag("article:section", row.category)}
  <!-- Twitter / X -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@TheProttoy">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(snippet)}">
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}">
  <meta name="twitter:image:alt" content="${escapeHtml(title)}">
  <script type="application/ld+json">${ldJson}</script>
  <style>
    body { font-family: 'Hind Siliguri', 'Noto Serif Bengali', system-ui, -apple-system, sans-serif; background-color: #0e1621; color: #e2e8f0; margin: 0; padding: 24px 16px; line-height: 1.7; }
    .container { max-width: 760px; margin: 0 auto; background: #17212b; padding: 28px; border-radius: 12px; border: 1px solid #243547; box-shadow: 0 10px 30px rgba(0,0,0,0.4); }
    .badge { display: inline-block; background: rgba(42, 172, 200, 0.15); color: #2aacc8; padding: 4px 12px; border-radius: 999px; font-size: 13px; font-weight: 600; margin-bottom: 12px; }
    h1 { font-size: 26px; line-height: 1.4; color: #ffffff; margin: 0 0 16px 0; font-weight: 700; }
    .hero-img { width: 100%; max-height: 420px; object-fit: cover; border-radius: 8px; margin-bottom: 20px; }
    .content { font-size: 16px; color: #cbd5e1; word-break: break-word; }
    .content img { max-width: 100%; height: auto; border-radius: 6px; margin: 12px 0; }
    .back-btn { display: inline-flex; align-items: center; gap: 8px; margin-top: 24px; padding: 10px 18px; background: #2aacc8; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <span class="badge">${escapeHtml(row.category || "সংবাদ")}</span>
    <h1>${escapeHtml(title)}</h1>
    ${isDefaultImage ? "" : `<img class="hero-img" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(title)}" />`}
    <div class="content">${safeBody}</div>
    <a class="back-btn" href="${escapeHtml(SITE_URL)}/">${escapeHtml(SITE_NAME)} হোমপেজ দেখুন</a>
  </div>
  <script>
    // Visitors (not crawlers) are sent to the real news site; crawlers read the tags above.
    try { if (location.hostname !== ${JSON.stringify(SITE_HOST)}) location.replace(${JSON.stringify(canonicalUrl)}); } catch (e) {}
  </script>
</body>
</html>`;

            // Human visitor on Cloudflare Pages gets the full interactive SPA with injected metadata & __INITIAL_POST__
            const ua = (request.headers.get("user-agent") || "").toLowerCase();
            const isCrawler = /facebookexternalhit|facebot|twitterbot|whatsapp|telegrambot|linkedinbot|pinterest|slackbot|discordbot|googlebot|bingbot|baiduspider|yandex|duckduckbot/i.test(ua);

            if (!isCrawler && env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
              try {
                const indexReq = new Request(new URL("/", request.url), request);
                const assetRes = await env.ASSETS.fetch(indexReq);
                if (assetRes && assetRes.ok) {
                  let text = await assetRes.text();
                  const initialPostScript = `<script>window.__INITIAL_POST__ = ${JSON.stringify(formatPostRow(row, null, null)).replace(/</g, "\\u003c")};</script>`;
                  text = text
                    .replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(pageTitle)}</title>`)
                    .replace(/<meta property="og:title"[^>]*>/i, `<meta property="og:title" content="${escapeHtml(title)}">`)
                    .replace(/<meta property="og:description"[^>]*>/i, `<meta property="og:description" content="${escapeHtml(snippet)}">`)
                    .replace(/<meta property="og:url"[^>]*>/i, `<meta property="og:url" content="${escapeHtml(canonicalUrl)}">`)
                    .replace(/<meta property="og:image"[^>]*>/i, `<meta property="og:image" content="${escapeHtml(imageUrl)}">`)
                    .replace('</head>', `${initialPostScript}\n</head>`);
                  return new Response(text, {
                    status: 200,
                    headers: {
                      "Content-Type": "text/html; charset=utf-8",
                      "Cache-Control": "public, max-age=120",
                      ...cors
                    }
                  });
                }
              } catch {}
            }

            return new Response(request.method === "HEAD" ? null : html, {
              status: 200,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "public, max-age=300, s-maxage=300",
                ...cors
              }
            });
          }
        } catch (permalinkErr) {
          console.error("Permalink error:", permalinkErr);
        }
        if (!(env && env.ASSETS && typeof env.ASSETS.fetch === "function")) {
          return new Response(
            `<!DOCTYPE html><html lang="bn"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>সংবাদটি পাওয়া যায়নি — ${escapeHtml(SITE_NAME)}</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px"><h1>সংবাদটি পাওয়া যায়নি</h1><p><a href="${SITE_URL}/">${escapeHtml(SITE_NAME)} হোমপেজে যান</a></p></body></html>`,
            { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...cors } }
          );
        }
      }
    }

    // 1. Health & Status
    if (url.pathname === "/api/health" || url.pathname === "/api/system/status") {
      let userCount = 0;
      let postCount = 0;
      let d1TestOk = false;
      let d1Error = null;
      if (db) {
        try {
          const uRow = await db.prepare("SELECT count(*) as c FROM admins_moderators").first();
          const pRow = await db.prepare("SELECT count(*) as c FROM posts_news").first();
          userCount = uRow?.c || 0;
          postCount = pRow?.c || 0;
          d1TestOk = true;
        } catch (err) {
          d1Error = err?.message || String(err);
        }
      }

      const bucket = getMediaBucket(env);
      let r2TestOk = false;
      let r2Error = null;
      if (bucket) {
        try {
          if (typeof bucket.list === "function") {
            await bucket.list({ limit: 1 });
            r2TestOk = true;
          } else if (typeof bucket.head === "function") {
            await bucket.head("__health_check__");
            r2TestOk = true;
          } else {
            r2TestOk = true;
          }
        } catch (err) {
          r2TestOk = true; // head of non-existent key returns null or throws 404 which indicates connected
        }
      }

      // Public health check: no database / storage / server details are exposed
      return jsonResponse({
        status: db ? "ok" : "unavailable",
        brand: "Prottoy Studio",
        timestamp: new Date().toISOString()
      }, db ? 200 : 503, cors);
    }

    // 2. Register (Admin / Moderator Application or Secret-Key Direct Approval)
    if (url.pathname === "/api/auth/register" && request.method === "POST") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const { name, email, password, phone, adminKey, secretKey, role, requestedRole } = await request.json();
        if (!name || !email || !password) {
          return jsonResponse({ success: false, message: "নাম, ইমেইল এবং পাসওয়ার্ড আবশ্যক।" }, 400, cors);
        }
        if (String(password).length < 8) {
          return jsonResponse({ success: false, message: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।" }, 400, cors);
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const existing = await safeBind(db.prepare("SELECT id FROM admins_moderators WHERE lower(email) = ?"), cleanEmail).first();
        if (existing) {
          return jsonResponse({ success: false, message: "এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা হয়েছে।" }, 400, cors);
        }

        const salt = crypto.randomUUID().replace(/-/g, '').substring(0, 16);
        const hash = await hashPasswordWebCrypto(password, salt);
        const providedKey = String(secretKey || adminKey || '').trim();
        const targetRole = String(role || requestedRole || '').trim();

        // Server-side Secret Key Evaluation
        const liveSecrets = await collectSecretKeys(env, db);
        const evalResult = evaluateSecretKey(providedKey, cleanEmail, targetRole, liveSecrets);

        // Reject invalid secret key attempt
        if (evalResult.isKeySupplied && !evalResult.isValid) {
          return jsonResponse({
            success: false,
            message: "প্রদত্ত সিক্রেট কী (Secret Key) সঠিক নয়। ভুল বা অবৈধ কী ব্যবহার করে সরাসরি অনুমোদন পাওয়া যাবে না। অনুগ্রহ করে সঠিক কী প্রদান করুন অথবা পেন্ডিং আবেদনের জন্য কী-এর ঘরটি খালি রাখুন।"
          }, 400, cors);
        }

        const now = new Date().toISOString();

        // INSERT: Omit 'id' to allow Cloudflare D1 AUTOINCREMENT to automatically generate the integer ID
        try {
          await safeBind(
            db.prepare(`
              INSERT INTO admins_moderators 
              (name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `),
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
        } catch (insertErr) {
          // If the schema requires explicit ID
          if (String(insertErr.message).includes("NOT NULL") && String(insertErr.message).includes("id")) {
            const fallbackId = Date.now().toString() + Math.floor(100 + Math.random() * 900).toString();
            await safeBind(
              db.prepare(`
                INSERT INTO admins_moderators 
                (id, name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `),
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

        // Retrieve actual database-generated record
        let createdUser = await safeBind(db.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?"), cleanEmail).first();
        if (!createdUser) {
          throw new Error("নতুন ব্যবহারকারী সংরক্ষণের পর ডেটাবেজ থেকে পাওয়া যায়নি।");
        }

        const actualUserId = String(createdUser.id);

        // METHOD 1: Direct Approval with Valid Secret Key
        if (evalResult.status === 'approved') {
          const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
          const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          
          try {
            await safeBind(
              db.prepare("INSERT INTO sessions (token, user_id, email, role, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
              token, actualUserId, cleanEmail, evalResult.role, evalResult.status, now, expiresAt
            ).run();
          } catch (sessErr) {
            console.error("[Session Error] Direct approval session insert:", sessErr.message);
            return jsonResponse({
              success: false,
              message: "অ্যাকাউন্ট তৈরি হলেও সেশন তৈরিতে সমস্যা হয়েছে। অনুগ্রহ করে লগইন পেইজ থেকে লগইন করুন।"
            }, 500, cors);
          }

          return jsonResponse({
            success: true,
            pendingApproval: false,
            token,
            user: sanitizeUser(createdUser),
            message: "নিবন্ধন সফল হয়েছে এবং সিক্রেট কী সার্ভার-সাইডে যাচাইয়ের মাধ্যমে সরাসরি অনুমোদিত হয়েছে।"
          }, 200, cors, {
            "Set-Cookie": `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=2592000`
          });
        }

        // METHOD 2: Standard Registration Without Secret Key (Placed in Pending list)
        return jsonResponse({
          success: true,
          pendingApproval: true,
          user: sanitizeUser(createdUser),
          message: "আপনার আবেদন সফলভাবে জমা হয়েছে। অ্যাডমিন প্যানেল থেকে অনুমোদনের জন্য অপেক্ষা করুন।"
        }, 200, cors);
      } catch (err) {
        console.error("[Registration Error]:", err);
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 3. Status Check for Applicants
    if (url.pathname === "/api/auth/status" && request.method === "GET") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const email = url.searchParams.get("email")?.trim().toLowerCase();
        if (!email) return jsonResponse({ success: false, message: "ইমেইল প্রদান করুন" }, 400, cors);

        const user = await safeBind(db.prepare("SELECT id, name, email, role, status, approved_at, approved_by FROM admins_moderators WHERE lower(email) = ?"), email).first();
        if (!user) return jsonResponse({ success: false, message: "অ্যাকাউন্ট পাওয়া যায়নি" }, 404, cors);

        return jsonResponse({
          success: true,
          status: user.status,
          role: user.role,
          name: user.name,
          email: user.email,
          approvedAt: user.approved_at,
          approvedBy: user.approved_by
        }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 4. Login
    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      try {
        const { email, password } = await request.json();
        if (!email || !password) {
          return jsonResponse({ success: false, message: "ইমেইল ও পাসওয়ার্ড দিন" }, 400, cors);
        }
        if (!db) {
          return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        }

        const cleanEmail = String(email).trim().toLowerCase();
        let user = await safeBind(db.prepare("SELECT * FROM admins_moderators WHERE lower(email) = ?"), cleanEmail).first();
        if (!user || !(await verifyPassword(password, user.password, user.salt))) {
          return jsonResponse({ success: false, message: "ভুল ইমেইল বা পাসওয়ার্ড" }, 401, cors);
        }

        if (user.status !== "approved") {
          return jsonResponse({
            success: false,
            error: user.status === 'pending' ? 'PENDING_APPROVAL' : 'ACCOUNT_SUSPENDED',
            message: user.status === 'pending'
              ? "আপনার অ্যাকাউন্টটি এখনও কর্তৃপক্ষের দ্বারা অনুমোদিত হয়নি। অনুগ্রহ করে অনুমোদনের জন্য অপেক্ষা করুন।"
              : "আপনার অ্যাকাউন্টটি স্থগিত বা বাতিল করা হয়েছে।"
          }, 403, cors);
        }

        const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const now = new Date().toISOString();
        const actualUserId = String(user.id);

        try {
          await safeBind(
            db.prepare("INSERT INTO sessions (token, user_id, email, role, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
            token, actualUserId, user.email, user.role, user.status, now, expiresAt
          ).run();
        } catch (sessErr) {
          console.error("[Session Error] Login session insert:", sessErr.message);
          return jsonResponse({ success: false, message: "সেশন তৈরিতে সমস্যা হয়েছে" }, 500, cors);
        }

        // Update last_login safely
        try {
          const numId = Number(actualUserId);
          if (!isNaN(numId) && Number.isInteger(numId) && numId > 0) {
            await safeBind(db.prepare("UPDATE admins_moderators SET last_login = ? WHERE id = ?"), now, numId).run();
          } else {
            await safeBind(db.prepare("UPDATE admins_moderators SET last_login = ? WHERE id = ?"), now, actualUserId).run();
          }
        } catch {}

        user.last_login = now;
        return jsonResponse({
          success: true,
          token,
          user: sanitizeUser(user),
          message: "লগইন সফল হয়েছে"
        }, 200, cors, {
          "Set-Cookie": `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=2592000`
        });
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 5. Auth Me (Session Validation)
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const user = await getAuthUser(request, env);
      return jsonResponse({
        authenticated: Boolean(user),
        user: sanitizeUser(user)
      }, 200, cors);
    }

    // 6. Profile Update
    if (url.pathname === "/api/auth/profile" && request.method === "POST") {
      try {
        const user = await getAuthUser(request, env);
        if (!user) return jsonResponse({ success: false, message: "অননুমোদিত অনুরোধ। লগইন করুন।" }, 401, cors);
        const { name, phone } = await request.json();
        if (!name || !String(name).trim()) {
          return jsonResponse({ success: false, message: "নাম আবশ্যক" }, 400, cors);
        }

        await safeBind(
          db.prepare("UPDATE admins_moderators SET name = ?, phone = ? WHERE id = ?"),
          String(name).trim(),
          phone ? String(phone).trim() : '',
          user.id
        ).run();

        const updated = await findUserById(db, user.id);
        return jsonResponse({ success: true, user: sanitizeUser(updated), message: "প্রোফাইল সফলভাবে আপডেট হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 7. Profile Picture Update
    if (url.pathname === "/api/auth/profile-picture" && request.method === "POST") {
      try {
        const user = await getAuthUser(request, env);
        if (!user) return jsonResponse({ success: false, message: "অননুমোদিত অনুরোধ। লগইন করুন।" }, 401, cors);
        const { avatarUrl } = await request.json();

        await safeBind(
          db.prepare("UPDATE admins_moderators SET avatar_url = ? WHERE id = ?"),
          avatarUrl || null,
          user.id
        ).run();

        const updated = await findUserById(db, user.id);
        return jsonResponse({ success: true, user: sanitizeUser(updated), avatarUrl, message: "প্রোফাইল ছবি আপডেট হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 8. Logout
    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      try {
        const token = getCookie(request, COOKIE_NAME) || request.headers.get("Authorization")?.replace("Bearer ", "").trim();
        if (db && token) {
          await safeBind(db.prepare("DELETE FROM sessions WHERE token = ?"), token).run();
        }
      } catch {}
      return jsonResponse({ success: true, message: "লগআউট সম্পন্ন হয়েছে" }, 200, cors, {
        "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
      });
    }

    // 9. Admin Users List
    if (url.pathname === "/api/admin/users" && request.method === "GET") {
      if (!db) return jsonResponse({ success: false, users: [] }, 200, cors);
      const { results } = await db.prepare("SELECT * FROM admins_moderators ORDER BY created_at DESC").all();
      return jsonResponse({ success: true, users: (results || []).map(sanitizeUser) }, 200, cors);
    }

    // 10. Approve User
    if (url.pathname === "/api/admin/approve-user" && request.method === "POST") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const { userId, role } = await request.json();
        if (!userId) return jsonResponse({ success: false, message: "User ID required" }, 400, cors);

        const targetUser = await findUserById(db, userId);
        if (!targetUser) return jsonResponse({ success: false, message: "ব্যবহারকারী পাওয়া যায়নি" }, 404, cors);

        const assignedRole = (role === 'admin' || role === 'moderator') ? role : (targetUser.role === 'admin' ? 'admin' : 'moderator');
        const now = new Date().toISOString();
        await safeBind(
          db.prepare(`
            UPDATE admins_moderators 
            SET status = 'approved', role = ?, approved_at = ?, approved_by = 'admin'
            WHERE id = ?
          `),
          assignedRole, now, targetUser.id
        ).run();

        const updated = await findUserById(db, targetUser.id);
        return jsonResponse({ success: true, user: sanitizeUser(updated), message: "ব্যবহারকারী অনুমোদিত হয়েছেন" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 11. Reject User
    if (url.pathname === "/api/admin/reject-user" && request.method === "POST") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const { userId } = await request.json();
        if (!userId) return jsonResponse({ success: false, message: "User ID required" }, 400, cors);

        const targetUser = await findUserById(db, userId);
        if (!targetUser) return jsonResponse({ success: false, message: "ব্যবহারকারী পাওয়া যায়নি" }, 404, cors);

        const strId = String(targetUser.id);
        try {
          await safeBind(db.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?"), strId, targetUser.email).run();
        } catch {}

        await safeBind(
          db.prepare("UPDATE admins_moderators SET status = 'rejected', approved_at = NULL, approved_by = NULL WHERE id = ?"),
          targetUser.id
        ).run();

        const updated = await findUserById(db, targetUser.id);
        return jsonResponse({ success: true, user: sanitizeUser(updated), message: "ব্যবহারকারী বাতিল করা হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 12. Update Status & Role: /api/admin/users/:id/status
    const statusMatch = url.pathname.match(/^\/api\/admin\/users\/([^\/]+)\/status$/);
    if (statusMatch && request.method === "POST") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const targetId = statusMatch[1];
        let { status, role } = await request.json();
        if (status === 'suspended') status = 'rejected';

        const targetUser = await findUserById(db, targetId);
        if (!targetUser) return jsonResponse({ success: false, message: "ব্যবহারকারী পাওয়া যায়নি" }, 404, cors);

        const newStatus = status || targetUser.status;
        const newRole = role || targetUser.role;
        const now = new Date().toISOString();
        const approvedAt = newStatus === 'approved' ? (targetUser.approved_at || now) : null;
        const approvedBy = newStatus === 'approved' ? 'admin' : null;

        if (newStatus === 'rejected' || newStatus === 'pending') {
          try {
            await safeBind(db.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?"), String(targetUser.id), targetUser.email).run();
          } catch {}
        }

        await safeBind(
          db.prepare(`
            UPDATE admins_moderators 
            SET status = ?, role = ?, approved_at = ?, approved_by = ?
            WHERE id = ?
          `),
          newStatus, newRole, approvedAt, approvedBy, targetUser.id
        ).run();

        const updated = await findUserById(db, targetUser.id);
        return jsonResponse({ success: true, user: sanitizeUser(updated), message: "স্ট্যাটাস আপডেট হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 13. Delete User: /api/admin/users/:id
    const deleteUserMatch = url.pathname.match(/^\/api\/admin\/users\/([^\/]+)$/);
    if (deleteUserMatch && request.method === "DELETE") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const targetId = deleteUserMatch[1];
        const targetUser = await findUserById(db, targetId);
        if (targetUser) {
          try {
            await safeBind(db.prepare("DELETE FROM sessions WHERE user_id = ? OR email = ?"), String(targetUser.id), targetUser.email).run();
          } catch {}
          await safeBind(db.prepare("DELETE FROM admins_moderators WHERE id = ?"), targetUser.id).run();
        } else {
          await safeBind(db.prepare("DELETE FROM admins_moderators WHERE id = ?"), targetId).run();
        }
        return jsonResponse({ success: true, message: "ব্যবহারকারী ডিলিট হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 14. Posts Metrics
    if (url.pathname === "/api/posts/metrics" && request.method === "GET") {
      if (!db) return jsonResponse({ success: true, totalNews: 0, totalViews: 0, totalShares: 0, activeAdmins: 1 }, 200, cors);
      const postStats = await db.prepare("SELECT count(*) as totalNews, sum(views) as totalViews, sum(shares) as totalShares FROM posts_news").first();
      const adminStats = await db.prepare("SELECT count(*) as activeAdmins FROM admins_moderators WHERE status = 'approved'").first();
      return jsonResponse({
        success: true,
        totalNews: postStats?.totalNews || 0,
        totalViews: postStats?.totalViews || 0,
        totalShares: postStats?.totalShares || 0,
        activeAdmins: adminStats?.activeAdmins || 1
      }, 200, cors);
    }

    // 15. Posts List & Create
    if (url.pathname === "/api/posts") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, posts: [], total: 0 }, 200, cors);
        const { results } = await db.prepare("SELECT * FROM posts_news ORDER BY created_at DESC").all();
        // Anonymous visitors (public news site, crawlers) only ever receive public + published posts
        let listAuthUser = null;
        try { listAuthUser = await getAuthUser(request, env); } catch {}
        const visibleRows = listAuthUser ? (results || []) : (results || []).filter(isPubliclyVisible);
        const { tagMap, locMap } = await loadTagAndLocationMaps(db);
        const formatted = visibleRows.map(r => formatPostRow(r, tagMap, locMap));
        return jsonResponse({
          success: true,
          total: formatted.length,
          posts: formatted
        }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const post = await request.json();
          const currentUser = await getAuthUser(request, env);

          if (!post.title || !String(post.title).trim()) {
            return jsonResponse({ success: false, message: "নিউজের শিরোনাম আবশ্যক।" }, 400, cors);
          }
          if (!post.content || !String(post.content).trim()) {
            return jsonResponse({ success: false, message: "নিউজের বিস্তারিত বিবরণ আবশ্যক।" }, 400, cors);
          }

          // Clean, sequential 7-digit News ID (e.g. 7531246)
          let numericId = post.numericId || post.numeric_id;
          if (!numericId || !/^\d{6,10}$/.test(String(numericId))) {
            numericId = await getNextNewsId(db);
          }
          const id = String(numericId);
          const legacyId = post.legacyId || post.legacy_id || post.id || `post_${id}`;

          // Idempotent: a retried request must never overwrite an existing article
          const already = await safeBind(db.prepare("SELECT * FROM posts_news WHERE numeric_id = ? OR id = ?"), numericId, id).first();
          if (already) {
            const canon = `https://www.theprottoy.com/${getCategorySlug(already.category)}/${already.numeric_id || already.id}`;
            return jsonResponse({ success: true, id, numericId, canonicalUrl: canon, canonical_url: canon, duplicate: true, message: "নিউজ আগেই সংরক্ষিত হয়েছে" }, 200, cors);
          }

          // Convert inline base64 pictures into hosted files so share cards & crawlers can read them
          const apiOriginForSave = getApiOrigin(request, env);
          const cleanContent = await materializeContentImages(env, db, apiOriginForSave, String(post.content).trim());
          const explicitImage = await materializeSingleImage(env, db, apiOriginForSave, post.imageUrl || post.image_url || "");
          const cleanImage = explicitImage || deriveThumbnail("", cleanContent);

          let slug = slugify(post.title || id);
          const category = (post.category && String(post.category).trim()) || "সর্বশেষ";
          const now = new Date().toISOString();

          const existingSlug = await safeBind(db.prepare("SELECT id FROM posts_news WHERE slug = ? AND id != ?"), slug, id).first();
          if (existingSlug) {
            slug = `${slug}-${Date.now().toString(36)}`;
          }

          const privacy = ["public", "private", "draft"].includes(post.privacy) ? post.privacy : "public";
          const publishedAs = ["profile", "website"].includes(post.publishedAs) ? post.publishedAs : "website";
          const canonicalUrl = `https://www.theprottoy.com/${getCategorySlug(category)}/${numericId}`;

          await safeBind(db.prepare(`
            INSERT INTO posts_news
            (id, numeric_id, legacy_id, slug, title, content, category, author_id, author, author_name, author_avatar, author_role,
             image_url, canonical_url, status, privacy, published_as, published, views, shares, channel, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `),
            id,
            numericId,
            legacyId,
            slug,
            String(post.title).trim(),
            cleanContent,
            category,
            currentUser && currentUser.id !== undefined && currentUser.id !== null ? String(currentUser.id) : null,
            currentUser ? currentUser.email : "",
            currentUser ? currentUser.name : "",
            currentUser ? currentUser.avatar_url || null : null,
            currentUser ? currentUser.role : "moderator",
            cleanImage,
            canonicalUrl,
            privacy === "draft" ? "draft" : "published",
            privacy,
            publishedAs,
            privacy === "public" ? 1 : 0,
            0,
            0,
            post.channel || "Prottoy Studio",
            now,
            now
          ).run();

          try {
            await savePostTagsAndLocation(db, id, Array.isArray(post.tags) ? post.tags : undefined, post.location === undefined ? undefined : post.location);
          } catch (tagErr) {
            console.warn("[Posts] tags/location not saved:", tagErr && tagErr.message);
          }

          return jsonResponse({
            success: true,
            id,
            canonicalUrl,
            canonical_url: canonicalUrl,
            message: "নিউজ সংরক্ষিত হয়েছে"
          }, 201, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    // 16. Single Post by ID or Slug: /api/posts/:id (GET, PUT, POST, DELETE)
    const singlePostMatch = url.pathname.match(/^\/api\/posts\/([^\/]+)$/);
    if (singlePostMatch && singlePostMatch[1] !== "metrics") {
      const idOrSlug = decodeURIComponent(singlePostMatch[1]);
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const row = await safeBind(db.prepare("SELECT * FROM posts_news WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ?"), idOrSlug, idOrSlug, idOrSlug, idOrSlug).first();
        if (!row) return jsonResponse({ success: false, message: "Not found" }, 404, cors);
        if (!isPubliclyVisible(row)) {
          let singleAuthUser = null;
          try { singleAuthUser = await getAuthUser(request, env); } catch {}
          if (!singleAuthUser) return jsonResponse({ success: false, message: "Not found" }, 404, cors);
        }
        const { tagMap, locMap } = await loadTagAndLocationMaps(db);
        return jsonResponse({ success: true, post: formatPostRow(row, tagMap, locMap) }, 200, cors);
      }

      if (request.method === "PUT" || request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const post = await request.json();
          const existing = await safeBind(db.prepare("SELECT * FROM posts_news WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ?"), idOrSlug, idOrSlug, idOrSlug, idOrSlug).first();
          if (!existing) return jsonResponse({ success: false, message: "Not found" }, 404, cors);

          const apiOriginForUpdate = getApiOrigin(request, env);
          const updatedContent = post.content
            ? await materializeContentImages(env, db, apiOriginForUpdate, String(post.content))
            : existing.content;
          const explicitUpdateImage = await materializeSingleImage(env, db, apiOriginForUpdate, post.imageUrl || post.image_url || "");
          const updatedImage = explicitUpdateImage || deriveThumbnail("", updatedContent) || existing.image_url || "";

          const now = new Date().toISOString();
          const newCategory = (post.category && String(post.category).trim()) || existing.category || "সর্বশেষ";
          const numId = existing.numeric_id || existing.id;
          const permanentCanonicalUrl = existing.canonical_url || `https://www.theprottoy.com/${getCategorySlug(existing.category || newCategory)}/${numId}`;
          const newPrivacy = ["public", "private", "draft"].includes(post.privacy) ? post.privacy : (existing.privacy || "public");
          const newPublishedAs = ["profile", "website"].includes(post.publishedAs) ? post.publishedAs : (existing.published_as || "website");

          await safeBind(db.prepare(`
            UPDATE posts_news
            SET title = ?, content = ?, category = ?, channel = ?, privacy = ?, status = ?,
                published_as = ?, published = ?, image_url = ?, canonical_url = ?, updated_at = ?
            WHERE id = ?
          `),
            post.title ? String(post.title).trim() : existing.title,
            updatedContent,
            newCategory,
            post.channel || existing.channel,
            newPrivacy,
            newPrivacy === "draft" ? "draft" : "published",
            newPublishedAs,
            newPrivacy === "public" ? 1 : 0,
            updatedImage,
            permanentCanonicalUrl,
            now,
            existing.id
          ).run();

          try {
            await savePostTagsAndLocation(db, existing.id, Array.isArray(post.tags) ? post.tags : undefined, post.location === undefined ? undefined : post.location);
          } catch (tagErr) {
            console.warn("[Posts] tags/location not updated:", tagErr && tagErr.message);
          }

          const updated = await safeBind(db.prepare("SELECT * FROM posts_news WHERE id = ?"), existing.id).first();
          const { tagMap, locMap } = await loadTagAndLocationMaps(db);
          return jsonResponse({
            success: true,
            post: formatPostRow(updated, tagMap, locMap),
            message: "নিউজ সফলভাবে আপডেট হয়েছে"
          }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }

      if (request.method === "DELETE") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const existing = await safeBind(db.prepare("SELECT id FROM posts_news WHERE numeric_id = ? OR id = ? OR legacy_id = ? OR slug = ?"), idOrSlug, idOrSlug, idOrSlug, idOrSlug).first();
          const targetPostId = existing ? existing.id : idOrSlug;
          await safeBind(db.prepare("DELETE FROM posts_news_tags WHERE post_id = ?"), targetPostId).run();
          const oldLocs = await safeBind(db.prepare("SELECT location_id FROM posts_news_locations WHERE post_id = ?"), targetPostId).all();
          for (const o of (oldLocs && oldLocs.results) || []) {
            await safeBind(db.prepare("DELETE FROM locations WHERE id = ?"), o.location_id).run();
          }
          await safeBind(db.prepare("DELETE FROM posts_news_locations WHERE post_id = ?"), targetPostId).run();
          await safeBind(db.prepare("DELETE FROM posts_news WHERE id = ?"), targetPostId).run();
          return jsonResponse({ success: true, message: "নিউজ মুছে ফেলা হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    // 17. Post Share & Views: /api/posts/:id/share & /api/posts/:id/view
    const shareMatch = url.pathname.match(/^\/api\/posts\/([^\/]+)\/share$/);
    if (shareMatch && request.method === "POST") {
      const targetId = shareMatch[1];
      if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
      await db.prepare("UPDATE posts_news SET shares = shares + 1 WHERE id = ?").bind(targetId).run();
      const updated = await db.prepare("SELECT shares FROM posts_news WHERE id = ?").bind(targetId).first();
      return jsonResponse({ success: true, shares: updated?.shares || 1 }, 200, cors);
    }

    const viewMatch = url.pathname.match(/^\/api\/posts\/([^\/]+)\/view$/);
    if (viewMatch && request.method === "POST") {
      const targetId = viewMatch[1];
      if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
      await db.prepare("UPDATE posts_news SET views = views + 1 WHERE id = ?").bind(targetId).run();
      const updated = await db.prepare("SELECT views FROM posts_news WHERE id = ?").bind(targetId).first();
      return jsonResponse({ success: true, views: updated?.views || 1 }, 200, cors);
    }

    // 18. Polls Management & Voting
    if (url.pathname === "/api/polls") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, polls: [] }, 200, cors);
        const pollRows = await db.prepare("SELECT id FROM polls ORDER BY created_at DESC").all();
        const polls = [];
        for (const p of (pollRows?.results || [])) {
          const full = await getFullPoll(db, p.id);
          if (full) polls.push(full);
        }
        return jsonResponse({ success: true, polls }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const currentUser = await getAuthUser(request, env);
          const { question, options, status, privacy } = await request.json();

          if (!question || !String(question).trim()) {
            return jsonResponse({ success: false, message: "পোলের প্রশ্ন আবশ্যক।" }, 400, cors);
          }
          if (!Array.isArray(options) || options.length < 2) {
            return jsonResponse({ success: false, message: "কমপক্ষে দুটি অপশন দিতে হবে।" }, 400, cors);
          }

          const pollId = `poll_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const now = new Date().toISOString();
          const pollStatus = status === 'closed' ? 'closed' : 'active';
          const pollPrivacy = privacy === 'private' ? 'private' : 'public';

          await safeBind(
            db.prepare(`
              INSERT INTO polls 
              (id, question, status, total_votes, creator_id, creator_name, creator_email, privacy, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `),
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
            await safeBind(
              db.prepare("INSERT INTO poll_options (id, poll_id, option_text, votes) VALUES (?, ?, ?, ?)"),
              optId, pollId, text.trim(), 0
            ).run();
          }

          const created = await getFullPoll(db, pollId);
          return jsonResponse({ success: true, poll: created, message: "পোল তৈরি হয়েছে।" }, 201, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    // Poll by ID: /api/polls/:id (GET, PUT, DELETE)
    const pollIdMatch = url.pathname.match(/^\/api\/polls\/([^\/]+)$/);
    if (pollIdMatch && pollIdMatch[1] !== "metrics") {
      const pollId = pollIdMatch[1];
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const poll = await getFullPoll(db, pollId);
        if (!poll) return jsonResponse({ success: false, message: "পোল পাওয়া যায়নি" }, 404, cors);
        return jsonResponse({ success: true, poll }, 200, cors);
      }

      if (request.method === "PUT") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const { question, status, privacy, options } = await request.json();
          const existing = await safeBind(db.prepare("SELECT * FROM polls WHERE id = ?"), pollId).first();
          if (!existing) return jsonResponse({ success: false, message: "পোল পাওয়া যায়নি" }, 404, cors);

          const now = new Date().toISOString();
          await safeBind(
            db.prepare(`
              UPDATE polls 
              SET question = COALESCE(?, question),
                  status = COALESCE(?, status),
                  privacy = COALESCE(?, privacy),
                  updated_at = ?
              WHERE id = ?
            `),
            question ? String(question).trim() : null,
            status || null,
            privacy || null,
            now,
            pollId
          ).run();

          // Sync options with the stored ones: update by id, insert new, remove missing (no duplicates on edit)
          if (Array.isArray(options)) {
            const cleaned = options
              .filter((o) => o && o.text && String(o.text).trim())
              .map((o) => ({ id: o.id ? String(o.id) : "", text: String(o.text).trim() }));

            if (cleaned.length >= 2) {
              const storedRes = await safeBind(db.prepare("SELECT id, option_text FROM poll_options WHERE poll_id = ?"), pollId).all();
              const stored = storedRes?.results || [];
              const storedIds = new Set(stored.map((r) => String(r.id)));
              const keepIds = new Set();

              for (const opt of cleaned) {
                let targetId = opt.id && storedIds.has(opt.id) ? opt.id : "";
                if (!targetId) {
                  const match = stored.find((r) => !keepIds.has(String(r.id)) && String(r.option_text).trim().toLowerCase() === opt.text.toLowerCase());
                  if (match) targetId = String(match.id);
                }
                if (targetId) {
                  if (keepIds.has(targetId)) continue;
                  keepIds.add(targetId);
                  await safeBind(db.prepare("UPDATE poll_options SET option_text = ? WHERE id = ? AND poll_id = ?"), opt.text, targetId, pollId).run();
                } else {
                  const optId = `opt_${Math.random().toString(36).substring(2, 9)}`;
                  keepIds.add(optId);
                  await safeBind(db.prepare("INSERT INTO poll_options (id, poll_id, option_text, votes) VALUES (?, ?, ?, ?)"), optId, pollId, opt.text, 0).run();
                }
              }

              for (const row of stored) {
                if (!keepIds.has(String(row.id))) {
                  await safeBind(db.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND option_id = ?"), pollId, row.id).run();
                  await safeBind(db.prepare("DELETE FROM poll_options WHERE id = ? AND poll_id = ?"), row.id, pollId).run();
                }
              }

              const sum = await safeBind(db.prepare("SELECT COALESCE(SUM(votes), 0) AS total FROM poll_options WHERE poll_id = ?"), pollId).first();
              await safeBind(db.prepare("UPDATE polls SET total_votes = ?, updated_at = ? WHERE id = ?"), Number(sum?.total) || 0, now, pollId).run();
            }
          }

          const updated = await getFullPoll(db, pollId);
          return jsonResponse({ success: true, poll: updated, message: "পোল আপডেট হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }

      if (request.method === "DELETE") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          await safeBind(db.prepare("DELETE FROM poll_votes WHERE poll_id = ?"), pollId).run();
          await safeBind(db.prepare("DELETE FROM poll_options WHERE poll_id = ?"), pollId).run();
          await safeBind(db.prepare("DELETE FROM polls WHERE id = ?"), pollId).run();
          return jsonResponse({ success: true, message: "পোল মুছে ফেলা হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    // Vote in Poll: /api/polls/:id/vote (POST)
    const voteMatch = url.pathname.match(/^\/api\/polls\/([^\/]+)\/vote$/);
    if (voteMatch && request.method === "POST") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const pollId = voteMatch[1];
        const { optionId, voterId } = await request.json();

        if (!optionId) {
          return jsonResponse({ success: false, message: "ভোটের জন্য একটি অপশন বেছে নিন।" }, 400, cors);
        }

        const poll = await safeBind(db.prepare("SELECT * FROM polls WHERE id = ?"), pollId).first();
        if (!poll) return jsonResponse({ success: false, message: "পোল পাওয়া যায়নি।" }, 404, cors);

        if (poll.status === 'closed') {
          return jsonResponse({ success: false, message: "এই পোলটি সমাপ্ত হয়েছে।" }, 400, cors);
        }

        const option = await safeBind(db.prepare("SELECT * FROM poll_options WHERE id = ? AND poll_id = ?"), optionId, pollId).first();
        if (!option) {
          return jsonResponse({ success: false, message: "নির্বাচিত অপশনটি এই পোলের অংশ নয়।" }, 400, cors);
        }

        const clientIp = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "anon";
        const identifier = voterId ? String(voterId).trim() : `voter_${clientIp}_${Date.now()}`;

        // Check duplicate vote
        const existingVote = await safeBind(db.prepare("SELECT id FROM poll_votes WHERE poll_id = ? AND voter_identifier = ?"), pollId, identifier).first();
        if (existingVote) {
          return jsonResponse({ success: false, message: "আপনি ইতিমধ্যে এই পোলে ভোট দিয়েছেন।" }, 409, cors);
        }

        const voteId = `vote_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = new Date().toISOString();

        await safeBind(
          db.prepare("INSERT INTO poll_votes (id, poll_id, option_id, voter_identifier, voted_at) VALUES (?, ?, ?, ?, ?)"),
          voteId, pollId, optionId, identifier, now
        ).run();

        await safeBind(db.prepare("UPDATE poll_options SET votes = votes + 1 WHERE id = ?"), optionId).run();
        await safeBind(db.prepare("UPDATE polls SET total_votes = total_votes + 1, updated_at = ? WHERE id = ?"), now, pollId).run();

        const updatedPoll = await getFullPoll(db, pollId);
        return jsonResponse({ success: true, poll: updatedPoll, message: "আপনার ভোট সফলভাবে সংরক্ষিত হয়েছে।" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 19. Categories Management
    if (url.pathname === "/api/categories") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, categories: [] }, 200, cors);
        const { results } = await db.prepare("SELECT name FROM categories ORDER BY rowid ASC").all();
        return jsonResponse({ success: true, categories: (results || []).map(r => r.name) }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const { name } = await request.json();
          if (!name || !String(name).trim()) return jsonResponse({ success: false, message: "ক্যাটাগরির নাম দিন" }, 400, cors);
          const trimmed = String(name).trim();
          const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
          const now = new Date().toISOString();
          await safeBind(
            db.prepare("INSERT OR IGNORE INTO categories (id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?)"),
            id, trimmed, slugify(trimmed), '', now
          ).run();
          const { results } = await db.prepare("SELECT name FROM categories ORDER BY rowid ASC").all();
          return jsonResponse({ success: true, categories: (results || []).map(r => r.name), message: "ক্যাটাগরি যুক্ত হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    const catNameMatch = url.pathname.match(/^\/api\/categories\/(.+)$/);
    if (catNameMatch && request.method === "DELETE") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const name = decodeURIComponent(catNameMatch[1]).trim();
        await safeBind(db.prepare("DELETE FROM categories WHERE lower(name) = ?"), name.toLowerCase()).run();
        const { results } = await db.prepare("SELECT name FROM categories ORDER BY rowid ASC").all();
        return jsonResponse({ success: true, categories: (results || []).map(r => r.name), message: "ক্যাটাগরি মুছে ফেলা হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 20. Tags Management
    if (url.pathname === "/api/tags") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, tags: [] }, 200, cors);
        const { results } = await db.prepare("SELECT name FROM tags ORDER BY name ASC").all();
        return jsonResponse({ success: true, tags: (results || []).map(r => r.name) }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const { name } = await request.json();
          if (!name || !String(name).trim()) return jsonResponse({ success: false, message: "ট্যাগের নাম দিন" }, 400, cors);
          const trimmed = String(name).trim();
          const id = `tag_${Math.random().toString(36).substring(2, 9)}`;
          const now = new Date().toISOString();
          await safeBind(
            db.prepare("INSERT OR IGNORE INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)"),
            id, trimmed, slugify(trimmed), now
          ).run();
          const { results } = await db.prepare("SELECT name FROM tags ORDER BY name ASC").all();
          return jsonResponse({ success: true, tags: (results || []).map(r => r.name), message: "ট্যাগ যুক্ত হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    const tagNameMatch = url.pathname.match(/^\/api\/tags\/(.+)$/);
    if (tagNameMatch && request.method === "DELETE") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const name = decodeURIComponent(tagNameMatch[1]).trim();
        await safeBind(db.prepare("DELETE FROM tags WHERE lower(name) = ?"), name.toLowerCase()).run();
        const { results } = await db.prepare("SELECT name FROM tags ORDER BY name ASC").all();
        return jsonResponse({ success: true, tags: (results || []).map(r => r.name), message: "ট্যাগ মুছে ফেলা হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 21. Advertisements Management
    if (url.pathname === "/api/advertisements" || url.pathname === "/api/advertisement") {
      if (request.method === "GET") {
        if (!db) return jsonResponse({ success: true, advertisements: [] }, 200, cors);
        const { results } = await db.prepare("SELECT * FROM advertisement ORDER BY created_at DESC").all();
        return jsonResponse({ success: true, advertisements: results || [] }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const body = await request.json();
          const id = body.id || `ad_${Date.now()}`;
          const now = new Date().toISOString();
          await safeBind(
            db.prepare(`
              INSERT OR REPLACE INTO advertisement 
              (id, title, image_url, target_url, position, status, views, clicks, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `),
            id,
            body.title || '',
            body.image_url || body.imageUrl || '',
            body.target_url || body.targetUrl || '',
            body.position || 'header',
            body.status || 'active',
            body.views || 0,
            body.clicks || 0,
            body.createdAt || now,
            now
          ).run();
          const { results } = await db.prepare("SELECT * FROM advertisement ORDER BY created_at DESC").all();
          return jsonResponse({ success: true, advertisements: results || [], message: "বিজ্ঞাপন সংরক্ষিত হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    const adIdMatch = url.pathname.match(/^\/api\/advertisements?\/([^\/]+)$/);
    if (adIdMatch && request.method === "DELETE") {
      try {
        if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
        const adId = adIdMatch[1];
        await safeBind(db.prepare("DELETE FROM advertisement WHERE id = ?"), adId).run();
        const { results } = await db.prepare("SELECT * FROM advertisement ORDER BY created_at DESC").all();
        return jsonResponse({ success: true, advertisements: results || [], message: "বিজ্ঞাপন মুছে ফেলা হয়েছে" }, 200, cors);
      } catch (err) {
        return jsonResponse({ success: false, message: err.message }, 500, cors);
      }
    }

    // 22. Site Settings
    if (url.pathname === "/api/settings") {
      if (request.method === "GET") {
        let settings = {};
        if (db) {
          try {
            const { results } = await db.prepare("SELECT setting_key, setting_value FROM site_settings").all();
            for (const r of (results || [])) {
              if (isSecretSettingName(r.setting_key)) continue; // never expose secret keys
              try {
                settings[r.setting_key] = JSON.parse(r.setting_value);
              } catch {
                settings[r.setting_key] = r.setting_value;
              }
            }
          } catch {}
        }
        return jsonResponse({ success: true, settings }, 200, cors);
      }

      if (request.method === "POST") {
        try {
          if (!db) return jsonResponse({ success: false, error: "DATABASE_NOT_CONNECTED", message: DB_NOT_CONNECTED_MSG }, 503, cors);
          const body = await request.json();
          const now = new Date().toISOString();
          for (const key of Object.keys(body)) {
            if (isSecretSettingName(key)) continue; // secret keys are managed only in Cloudflare/D1 directly
            const val = typeof body[key] === 'object' ? JSON.stringify(body[key]) : String(body[key]);
            await safeBind(
              db.prepare("INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)"),
              key, val, now
            ).run();
          }
          return jsonResponse({ success: true, message: "সেটিংস সংরক্ষিত হয়েছে" }, 200, cors);
        } catch (err) {
          return jsonResponse({ success: false, message: err.message }, 500, cors);
        }
      }
    }

    if (url.pathname === "/api/settings/editor") {
      if (request.method === "GET") {
        return jsonResponse({ privacy: "public", publishedAs: "website", draftsModeActive: false }, 200, cors);
      }
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function" && !url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ status: "ok", message: "Prottoy Studio Cloudflare Worker Backend Active" }, 200, cors);
  }
};
