// Cloudflare Worker and API configuration for Prottoy Studio News Platform
window.CLOUDFLARE_CONFIG = {
    CANONICAL_DOMAIN: "https://www.theprottoy.com",
    USER_PANEL_URL: "https://www.theprottoy.com",
    API_URL: "/api",
    PAGES_DOMAIN: "https://www.theprottoy.com",
    FALLBACK_LOCAL_API: "/api/posts",
    CHANNEL_DEFAULT: "Prottoy Studio",
    D1_BINDING: "MEDIA_STORAGE",
    D1_DATABASE_NAME: "theprottoy-news-media-storage-system",
    R2_BINDING: "MEDIA_BUCKET",
    R2_BUCKET_NAME: "theprottoy-news-media-storage-system"
};

