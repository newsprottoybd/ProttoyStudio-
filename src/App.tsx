import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Post, Poll, Metrics } from './types.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider, useToast } from './context/ToastContext.tsx';
import { apiRequest } from './services/api.ts';

// Components
import { Navbar } from './components/Navbar.tsx';
import { SearchPanel } from './components/SearchPanel.tsx';
import { DashboardModal } from './components/DashboardModal.tsx';
import { FilterToolbar } from './components/FilterToolbar.tsx';
import { NewsFeed } from './components/NewsFeed.tsx';
import { PollFeed } from './components/PollFeed.tsx';
import { MenuDrawer } from './components/MenuDrawer.tsx';
import { NewsDetailModal } from './components/NewsDetailModal.tsx';
import { ProfileEditModal } from './components/ProfileEditModal.tsx';
import { UserApprovalsModal } from './components/UserApprovalsModal.tsx';
import { AccountOverviewModal } from './components/AccountOverviewModal.tsx';
import { CategoriesTagsModal } from './components/CategoriesTagsModal.tsx';
import { AdvertisementModal } from './components/AdvertisementModal.tsx';
import { PollModal } from './components/PollModal.tsx';
import { ArticleEditor } from './components/editor/ArticleEditor.tsx';
import { PublishSettingsPage } from './components/editor/PublishSettingsPage.tsx';
import { AuthPage } from './components/auth/AuthPage.tsx';
import { LiveModal } from './components/LiveModal.tsx';
import { buildPermalink, getCategorySlug } from './utils/shareUtils.ts';

