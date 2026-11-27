/**
 * Cloudflare D1 Database Engine for Prottoy Studio Admin Panel
 * Backed by persistent SQLite via sql.js with full Cloudflare D1 API parity.
 */

import initSqlJs from 'sql.js';
import type { Database as SqlJsDatabase, QueryExecResult } from 'sql.js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_FILE = path.resolve(__dirname, '..', 'bongoeye-d1.sqlite');

export interface D1RunResult {
  success: boolean;
  meta: {
    changes: number;
    last_row_id: number;
    duration: number;
  };
}

export interface D1AllResult<T = any> {
  results: T[];
  success: boolean;
  meta: {
    duration: number;
  };
}


// Previous app names that must be replaced by "Prottoy Studio" in stored data
const LEGACY_BRAND_NAMES: string[] = ['BongoEye', 'ProttoyEditor', 'EditorProttoy News Portal', 'The Prottoy'];
const BRAND_NAME_COLUMNS: [string, string][] = [
  ['posts_news', 'channel'],
  ['posts_news', 'author_name'],
  ['admins_moderators', 'name'],
  ['polls', 'creator_name'],
  ['advertisement', 'title']
];

// Prottoy Studio standard news categories (display order matters)
export const PROTTOY_CATEGORIES: string[] = [
  "সর্বশেষ", "জাতীয়", "রাজনীতি", "আন্তর্জাতিক", "অর্থনীতি", "সারাদেশ", "খেলাধুলা", "বিনোদন", "তথ্যপ্রযুক্তি", "জীবনযাপন", "মতামত", "ব্রেকিং নিউজ", "ইসলাম ও জীবন", "শিক্ষাঙ্গন", "চাকরি", "বিজ্ঞান ও প্রযুক্তি"
];

