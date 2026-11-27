export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: 'super_admin' | 'admin' | 'moderator';
  status: 'approved' | 'pending' | 'rejected' | 'suspended';
  createdAt?: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
  lastLogin?: string | null;
  avatarUrl?: string | null;
}

export interface PostLocation {
  division: string;
  district?: string;
  upazila?: string;
  detail?: string;
}

export interface Post {
  id: string;
  slug?: string;
  title: string;
  content?: string;
  category: string;
  categoryId?: string | null;
  channel?: string;
  imageUrl?: string;
  views: number;
  shares: number;
  author?: string;
  authorId?: string | null;
  authorName?: string;
  authorAvatar?: string | null;
  authorRole?: string;
  publishedAs?: 'profile' | 'website';
  privacy: 'public' | 'private' | 'draft';
  status?: string;
  published?: boolean;
  canonicalUrl?: string;
  canonical_url?: string;
  numericId?: string;
  numeric_id?: string;
  legacyId?: string;
  legacy_id?: string;
  tags?: string[];
  location?: PostLocation | null;
  createdAt: string;
  updatedAt?: string;
}

export interface PollOption {
  id: string;
  text: string;
  votes: number;
}

export interface Poll {
  id: string;
  question: string;
  status: 'active' | 'closed';
  totalVotes: number;
  creatorName?: string;
  creatorEmail?: string;
  creatorRole?: string;
  privacy?: string;
  options: PollOption[];
  voters?: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface Advertisement {
  id: string;
  title: string;
  imageUrl: string;
  targetUrl: string;
  position: 'header' | 'sidebar' | 'in-article' | 'footer' | 'popup';
  status: 'active' | 'inactive';
  views?: number;
  clicks?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Metrics {
  totalNews: number;
  totalViews: number;
  totalShares: number;
  activeAdmins: number;
  activePolls?: number;
}

export interface LiveUpdate {
  id: string;
  title?: string;
  content: string;
  youtubeUrl?: string;
  youtubeId?: string;
  authorId?: string | null;
  authorName: string;
  authorAvatar?: string | null;
  status: 'active' | 'closed';
  pinned?: boolean;
  views?: number;
  createdAt: string;
  updatedAt?: string;
}

export type ViewMode = 'feed' | 'editor' | 'login';