function MainApp() {
  const { user, loading: authLoading, logout } = useAuth();
  const { showToast } = useToast();

  // Navigation state - defaults to 'login' so that unauthenticated users immediately see AuthPage
  const [currentView, setCurrentView] = useState<'feed' | 'editor' | 'publish-settings' | 'login'>('login');
  const [editingPostId, setEditingPostId] = useState<string | null>(null);

  // Prepared news data for PublishSettingsPage
  const [stagedArticleData, setStagedArticleData] = useState<{
    title: string;
    content: string;
    category: string;
    channel: string;
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  }>({
    title: '',
    content: '',
    category: '',
    channel: 'Prottoy Studio'
  });

  // Filter & Search states
  const [currentPrivacy, setCurrentPrivacy] = useState<string>('all');
  const [currentCategory, setCurrentCategory] = useState<string>('all');
  const [currentSort, setCurrentSort] = useState<string>('newest');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);

  // Data states
  const [posts, setPosts] = useState<Post[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [metrics, setMetrics] = useState<Metrics>({
    totalNews: 0,
    totalViews: 0,
    totalShares: 0,
    activeAdmins: 1,
    activePolls: 0
  });

  // Pagination & Loading states
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loadingPosts, setLoadingPosts] = useState<boolean>(false);
  const [loadingPolls, setLoadingPolls] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [postsError, setPostsError] = useState<string | null>(null);

  // Counts for drawer
  const [pendingUsersCount, setPendingUsersCount] = useState<number>(0);
  const [adsCount, setAdsCount] = useState<number>(0);

  // Modals state
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(false);
  const [isProfileEditOpen, setIsProfileEditOpen] = useState(false);
  const [isUserApprovalsOpen, setIsUserApprovalsOpen] = useState(false);
  const [isAccountSecurityOpen, setIsAccountSecurityOpen] = useState(false);
  const [isDashboardOpen, setIsDashboardOpen] = useState(false);
  const [isCategoriesTagsOpen, setIsCategoriesTagsOpen] = useState(false);
  const [isAdvertisementsOpen, setIsAdvertisementsOpen] = useState(false);
  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [pollModalInitialTab, setPollModalInitialTab] = useState<'create' | 'list'>('create');
  const [isLiveModalOpen, setIsLiveModalOpen] = useState(false);
  const [selectedPostForDetail, setSelectedPostForDetail] = useState<Post | null>(null);

  const scrollSentinelRef = useRef<HTMLDivElement>(null);

  // 1. Initial Route Triaging & Strict Auth Synchronization
  useEffect(() => {
    if (authLoading) return;
    const path = window.location.pathname;

    // Single article permalink check: /:category/:id
    const parts = path.replace(/^\/+|\/+$/g, '').split('/');
    const reservedRoutes = ['home', 'login', 'admin', 'api', 'uploads', 'assets', 'src', 'robots.txt', 'sitemap.xml'];
    if (parts.length >= 2 && !reservedRoutes.includes(parts[0].toLowerCase())) {
      const postId = parts[1];
      const initialPost = (window as any).__INITIAL_POST__;
      if (initialPost && (initialPost.numericId === postId || initialPost.numeric_id === postId || initialPost.id === postId || initialPost.legacyId === postId)) {
        setSelectedPostForDetail(initialPost);
      } else {
        apiRequest<{ success: boolean; post: Post }>(`/api/posts/${postId}`).then(res => {
          if (res.ok && res.data?.post) {
            setSelectedPostForDetail(res.data.post);
          }
        });
      }
    }

    // Strict Gate: Unauthenticated users land on Login / Registration Page
    if (!user) {
      setCurrentView('login');
      return;
    }

    const params = new URLSearchParams(window.location.search);

    if (params.get('logout') || path === '/login' || path === '/login.html') {
      setCurrentView('login');
      return;
    }

    const editId = params.get('edit');
    if (editId) {
      setEditingPostId(editId);
      setCurrentView('editor');
      return;
    }

    if (path === '/admin' || path === '/admin.html') {
      setCurrentView('editor');
      return;
    }

    setCurrentView('feed');
  }, [authLoading, user]);

  // Listen to popstate for browser back button support
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const editId = params.get('edit');
      if (editId) {
        setEditingPostId(editId);
        setCurrentView('editor');
      } else if (window.location.hash === '#publish-settings') {
        setCurrentView('publish-settings');
      } else {
        setCurrentView('feed');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 2. Fetch Metrics
  const loadMetrics = useCallback(async () => {
    try {
      const res = await apiRequest<{ success: boolean; totalNews: number; totalViews: number; totalShares: number; activeAdmins: number; activePolls: number }>('/api/posts/metrics');
      if (res.ok && res.data) {
        setMetrics({
          totalNews: res.data.totalNews || 0,
          totalViews: res.data.totalViews || 0,
          totalShares: res.data.totalShares || 0,
          activeAdmins: res.data.activeAdmins || 1,
          activePolls: res.data.activePolls || 0
        });
      }
    } catch {}
  }, []);

  // 3. Fetch Categories
  const loadCategories = useCallback(async () => {
    try {
      const res = await apiRequest<{ success: boolean; categories: string[] }>('/api/categories');
      if (res.ok && res.data?.categories) {
        setCategories(res.data.categories);
      }
    } catch {}
  }, []);

  // 4. Fetch Badges (Pending approvals and Ads count)
  const loadBadges = useCallback(async () => {
    try {
      const isMod = user?.role === 'moderator';
      const [usersRes, adsRes] = await Promise.all([
        isMod
          ? Promise.resolve({ ok: false } as any)
          : apiRequest<{ success: boolean; users: any[] }>('/api/admin/users'),
        isMod
          ? Promise.resolve({ ok: false } as any)
          : apiRequest<{ success: boolean; advertisements: any[] }>('/api/advertisements')
      ]);

      if (usersRes.ok && usersRes.data?.users) {
        const pending = usersRes.data.users.filter(u => u.status === 'pending').length;
        setPendingUsersCount(pending);
      }
      if (adsRes.ok && adsRes.data?.advertisements) {
        setAdsCount(adsRes.data.advertisements.length);
      }
    } catch {}
  }, [user?.role]);

  // 5. Fetch Posts (with pagination, category, privacy, search, and sort)
  const isFetchingRef = useRef<boolean>(false);

  const fetchPosts = useCallback(async (targetPage: number, isReset: boolean = false) => {
    if (isFetchingRef.current && !isReset) return;
    isFetchingRef.current = true;
    setLoadingPosts(true);
    if (isReset) {
      setPostsError(null);
    }

    const isSearchMode = Boolean(searchQuery && searchQuery.trim());
    // Strict Requirement: Home page loads maximum 10 news items; other news must be found via search.
    const limit = isSearchMode ? '20' : '10';

    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit,
        category: currentCategory,
        privacy: currentPrivacy,
        sort: currentSort
      });
      if (isSearchMode) {
        params.append('search', searchQuery.trim());
      }

      const res = await apiRequest<{
        success: boolean;
        posts: Post[];
        total: number;
        hasMore: boolean;
        message?: string;
      }>(`/api/posts?${params.toString()}`);

      if (res.ok && res.data && Array.isArray(res.data.posts)) {
        // Enforce maximum 10 posts on home feed when not searching
        const incoming = isSearchMode ? res.data.posts : res.data.posts.slice(0, 10);
        setTotalCount(res.data.total !== undefined ? res.data.total : incoming.length);
        // Only allow hasMore during active search; home feed stops at 10 items
        setHasMore(isSearchMode ? (res.data.hasMore ?? false) : false);
        setPage(targetPage);

        setPosts(prev => {
          if (isReset || !isSearchMode) return incoming;
          const existingIds = new Set(prev.map(p => p.id));
          const fresh = incoming.filter(p => !existingIds.has(p.id));
          return [...prev, ...fresh];
        });
      } else {
        const err = res.data?.message || res.error || 'নিউজ লোড করা যায়নি।';
        setPostsError(err);
      }
    } catch (err: any) {
      setPostsError(err.message || 'নেটওয়ার্ক সংযোগ ত্রুটি।');
    } finally {
      isFetchingRef.current = false;
      setLoadingPosts(false);
      setIsRefreshing(false);
    }
  }, [currentCategory, currentPrivacy, currentSort, searchQuery]);

  // 6. Fetch Polls (when category === 'poll')
  const fetchPolls = useCallback(async () => {
    setLoadingPolls(true);
    try {
      const res = await apiRequest<{ success: boolean; polls: Poll[] }>('/api/polls');
      if (res.ok && res.data?.polls) {
        setPolls(res.data.polls);
        setTotalCount(res.data.polls.length);
      }
    } finally {
      setLoadingPolls(false);
      setIsRefreshing(false);
    }
  }, []);

  // Reload feed whenever filters change
  useEffect(() => {
    if (currentCategory === 'poll') {
      fetchPolls();
    } else {
      fetchPosts(1, true);
    }
  }, [currentCategory, currentPrivacy, currentSort, searchQuery, fetchPolls, fetchPosts]);

  // Initial load
  useEffect(() => {
    loadMetrics();
    loadCategories();
    loadBadges();
  }, [loadMetrics, loadCategories, loadBadges]);

  // Infinite Scroll IntersectionObserver (active only during active search results)
  useEffect(() => {
    if (!scrollSentinelRef.current || currentCategory === 'poll' || !searchQuery.trim()) return;

    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && hasMore && !loadingPosts && posts.length > 0) {
        fetchPosts(page + 1, false);
      }
    }, {
      rootMargin: '150px',
      threshold: 0.1
    });

    observer.observe(scrollSentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadingPosts, page, posts.length, currentCategory, searchQuery, fetchPosts]);

  // Handlers
  const handleRefreshFeed = () => {
    setIsRefreshing(true);
    loadMetrics();
    loadBadges();
    if (currentCategory === 'poll') {
      fetchPolls();
    } else {
      fetchPosts(1, true);
    }
    showToast('সর্বশেষ তথ্য লোড হচ্ছে...');
  };

  const handleOpenPolls = () => {
    setIsMenuDrawerOpen(false);
    setPollModalInitialTab('create');
    setIsPollModalOpen(true);
  };

  const handleOpenDashboard = () => {
    loadMetrics();
    setIsDashboardOpen(true);
  };

  const handleOpenDetail = (post: Post) => {
    setSelectedPostForDetail(post);
    const pId = post.numericId || post.numeric_id || post.id;
    const catSlug = getCategorySlug(post.category);
    try {
      window.history.pushState({ postId: pId }, '', `/${catSlug}/${pId}`);
    } catch {}
    // Increment view count
    apiRequest(`/api/posts/${post.id}/view`, { method: 'POST' }).catch(() => {});
  };

  const handleEditPost = (postId: string) => {
    setEditingPostId(postId);
    setStagedArticleData({ title: '', content: '', category: '', channel: 'Prottoy Studio' });
    setCurrentView('editor');
    window.history.pushState(null, '', `/?edit=${postId}`);
  };

  const handleDeletePost = async (postId: string) => {
    if (!window.confirm('আপনি কি নিশ্চিতভাবে এই নিউজটি মুছে ফেলতে চান?')) return;

    try {
      const res = await apiRequest(`/api/posts/${postId}`, { method: 'DELETE' });
      if (res.ok) {
        setPosts(prev => prev.filter(p => p.id !== postId));
        setTotalCount(prev => Math.max(0, prev - 1));
        loadMetrics();
        showToast('নিউজটি সফলভাবে মুছে ফেলা হয়েছে');
      } else {
        showToast(res.data?.message || res.error || 'ডিলিট ব্যর্থ', true);
      }
    } catch {
      showToast('মুছে ফেলতে সমস্যা হয়েছে', true);
    }
  };

  const handleSharePost = async (post: Post) => {
    const canonicalUrl = post.canonicalUrl || post.canonical_url || buildPermalink(post.category, post.id);

    // Increment share count
    apiRequest(`/api/posts/${post.id}/share`, { method: 'POST' }).then(res => {
      if (res.ok && res.data?.shares !== undefined) {
        setPosts(prev => prev.map(p => p.id === post.id ? { ...p, shares: res.data.shares } : p));
      }
    }).catch(() => {});

    if (navigator.share) {
      try {
        await navigator.share({
          title: post.title,
          text: post.title,
          url: canonicalUrl
        });
        showToast('নিউজ সফলভাবে শেয়ার হয়েছে!');
        return;
      } catch (err: any) {
        if (err.name === 'AbortError') return;
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(canonicalUrl);
        showToast(`স্থায়ী লিঙ্ক কপি হয়েছে: ${canonicalUrl}`);
        return;
      } catch {}
    }

    showToast(`লিঙ্ক: ${canonicalUrl}`);
  };

  const handleTagFilter = (tag: string) => {
    setSearchQuery(tag);
    setIsSearchOpen(true);
    showToast(`ট্যাগ ফিল্টার: #${tag}`);
  };

  const handleLocationFilter = (loc: string) => {
    setSearchQuery(loc);
    setIsSearchOpen(true);
    showToast(`লোকেশন ফিল্টার: ${loc}`);
  };

  // Logout handler
  const handleLogout = async () => {
    setIsMenuDrawerOpen(false);
    await logout();
    setCurrentView('login');
    window.history.pushState(null, '', '/login');
  };

  // Switch to Article Editor
  const handleOpenCreateNews = () => {
    setEditingPostId(null);
    setStagedArticleData({ title: '', content: '', category: '', channel: 'Prottoy Studio' });
    setCurrentView('editor');
    window.history.pushState(null, '', '/admin');
  };

  // Back to Feed
  const handleBackToHome = () => {
    setCurrentView('feed');
    setEditingPostId(null);
    window.history.pushState(null, '', '/');
  };

  // Step 2 in Publishing
  const handleOpenPublishSettings = (articleData: {
    title: string;
    content: string;
    category: string;
    channel: string;
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  }) => {
    setStagedArticleData(articleData);
    setCurrentView('publish-settings');
    window.location.hash = '#publish-settings';
  };

  // On Publish Success -> Reload feed & navigate back to home
  const handlePublishSuccess = () => {
    setCurrentView('feed');
    setEditingPostId(null);
    window.history.pushState(null, '', '/');
    handleRefreshFeed();
  };

  // Loading screen while checking authentication status
  if (authLoading) {
    return (
      <div style={{
        minHeight: '100vh',
        background: '#0d1926',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#e2e8f0',
        fontFamily: "'Hind Siliguri', sans-serif"
      }}>
        <div style={{
          width: '56px',
          height: '56px',
          borderRadius: '16px',
          background: 'linear-gradient(135deg, #2aacc8 0%, #1769aa 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '28px',
          fontWeight: 800,
          color: '#ffffff',
          boxShadow: '0 8px 24px rgba(42, 172, 200, 0.3)',
          marginBottom: '20px'
        }}>
          P
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '15px', color: '#94a3b8' }}>
          <i className="fa-solid fa-circle-notch fa-spin" style={{ color: '#2aacc8' }}></i>
          <span>লগইন স্ট্যাটাস যাচাই করা হচ্ছে...</span>
        </div>
      </div>
    );
  }

  // Strict Authentication Gate:
  // If user is not authenticated or explicitly navigated to login, render AuthPage
  if (!user || currentView === 'login') {
    return (
      <>
        <AuthPage
          onSuccessLogin={() => {
            setCurrentView('feed');
            window.history.pushState(null, '', '/');
            handleRefreshFeed();
          }}
        />
        {selectedPostForDetail && (
          <NewsDetailModal
            post={selectedPostForDetail}
            isOpen={Boolean(selectedPostForDetail)}
            onClose={() => {
              setSelectedPostForDetail(null);
              window.history.pushState({}, '', '/');
            }}
            onEdit={handleEditPost}
            onShare={handleSharePost}
          />
        )}
      </>
    );
  }

  // If Article Editor View is active
  if (currentView === 'editor') {
    return (
      <ArticleEditor
        currentUser={user}
        categories={categories}
        editingPostId={editingPostId}
        initialData={stagedArticleData}
        onBackToHome={handleBackToHome}
        onOpenPublishSettings={handleOpenPublishSettings}
      />
    );
  }

  // If Dedicated Publish Settings Page View is active
  if (currentView === 'publish-settings') {
    return (
      <PublishSettingsPage
        articleData={stagedArticleData}
        editingPostId={editingPostId}
        currentUser={user}
        onBackToEditor={(updatedData) => {
          if (updatedData) {
            setStagedArticleData(updatedData);
          }
          setCurrentView('editor');
          window.history.pushState(null, '', editingPostId ? `/?edit=${editingPostId}` : '/admin');
        }}
        onPublishSuccess={handlePublishSuccess}
      />
    );
  }

  return (
    <div className="home-container">
      {/* 1. TOP NAVBAR */}
      <Navbar
        onToggleSearch={() => setIsSearchOpen(prev => !prev)}
        onOpenProfileEdit={() => setIsProfileEditOpen(true)}
        onOpenCreateNews={handleOpenCreateNews}
        onOpenMenuDrawer={() => setIsMenuDrawerOpen(true)}
        onLogout={handleLogout}
        pendingCount={pendingUsersCount}
      />

      {/* 2. EXPANDABLE SEARCH PANEL */}
      <SearchPanel
        isOpen={isSearchOpen}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onClear={() => setSearchQuery('')}
      />

      {/* 4. FILTER TOOLBAR */}
      <FilterToolbar
        currentPrivacy={currentPrivacy}
        onPrivacyChange={setCurrentPrivacy}
        categories={categories}
        currentCategory={currentCategory}
        onCategoryChange={setCurrentCategory}
        currentSort={currentSort}
        onSortChange={setCurrentSort}
        totalNewsCount={totalCount}
        displayedNewsCount={currentCategory === 'poll' ? polls.length : posts.length}
        onRefreshFeed={handleRefreshFeed}
        isRefreshing={isRefreshing}
        onOpenPolls={handleOpenPolls}
      />

      {/* 5. NEWS FEED OR POLL FEED */}
      <main className="news-list-container">
        {currentCategory === 'poll' ? (
          <PollFeed
            polls={polls}
            currentUser={user}
            loading={loadingPolls}
            onRefreshPolls={fetchPolls}
            onOpenCreatePoll={() => {
              setPollModalInitialTab('create');
              setIsPollModalOpen(true);
            }}
          />
        ) : (
          <NewsFeed
            posts={posts}
            currentUser={user}
            loading={loadingPosts}
            hasMore={hasMore}
            error={postsError}
            isSearchActive={Boolean(searchQuery.trim())}
            onOpenDetail={handleOpenDetail}
            onEdit={handleEditPost}
            onDelete={handleDeletePost}
            onShare={handleSharePost}
            onTagClick={handleTagFilter}
            onLocationClick={handleLocationFilter}
            onRetry={handleRefreshFeed}
            onOpenCreateNews={handleOpenCreateNews}
            onOpenSearch={() => setIsSearchOpen(true)}
            scrollSentinelRef={scrollSentinelRef}
          />
        )}
      </main>

      {/* 6. SLIDE-IN MENU DRAWER */}
      <MenuDrawer
        isOpen={isMenuDrawerOpen}
        onClose={() => setIsMenuDrawerOpen(false)}
        currentUser={user}
        onNavigateEditor={handleOpenCreateNews}
        onNavigatePolls={handleOpenPolls}
        onOpenLiveUpdates={() => setIsLiveModalOpen(true)}
        onOpenCategoriesTags={() => setIsCategoriesTagsOpen(true)}
        onOpenAdvertisements={() => setIsAdvertisementsOpen(true)}
        onOpenEditProfile={() => setIsProfileEditOpen(true)}
        onOpenUserApprovals={() => setIsUserApprovalsOpen(true)}
        onOpenAccountSecurity={() => setIsAccountSecurityOpen(true)}
        onOpenDashboard={handleOpenDashboard}
        onLogout={handleLogout}
        pendingCount={pendingUsersCount}
        pollsCount={polls.length}
        categoriesCount={categories.length}
        adsCount={adsCount}
      />

      {/* 8. MODALS */}
      <NewsDetailModal
        post={selectedPostForDetail}
        isOpen={Boolean(selectedPostForDetail)}
        onClose={() => {
          setSelectedPostForDetail(null);
          try {
            window.history.pushState({}, '', '/');
          } catch {}
        }}
        onEdit={handleEditPost}
        onShare={handleSharePost}
      />

      <ProfileEditModal
        isOpen={isProfileEditOpen}
        onClose={() => setIsProfileEditOpen(false)}
      />

      <UserApprovalsModal
        isOpen={isUserApprovalsOpen}
        onClose={() => setIsUserApprovalsOpen(false)}
        currentUser={user}
        onUsersUpdated={loadBadges}
      />

      <AccountOverviewModal
        isOpen={isAccountSecurityOpen}
        onClose={() => setIsAccountSecurityOpen(false)}
        currentUser={user}
        onOpenEditProfile={() => {
          setIsAccountSecurityOpen(false);
          setIsProfileEditOpen(true);
        }}
      />

      <DashboardModal
        isOpen={isDashboardOpen}
        onClose={() => setIsDashboardOpen(false)}
        metrics={metrics}
      />

      <CategoriesTagsModal
        isOpen={isCategoriesTagsOpen}
        onClose={() => setIsCategoriesTagsOpen(false)}
        onCategoriesUpdated={() => {
          loadCategories();
          handleRefreshFeed();
        }}
      />

      <AdvertisementModal
        isOpen={isAdvertisementsOpen}
        onClose={() => setIsAdvertisementsOpen(false)}
        onAdsUpdated={loadBadges}
      />

      <PollModal
        isOpen={isPollModalOpen}
        initialTab={pollModalInitialTab}
        onClose={() => setIsPollModalOpen(false)}
        currentUser={user}
        onPollsUpdated={() => {
          fetchPolls();
          loadMetrics();
        }}
      />

      <LiveModal
        isOpen={isLiveModalOpen}
        onClose={() => setIsLiveModalOpen(false)}
        currentUser={user}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ToastProvider>
  );
}