// Old category name -> new category name (used once when migrating existing posts)
const LEGACY_CATEGORY_MAP: Record<string, string> = {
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

export class D1PreparedStatement {
  private query: string;
  private params: any[] = [];
  private db: SqlJsDatabase;
  private onMutate?: () => void;

  constructor(query: string, db: SqlJsDatabase, onMutate?: () => void) {
    this.query = query;
    this.db = db;
    this.onMutate = onMutate;
  }

  bind(...params: any[]): D1PreparedStatement {
    this.params = params.map(p => {
      if (p === undefined) return null;
      if (typeof p === 'boolean') return p ? 1 : 0;
      return p;
    });
    return this;
  }

  async run(): Promise<D1RunResult> {
    const start = Date.now();
    try {
      this.db.run(this.query, this.params);
      const changesRes = this.db.exec("SELECT changes() AS ch, last_insert_rowid() AS lid");
      let changes = 0;
      let last_row_id = 0;
      if (changesRes.length > 0 && changesRes[0].values.length > 0) {
        changes = Number(changesRes[0].values[0][0]) || 0;
        last_row_id = Number(changesRes[0].values[0][1]) || 0;
      }
      if (this.onMutate) {
        this.onMutate();
      }
      return {
        success: true,
        meta: {
          changes,
          last_row_id,
          duration: Date.now() - start
        }
      };
    } catch (err: any) {
      console.error(`[D1 Error] run() failed for query: ${this.query}`, err);
      throw err;
    }
  }

  async all<T = any>(): Promise<D1AllResult<T>> {
    const start = Date.now();
    try {
      const stmt = this.db.prepare(this.query);
      if (this.params.length > 0) {
        stmt.bind(this.params);
      }
      const results: T[] = [];
      while (stmt.step()) {
        results.push(stmt.getAsObject() as T);
      }
      stmt.free();
      return {
        results,
        success: true,
        meta: {
          duration: Date.now() - start
        }
      };
    } catch (err: any) {
      console.error(`[D1 Error] all() failed for query: ${this.query}`, err);
      throw err;
    }
  }

  async first<T = any>(colName?: string): Promise<T | null> {
    const res = await this.all<T>();
    if (!res.results || res.results.length === 0) {
      return null;
    }
    const row = res.results[0] as any;
    if (colName) {
      return row[colName] !== undefined ? row[colName] : null;
    }
    return row;
  }

  getSQL(): string {
    return this.query;
  }

  getParams(): any[] {
    return this.params;
  }
}

export class D1Database {
  private db!: SqlJsDatabase;
  private savePending: boolean = false;
  private isInitialized: boolean = false;

  async init(): Promise<void> {
    if (this.isInitialized) return;
    const SQL = await initSqlJs();

    if (fs.existsSync(DB_FILE)) {
      try {
        const fileBuffer = fs.readFileSync(DB_FILE);
        this.db = new SQL.Database(fileBuffer);
        console.log(`[D1 Database] Loaded existing D1 SQLite database from ${DB_FILE}`);
      } catch (err) {
        console.warn(`[D1 Database] Could not read ${DB_FILE}, creating new:`, err);
        this.db = new SQL.Database();
      }
    } else {
      this.db = new SQL.Database();
      console.log(`[D1 Database] Created brand-new D1 SQLite database.`);
    }

    this.db.run("PRAGMA foreign_keys = ON;");
    await this.ensureSchema();
    await this.migrateSeedData();
    this.saveImmediate();
    this.isInitialized = true;
  }

  prepare(query: string): D1PreparedStatement {
    return new D1PreparedStatement(query, this.db, () => this.scheduleSave());
  }

  async batch(statements: D1PreparedStatement[]): Promise<any[]> {
    const results: any[] = [];
    try {
      this.db.run("BEGIN TRANSACTION;");
      for (const stmt of statements) {
        const res = await stmt.run();
        results.push(res);
      }
      this.db.run("COMMIT;");
      this.scheduleSave();
      return results;
    } catch (err) {
      try { this.db.run("ROLLBACK;"); } catch {}
      console.error("[D1 Database] Batch failed, transaction rolled back:", err);
      throw err;
    }
  }

  async exec(sql: string): Promise<void> {
    this.db.run(sql);
    this.scheduleSave();
  }

  private scheduleSave() {
    if (this.savePending) return;
    this.savePending = true;
    setImmediate(() => {
      this.savePending = false;
      this.saveImmediate();
    });
  }

  saveImmediate() {
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      const tmpFile = `${DB_FILE}.tmp.${Date.now()}`;
      fs.writeFileSync(tmpFile, buffer);
      fs.renameSync(tmpFile, DB_FILE);
    } catch (err) {
      console.error("[D1 Database] Error saving database file:", err);
    }
  }

  private async ensureSchema(): Promise<void> {
    const schemaSql = `
      CREATE TABLE IF NOT EXISTS admins_moderators (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'moderator',
        status TEXT NOT NULL DEFAULT 'pending',
        phone TEXT DEFAULT '',
        avatar_url TEXT DEFAULT NULL,
        approved_at TEXT DEFAULT NULL,
        approved_by TEXT DEFAULT NULL,
        last_login TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_admins_moderators_email ON admins_moderators(email);
      CREATE INDEX IF NOT EXISTS idx_admins_moderators_status ON admins_moderators(status);
      DROP VIEW IF EXISTS users;

      -- 2. categories
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug);

      -- 3. tags
      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        slug TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tags_slug ON tags(slug);

      -- 4. locations
      CREATE TABLE IF NOT EXISTS locations (
        id TEXT PRIMARY KEY,
        division TEXT DEFAULT '',
        district TEXT DEFAULT '',
        upazila TEXT DEFAULT '',
        detail TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      -- 5. posts_news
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
      );
      CREATE INDEX IF NOT EXISTS idx_posts_news_slug ON posts_news(slug);
      CREATE INDEX IF NOT EXISTS idx_posts_news_status ON posts_news(status);
      CREATE INDEX IF NOT EXISTS idx_posts_news_created_at ON posts_news(created_at DESC);

      -- 6. posts_news_tags
      CREATE TABLE IF NOT EXISTS posts_news_tags (
        post_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (post_id, tag_id),
        FOREIGN KEY (post_id) REFERENCES posts_news(id) ON DELETE CASCADE,
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
      );

      -- 7. posts_news_locations
      CREATE TABLE IF NOT EXISTS posts_news_locations (
        post_id TEXT NOT NULL,
        location_id TEXT NOT NULL,
        PRIMARY KEY (post_id, location_id),
        FOREIGN KEY (post_id) REFERENCES posts_news(id) ON DELETE CASCADE,
        FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
      );

      -- 8. polls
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
      );

      -- 9. poll_options
      CREATE TABLE IF NOT EXISTS poll_options (
        id TEXT PRIMARY KEY,
        poll_id TEXT NOT NULL,
        option_text TEXT NOT NULL,
        votes INTEGER DEFAULT 0,
        FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_poll_options_poll_id ON poll_options(poll_id);

      -- 10. poll_votes
      CREATE TABLE IF NOT EXISTS poll_votes (
        id TEXT PRIMARY KEY,
        poll_id TEXT NOT NULL,
        option_id TEXT NOT NULL,
        voter_identifier TEXT NOT NULL,
        voted_at TEXT NOT NULL,
        UNIQUE(poll_id, voter_identifier),
        FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
        FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_voter ON poll_votes(poll_id, voter_identifier);

      -- 11. advertisement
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
      );
      CREATE INDEX IF NOT EXISTS idx_advertisement_status ON advertisement(status);

      -- 12. site_settings
      CREATE TABLE IF NOT EXISTS site_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      -- 13. live_updates (Live updates with optional YouTube video embed)
      CREATE TABLE IF NOT EXISTS live_updates (
        id TEXT PRIMARY KEY,
        title TEXT DEFAULT '',
        content TEXT NOT NULL,
        youtube_url TEXT DEFAULT '',
        youtube_id TEXT DEFAULT '',
        author_id TEXT,
        author_name TEXT NOT NULL,
        author_avatar TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        pinned INTEGER DEFAULT 0,
        views INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_live_updates_created_at ON live_updates(created_at DESC);

      -- sessions
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      -- media_files (Cloudflare D1 & R2 media storage tracking)
      CREATE TABLE IF NOT EXISTS media_files (
        name TEXT PRIMARY KEY,
        mime TEXT,
        data TEXT,
        size INTEGER,
        created_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_media_files_created_at ON media_files(created_at DESC);
    `;

    this.db.run(schemaSql);
    try { this.db.run("ALTER TABLE posts_news ADD COLUMN numeric_id TEXT;"); } catch {}
    try { this.db.run("ALTER TABLE posts_news ADD COLUMN legacy_id TEXT;"); } catch {}
    try { this.db.run("ALTER TABLE posts_news ADD COLUMN canonical_url TEXT;"); } catch {}
    try { this.db.run("CREATE INDEX IF NOT EXISTS idx_posts_news_numeric_id ON posts_news(numeric_id);"); } catch {}
    try { this.db.run("CREATE INDEX IF NOT EXISTS idx_posts_news_legacy_id ON posts_news(legacy_id);"); } catch {}
    try { this.db.run("CREATE INDEX IF NOT EXISTS idx_posts_news_canonical_url ON posts_news(canonical_url);"); } catch {}
  }

  /**
   * Replaces the category list with the Prottoy Studio set (ordered) and
   * remaps existing posts from legacy category names so no post is orphaned.
   */
  private async applyProttoyCategorySet(): Promise<void> {
    const now = new Date().toISOString();
    const rows = (await this.prepare("SELECT DISTINCT category FROM posts_news").all<{ category: string | null }>()).results || [];
    for (const r of rows) {
      const old = r.category == null ? '' : String(r.category).trim();
      if (old && PROTTOY_CATEGORIES.includes(old)) continue;
      const target = LEGACY_CATEGORY_MAP[old] || LEGACY_CATEGORY_MAP[old.toLowerCase()] || 'সর্বশেষ';
      if (old) {
        await this.prepare("UPDATE posts_news SET category = ? WHERE category = ?").bind(target, r.category).run();
      } else {
        await this.prepare("UPDATE posts_news SET category = ? WHERE category IS NULL OR trim(category) = ''").bind(target).run();
      }
    }
    await this.prepare("DELETE FROM categories").run();
    for (const name of PROTTOY_CATEGORIES) {
      const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
      await this.prepare("INSERT OR IGNORE INTO categories (id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(id, name, slugify(name), '', now).run();
    }
    await this.prepare("UPDATE posts_news SET category_id = (SELECT id FROM categories WHERE categories.name = posts_news.category)").run();
  }

  /** Renames legacy app names stored in existing data to "Prottoy Studio". */
  private async applyProttoyBrandRename(): Promise<void> {
    for (const [table, col] of BRAND_NAME_COLUMNS) {
      for (const legacy of LEGACY_BRAND_NAMES) {
        try {
          await this.prepare(`UPDATE ${table} SET ${col} = replace(${col}, ?, 'Prottoy Studio') WHERE ${col} LIKE ?`)
            .bind(legacy, `%${legacy}%`).run();
        } catch {}
      }
    }
    for (const legacy of LEGACY_BRAND_NAMES) {
      try {
        await this.prepare("UPDATE site_settings SET setting_value = replace(setting_value, ?, 'Prottoy Studio') WHERE setting_key IN ('site_name', 'channel_name') AND setting_value LIKE ?")
          .bind(legacy, `%${legacy}%`).run();
      } catch {}
    }
  }

  private async migrateSeedData(): Promise<void> {
    const rootDir = path.resolve(__dirname, '..');

    // 1. Migrate Users to admins_moderators
    const userCount = (await this.prepare("SELECT count(*) AS c FROM admins_moderators").first<{ c: number }>())?.c || 0;
    if (userCount === 0) {
      const usersFile = path.join(rootDir, 'users-database.json');
      if (fs.existsSync(usersFile)) {
        try {
          const users = JSON.parse(fs.readFileSync(usersFile, 'utf-8'));
          if (Array.isArray(users)) {
            for (const u of users) {
              const id = u.id || `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
              const email = (u.email || '').trim().toLowerCase();
              if (!email) continue;
              const password = u.passwordHash || u.password || 'password_hash';
              const salt = u.salt || crypto.randomBytes(16).toString('hex');
              const role = u.role || 'moderator';
              const status = u.status || 'approved';
              const name = u.name || 'User';
              const phone = u.phone || '';
              const avatar = u.avatarUrl || null;
              const createdAt = u.createdAt || new Date().toISOString();
              const approvedAt = u.approvedAt || (status === 'approved' ? createdAt : null);
              const approvedBy = u.approvedBy || (status === 'approved' ? 'system' : null);
              const lastLogin = u.lastLogin || null;

              await this.prepare(`
                INSERT OR IGNORE INTO admins_moderators 
                (name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `).bind(name, email, password, salt, role, status, phone, avatar, approvedAt, approvedBy, lastLogin, createdAt).run();
            }
            console.log(`[D1 Database] Seeded ${users.length} users into admins_moderators.`);
          }
        } catch (e) {
          console.warn("[D1 Database] Error seeding users:", e);
        }
      }
    }

    // Ensure system owner user techlimited.org@gmail.com is present & approved
    const techLimitedUser = await this.prepare("SELECT * FROM admins_moderators WHERE email = ?").bind("techlimited.org@gmail.com").first();
    if (!techLimitedUser) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = crypto.pbkdf2Sync("Admin123456!", salt, 100000, 64, 'sha512').toString('hex');
      await this.prepare(`
        INSERT OR IGNORE INTO admins_moderators
        (id, name, email, password, salt, role, status, phone, avatar_url, approved_at, approved_by, last_login, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        '1000000001',
        'Tech Limited Admin',
        'techlimited.org@gmail.com',
        hash,
        salt,
        'super_admin',
        'approved',
        '+880 1700-000000',
        null,
        new Date().toISOString(),
        'system_init',
        null,
        new Date().toISOString()
      ).run();
    }

    // 2. Migrate Categories
    const catCount = (await this.prepare("SELECT count(*) AS c FROM categories").first<{ c: number }>())?.c || 0;
    if (catCount === 0) {
      const catFile = path.join(rootDir, 'categories-database.json');
      let catList: string[] = [...PROTTOY_CATEGORIES];
      if (fs.existsSync(catFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(catFile, 'utf-8'));
          if (Array.isArray(parsed) && parsed.length > 0) catList = parsed;
        } catch {}
      }
      for (const name of catList) {
        if (!name || typeof name !== 'string') continue;
        const slug = slugify(name);
        const id = `cat_${Math.random().toString(36).substring(2, 9)}`;
        await this.prepare(`
          INSERT OR IGNORE INTO categories (id, name, slug, description, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).bind(id, name.trim(), slug, '', new Date().toISOString()).run();
      }
      console.log(`[D1 Database] Seeded ${catList.length} categories.`);
    }

    // 3. Migrate Tags
    const tagCount = (await this.prepare("SELECT count(*) AS c FROM tags").first<{ c: number }>())?.c || 0;
    if (tagCount === 0) {
      const tagFile = path.join(rootDir, 'tags-database.json');
      let tagList: string[] = [
        "ব্রেকিং", "রাজনীতি", "বাংলাদেশ", "জাতীয়", "আন্তর্জাতিক", 
        "খেলাধুলা", "বাণিজ্য", "প্রযুক্তি", "শিক্ষা", "বিনোদন", 
        "স্বাস্থ্য", "মতামত", "ঢাকা", "চট্টগ্রাম", "সিলেট", "অর্থনীতি", "আবহাওয়া"
      ];
      if (fs.existsSync(tagFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(tagFile, 'utf-8'));
          if (Array.isArray(parsed) && parsed.length > 0) tagList = parsed;
        } catch {}
      }
      for (const name of tagList) {
        if (!name || typeof name !== 'string') continue;
        const cleanName = name.replace(/^#+/, '').trim();
        const slug = slugify(cleanName);
        const id = `tag_${Math.random().toString(36).substring(2, 9)}`;
        await this.prepare(`
          INSERT OR IGNORE INTO tags (id, name, slug, created_at)
          VALUES (?, ?, ?, ?)
        `).bind(id, cleanName, slug, new Date().toISOString()).run();
      }
      console.log(`[D1 Database] Seeded ${tagList.length} tags.`);
    }

    // 4. Migrate Posts into posts_news, posts_news_tags, posts_news_locations
    const postCount = (await this.prepare("SELECT count(*) AS c FROM posts_news").first<{ c: number }>())?.c || 0;
    if (postCount === 0) {
      const postsFile = path.join(rootDir, 'posts-database.json');
      if (fs.existsSync(postsFile)) {
        try {
          const posts = JSON.parse(fs.readFileSync(postsFile, 'utf-8'));
          if (Array.isArray(posts)) {
            for (const p of posts) {
              const id = p.id || `post_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
              const title = p.title || 'শিরোনামহীন নিউজ';
              let slug = slugify(title);
              // Ensure unique slug
              const existingSlug = await this.prepare("SELECT id FROM posts_news WHERE slug = ?").bind(slug).first();
              if (existingSlug) {
                slug = `${slug}-${id.substring(0, 6)}`;
              }

              const categoryName = p.category || 'সর্বশেষ';
              let catRow = await this.prepare("SELECT id FROM categories WHERE name = ?").bind(categoryName).first<{ id: string }>();
              if (!catRow) {
                const newCatId = `cat_${Math.random().toString(36).substring(2, 9)}`;
                await this.prepare("INSERT OR IGNORE INTO categories (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
                  .bind(newCatId, categoryName, slugify(categoryName), new Date().toISOString()).run();
                catRow = { id: newCatId };
              }

              const authorEmail = (p.author || '').trim().toLowerCase();
              const authorRow = authorEmail ? await this.prepare("SELECT id FROM admins_moderators WHERE email = ?").bind(authorEmail).first<{ id: string }>() : null;
              const authorId = authorRow ? authorRow.id : null;

              const imageUrl = p.imageUrl || extractFirstImageUrl(p.content) || '';
              const status = p.status || (p.privacy === 'draft' ? 'draft' : 'published');
              const privacy = p.privacy || (p.published ? 'public' : 'draft');
              const published = privacy === 'public' ? 1 : 0;
              const createdAt = p.createdAt || new Date().toISOString();
              const updatedAt = p.updatedAt || createdAt;

              await this.prepare(`
                INSERT OR IGNORE INTO posts_news 
                (id, slug, title, content, category_id, category, author_id, author, author_name, author_avatar, author_role, image_url, status, privacy, published_as, published, views, shares, channel, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `).bind(
                id,
                slug,
                title,
                p.content || '',
                catRow.id,
                categoryName,
                authorId,
                authorEmail,
                p.authorName || '',
                p.authorAvatar || null,
                p.authorRole || 'moderator',
                imageUrl,
                status,
                privacy,
                p.publishedAs || 'website',
                published,
                Number(p.views) || 0,
                Number(p.shares) || 0,
                p.channel || 'Prottoy Studio',
                createdAt,
                updatedAt
              ).run();

              // Migrate Tags
              if (Array.isArray(p.tags)) {
                for (const t of p.tags) {
                  const cleanT = String(t).replace(/^#+/, '').trim();
                  if (!cleanT) continue;
                  let tagRow = await this.prepare("SELECT id FROM tags WHERE name = ?").bind(cleanT).first<{ id: string }>();
                  if (!tagRow) {
                    const newTagId = `tag_${Math.random().toString(36).substring(2, 9)}`;
                    await this.prepare("INSERT OR IGNORE INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
                      .bind(newTagId, cleanT, slugify(cleanT), new Date().toISOString()).run();
                    tagRow = { id: newTagId };
                  }
                  await this.prepare("INSERT OR IGNORE INTO posts_news_tags (post_id, tag_id) VALUES (?, ?)")
                    .bind(id, tagRow.id).run();
                }
              }

              // Migrate Location
              if (p.location && (p.location.division || p.location.detail)) {
                const locId = `loc_${Math.random().toString(36).substring(2, 9)}`;
                await this.prepare(`
                  INSERT INTO locations (id, division, district, upazila, detail, created_at)
                  VALUES (?, ?, ?, ?, ?, ?)
                `).bind(
                  locId,
                  p.location.division || '',
                  p.location.district || '',
                  p.location.upazila || '',
                  p.location.detail || '',
                  new Date().toISOString()
                ).run();
                await this.prepare("INSERT OR IGNORE INTO posts_news_locations (post_id, location_id) VALUES (?, ?)")
                  .bind(id, locId).run();
              }
            }
            console.log(`[D1 Database] Seeded ${posts.length} posts into posts_news.`);
          }
        } catch (e) {
          console.warn("[D1 Database] Error seeding posts:", e);
        }
      }
    }

    // One-time update: only the Prottoy Studio category set (remaps existing posts)
    try {
      const catFlag = await this.prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?")
        .bind('_migration_categories_v2').first();
      if (!catFlag) {
        await this.applyProttoyCategorySet();
        await this.prepare("INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)")
          .bind('_migration_categories_v2', '1', new Date().toISOString()).run();
      }
    } catch (e) {
      console.warn('[D1 Database] Category migration notice:', e);
    }

    // One-time update: legacy app names in stored data -> Prottoy Studio
    try {
      const brandFlag = await this.prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?")
        .bind('_migration_brand_v1').first();
      if (!brandFlag) {
        await this.applyProttoyBrandRename();
        await this.prepare("INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)")
          .bind('_migration_brand_v1', '1', new Date().toISOString()).run();
      }
    } catch (e) {
      console.warn('[D1 Database] Brand migration notice:', e);
    }

    // Backfill numeric_id, legacy_id & canonical_url for all posts to https://www.theprottoy.com
    try {
      const postsNeedBackfill = await this.prepare(`
        SELECT id, category, canonical_url, numeric_id, legacy_id FROM posts_news
      `).all<{ id: string; category: string; canonical_url: string; numeric_id: string; legacy_id: string }>();
      if (postsNeedBackfill.results && postsNeedBackfill.results.length > 0) {
        let baseNum = 7531230;
        for (let i = 0; i < postsNeedBackfill.results.length; i++) {
          const p = postsNeedBackfill.results[i];
          const numId = p.numeric_id || (p.id.startsWith('post_') ? String(baseNum + i) : p.id);
          const legacyId = p.legacy_id || p.id;
          const canonical = generateCanonicalUrl(p.category, numId);
          await this.prepare(`
            UPDATE posts_news 
            SET numeric_id = ?, legacy_id = ?, canonical_url = ? 
            WHERE id = ?
          `).bind(numId, legacyId, canonical, p.id).run();
        }
        console.log(`[D1 Database] Synchronized 7-digit numeric IDs and permanent canonical URLs for ${postsNeedBackfill.results.length} posts to theprottoy.com.`);
      }
    } catch (e) {
      console.warn("[D1 Database] Notice backfilling canonical URLs and numeric IDs:", e);
    }

    // 5. Migrate Polls into polls, poll_options, poll_votes
    const pollCount = (await this.prepare("SELECT count(*) AS c FROM polls").first<{ c: number }>())?.c || 0;
    if (pollCount === 0) {
      const pollsFile = path.join(rootDir, 'polls-database.json');
      if (fs.existsSync(pollsFile)) {
        try {
          const polls = JSON.parse(fs.readFileSync(pollsFile, 'utf-8'));
          if (Array.isArray(polls)) {
            for (const pl of polls) {
              const id = pl.id || `poll_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
              const question = pl.question || 'পোল প্রশ্ন';
              const status = pl.status || 'active';
              const totalVotes = Number(pl.totalVotes) || 0;
              const creatorName = pl.creatorName || '';
              const creatorEmail = (pl.creatorEmail || '').trim().toLowerCase();
              const creatorRow = creatorEmail ? await this.prepare("SELECT id FROM admins_moderators WHERE email = ?").bind(creatorEmail).first<{ id: string }>() : null;
              const createdAt = pl.createdAt || new Date().toISOString();
              const updatedAt = pl.updatedAt || createdAt;

              await this.prepare(`
                INSERT OR IGNORE INTO polls 
                (id, question, status, total_votes, creator_id, creator_name, creator_email, privacy, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `).bind(
                id,
                question,
                status,
                totalVotes,
                creatorRow ? creatorRow.id : null,
                creatorName,
                creatorEmail,
                pl.privacy || 'public',
                createdAt,
                updatedAt
              ).run();

              if (Array.isArray(pl.options)) {
                for (const opt of pl.options) {
                  const optId = opt.id || `opt_${Math.random().toString(36).substring(2, 8)}`;
                  const optText = opt.text || '';
                  const votes = Number(opt.votes) || 0;
                  await this.prepare(`
                    INSERT OR IGNORE INTO poll_options (id, poll_id, option_text, votes)
                    VALUES (?, ?, ?, ?)
                  `).bind(optId, id, optText, votes).run();
                }
              }

              if (Array.isArray(pl.voters)) {
                for (const voter of pl.voters) {
                  const voteId = `vote_${Math.random().toString(36).substring(2, 8)}`;
                  // Assign to first option if unknown
                  const firstOpt = await this.prepare("SELECT id FROM poll_options WHERE poll_id = ? LIMIT 1").bind(id).first<{ id: string }>();
                  if (firstOpt) {
                    await this.prepare(`
                      INSERT OR IGNORE INTO poll_votes (id, poll_id, option_id, voter_identifier, voted_at)
                      VALUES (?, ?, ?, ?, ?)
                    `).bind(voteId, id, firstOpt.id, voter, createdAt).run();
                  }
                }
              }
            }
            console.log(`[D1 Database] Seeded ${polls.length} polls into polls.`);
          }
        } catch (e) {
          console.warn("[D1 Database] Error seeding polls:", e);
        }
      }
    }

    // 6. Migrate Advertisements (Default starter advertisement if none exist)
    const adCount = (await this.prepare("SELECT count(*) AS c FROM advertisement").first<{ c: number }>())?.c || 0;
    if (adCount === 0) {
      await this.prepare(`
        INSERT OR IGNORE INTO advertisement 
        (id, title, image_url, target_url, position, status, views, clicks, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        'ad_bongoeye_banner',
        'Prottoy Studio Official Telegram Channel',
        'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=1200&auto=format&fit=crop&q=80',
        'https://t.me/BongoEye',
        'header',
        'active',
        1250,
        84,
        new Date().toISOString(),
        new Date().toISOString()
      ).run();
      console.log(`[D1 Database] Seeded initial advertisement.`);
    }

    // 7. Migrate Site Settings
    const settingCount = (await this.prepare("SELECT count(*) AS c FROM site_settings").first<{ c: number }>())?.c || 0;
    if (settingCount === 0) {
      const settingsFile = path.join(rootDir, 'settings-database.json');
      const initialSettings: Record<string, any> = {
        site_name: "Prottoy Studio",
        channel_name: "Prottoy Studio",
        privacy: "public",
        publishedAs: "website",
        draftsModeActive: "false",
        telegram_channel: "@BongoEye",
        auto_sync: "true",
        worker_url: "https://news724media-theprottoy-world-999.techlimited-org.workers.dev"
      };

      if (fs.existsSync(settingsFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'));
          if (typeof parsed === 'object') {
            Object.assign(initialSettings, parsed);
          }
        } catch {}
      }

      for (const [key, value] of Object.entries(initialSettings)) {
        const valStr = typeof value === 'object' ? JSON.stringify(value) : String(value);
        await this.prepare(`
          INSERT OR REPLACE INTO site_settings (setting_key, setting_value, updated_at)
          VALUES (?, ?, ?)
        `).bind(key, valStr, new Date().toISOString()).run();
      }
      console.log(`[D1 Database] Seeded site settings.`);
    }
  }

  async getNextNewsId(): Promise<string> {
    try {
      const row = await this.prepare(`
        SELECT numeric_id FROM posts_news 
        WHERE numeric_id GLOB '[0-9]*' AND length(numeric_id) >= 7
        ORDER BY CAST(numeric_id AS INTEGER) DESC LIMIT 1
      `).first<{ numeric_id: string }>();
      const currentMax = row?.numeric_id ? Number(row.numeric_id) : 7531245;
      return String(Math.max(7531246, currentMax + 1));
    } catch {
      return '7531246';
    }
  }
}

// Helper: Slug generator
export function slugify(text: string): string {
  if (!text) return `slug-${Date.now()}`;
  let clean = text
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\s\-_]+/g, '-')
    .replace(/[^\u0980-\u09FFa-z0-9\-]/g, '') // Keep Bengali and alphanumeric
    .replace(/\-+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!clean) {
    clean = `article-${Date.now()}`;
  }
  return clean;
}

// Helper: Extract first image from HTML content
export function extractFirstImageUrl(html: string): string | null {
  if (!html) return null;
  const match = html.match(/<img[^>]+src=["']([^"'>]+)["']/i);
  return match ? match[1] : null;
}

// Category to URL slug mapping for clean permanent URLs
export const CATEGORY_SLUG_MAP: Record<string, string> = {
  'সর্বশেষ': 'latest',
  'latest': 'latest',
  'ব্রেকিং নিউজ': 'breaking',
  'ব্রেকিং': 'breaking',
  'breaking': 'breaking',
  'জাতীয়': 'national',
  'জাতীয়': 'national',
  'national': 'national',
  'বাংলাদেশ': 'bangladesh',
  'bangladesh': 'bangladesh',
  'রাজনীতি': 'politics',
  'politics': 'politics',
  'আন্তর্জাতিক': 'international',
  'international': 'international',
  'বিশ্ব': 'international',
  'world': 'international',
  'খেলাধুলা': 'sports',
  'sports': 'sports',
  'বাণিজ্য': 'business',
  'অর্থনীতি': 'economy',
  'business': 'business',
  'economy': 'economy',
  'সারাদেশ': 'all-bangladesh',
  'all-bangladesh': 'all-bangladesh',
  'এলাকার খবর': 'regional',
  'regional': 'regional',
  'তথ্যপ্রযুক্তি': 'tech',
  'প্রযুক্তি': 'tech',
  'technology': 'tech',
  'tech': 'tech',
  'বিজ্ঞান ও তথ্যপ্রযুক্তি': 'scitech',
  'বিজ্ঞান ও প্রযুক্তি': 'science',
  'বিজ্ঞান': 'science',
  'science': 'science',
  'শিক্ষা': 'education',
  'education': 'education',
  'বিনোদন': 'entertainment',
  'entertainment': 'entertainment',
  'জীবনযাপন': 'lifestyle',
  'lifestyle': 'lifestyle',
  'স্বাস্থ্য': 'health',
  'health': 'health',
  'মতামত': 'opinion',
  'opinion': 'opinion',
  'সম্পাদকীয়': 'editorial',
  'editorial': 'editorial',
  'ইসলাম ও জীবন': 'religion',
  'ধর্ম': 'religion',
  'religion': 'religion',
  'শিক্ষাঙ্গন': 'campus',
  'campus': 'campus',
  'চাকরি': 'jobs',
  'jobs': 'jobs',
  'প্রবাস': 'probash',
  'probash': 'probash',
  'বিশেষ প্রতিবেদন': 'special',
  'special': 'special',
  'জনপ্রিয় সংবাদ': 'popular',
  'popular': 'popular',
  'সংবাদ': 'news',
  'news': 'news',
  'সাধারণ': 'general',
  'general': 'general'
};

export function getCategorySlug(category?: string): string {
  if (!category) return 'latest';
  const clean = String(category).trim();
  const lower = clean.toLowerCase();
  if (CATEGORY_SLUG_MAP[clean]) return CATEGORY_SLUG_MAP[clean];
  if (CATEGORY_SLUG_MAP[lower]) return CATEGORY_SLUG_MAP[lower];
  const slug = slugify(clean);
  return slug || 'latest';
}

/**
 * Generates the permanent, immutable canonical URL for an article
 * Format: https://www.theprottoy.com/{category_slug}/{post_id}
 */
export function generateCanonicalUrl(category: string, idOrNumericId: string): string {
  const catSlug = getCategorySlug(category);
  const cleanId = String(idOrNumericId || '7531246').trim();
  return `https://www.theprottoy.com/${catSlug}/${cleanId}`;
}

// Singleton database instance
export const d1 = new D1Database();


