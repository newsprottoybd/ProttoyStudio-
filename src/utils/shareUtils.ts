/**
 * Shared helpers for news permalinks, permanent IDs & share previews.
 * Canonical Domain: https://www.theprottoy.com
 * Permalink Structure: https://www.theprottoy.com/{category}/{id}
 * Example: https://www.theprottoy.com/latest/7531246
 */
export const SITE_URL = 'https://www.theprottoy.com';
export const DEFAULT_OG_IMAGE = 'https://www.theprottoy.com/og-default.jpg';

export const CATEGORY_SLUG_MAP: Record<string, string> = {
  'সর্বশেষ': 'latest', latest: 'latest',
  'ব্রেকিং নিউজ': 'breaking', 'ব্রেকিং': 'breaking', breaking: 'breaking',
  'জাতীয়': 'national', 'জাতীয়': 'national', national: 'national',
  'বাংলাদেশ': 'bangladesh', bangladesh: 'bangladesh',
  'রাজনীতি': 'politics', politics: 'politics',
  'আন্তর্জাতিক': 'international', 'বিশ্ব': 'international', international: 'international', world: 'international',
  'অর্থনীতি': 'economy', economy: 'economy',
  'বাণিজ্য': 'business', business: 'business',
  'খেলাধুলা': 'sports', 'খেলা': 'sports', sports: 'sports',
  'সারাদেশ': 'all-bangladesh', 'all-bangladesh': 'all-bangladesh',
  'এলাকার খবর': 'regional', regional: 'regional',
  'বিনোদন': 'entertainment', entertainment: 'entertainment',
  'তথ্যপ্রযুক্তি': 'tech', 'প্রযুক্তি': 'tech', technology: 'tech', tech: 'tech',
  'বিজ্ঞান ও তথ্যপ্রযুক্তি': 'scitech',
  'বিজ্ঞান ও প্রযুক্তি': 'science', 'বিজ্ঞান': 'science', science: 'science',
  'জীবনযাপন': 'lifestyle', 'লাইফস্টাইল': 'lifestyle', lifestyle: 'lifestyle',
  'মতামত': 'opinion', opinion: 'opinion',
  'সম্পাদকীয়': 'editorial', editorial: 'editorial',
  'ইসলাম ও জীবন': 'religion', 'ধর্ম': 'religion', religion: 'religion',
  'শিক্ষাঙ্গন': 'campus', campus: 'campus',
  'শিক্ষা': 'education', education: 'education',
  'স্বাস্থ্য': 'health', health: 'health',
  'চাকরি': 'jobs', jobs: 'jobs',
  'প্রবাস': 'probash', probash: 'probash',
  'বিশেষ প্রতিবেদন': 'special', special: 'special',
  'জনপ্রিয় সংবাদ': 'popular', popular: 'popular',
  'সংবাদ': 'news', news: 'news',
  'সাধারণ': 'general', general: 'general'
};

export function getCategorySlug(category?: string | null): string {
  if (!category) return 'latest';
  const clean = String(category).trim();
  const lower = clean.toLowerCase();
  if (CATEGORY_SLUG_MAP[clean]) return CATEGORY_SLUG_MAP[clean];
  if (CATEGORY_SLUG_MAP[lower]) return CATEGORY_SLUG_MAP[lower];
  // Transliterate or slugify clean
  return clean.replace(/[\s\-_]+/g, '-').toLowerCase() || 'latest';
}

/**
 * Generates a clean, professional, permanent 7-digit News ID (e.g. 7531246)
 * Follows international news architecture (replaces random strings like post_1793...)
 */
export function generateNewsId(): string {
  // Generates 7-digit numbers in the range 7531000 - 7999999
  try {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const offset = arr[0] % 400000;
    return String(7531000 + offset);
  } catch {
    const offset = Math.floor(Math.random() * 400000);
    return String(7531000 + offset);
  }
}

// Backwards compatibility alias
export const generatePostId = generateNewsId;

/**
 * Builds the canonical permanent news URL:
 * https://www.theprottoy.com/{category}/{id}
 */
export function buildPermalink(category: string | undefined | null, idOrPost: string | { id?: string; numericId?: string; numeric_id?: string; category?: string }): string {
  let cat = category;
  let id = '';
  if (typeof idOrPost === 'object' && idOrPost !== null) {
    cat = cat || idOrPost.category;
    id = idOrPost.numericId || idOrPost.numeric_id || idOrPost.id || '';
  } else {
    id = String(idOrPost || '').trim();
  }
  const catSlug = getCategorySlug(cat);
  const cleanId = id || '7531246';
  return `${SITE_URL}/${catSlug}/${cleanId}`;
}

/** First real (non-base64) image inside the article HTML – used as the share-card thumbnail */
export function extractFirstContentImage(html: string | undefined | null): string {
  if (!html) return '';
  const re = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const src = (m[1] ?? m[2] ?? '').trim();
    if (src && !/^(data|blob|javascript):/i.test(src)) return src;
  }
  return '';
}

/**
 * Shrinks a picked image in the browser so it always fits the server's upload limit
 * (and loads fast on mobile). Animated GIFs and already-small PNG/WebP files are kept as they are.
 */
export async function compressImageFile(file: File, maxDim = 1600, maxBytes = 1_000_000): Promise<string> {
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error || new Error('read failed'));
      r.readAsDataURL(blob);
    });

  if (file.type === 'image/gif' && file.size <= maxBytes) return readAsDataUrl(file);
  if ((file.type === 'image/png' || file.type === 'image/webp') && file.size <= maxBytes * 0.8) {
    return readAsDataUrl(file);
  }

  const original = await readAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('decode failed'));
    el.src = original;
  });

  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return original;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let quality = 0.86;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length * 0.75 > maxBytes && quality > 0.4) {
    quality -= 0.1;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}
