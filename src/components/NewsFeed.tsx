import React from 'react';
import type { Post, User } from '../types.ts';
import { NewsCard } from './NewsCard.tsx';

interface NewsFeedProps {
  posts: Post[];
  currentUser: User | null;
  loading: boolean;
  hasMore: boolean;
  isSearchActive?: boolean;
  error?: string | null;
  onOpenDetail: (post: Post) => void;
  onEdit: (postId: string) => void;
  onDelete: (postId: string) => void;
  onShare: (post: Post) => void;
  onTagClick?: (tag: string) => void;
  onLocationClick?: (locationText: string) => void;
  onRetry: () => void;
  onOpenCreateNews: () => void;
  onOpenSearch?: () => void;
  scrollSentinelRef?: React.RefObject<HTMLDivElement | null>;
}

export const NewsFeed: React.FC<NewsFeedProps> = ({
  posts,
  currentUser,
  loading,
  hasMore,
  isSearchActive = false,
  error,
  onOpenDetail,
  onEdit,
  onDelete,
  onShare,
  onRetry,
  onOpenCreateNews,
  onOpenSearch,
  scrollSentinelRef
}) => {
  // If error and no posts loaded
  if (error && posts.length === 0) {
    return (
      <div className="error-news-box">
        <i className="fa-solid fa-triangle-exclamation"></i>
        <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '6px' }}>নিউজ লোড করা যায়নি</h3>
        <p style={{ fontSize: '12px', marginBottom: '14px' }}>{error}</p>
        <button
          type="button"
          className="btn-modal primary"
          onClick={onRetry}
          style={{ margin: '0 auto', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <i className="fa-solid fa-rotate-left"></i> পুনরায় চেষ্টা করুন
        </button>
      </div>
    );
  }

  // If loading initially with 0 posts
  if (loading && posts.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {[1, 2].map((i) => (
          <div key={i} className="skeleton-card pn-skeleton-card">
            <div className="skeleton pn-skeleton-media" />
            <div className="skeleton skeleton-line sub" />
            <div className="skeleton skeleton-line title-2" />
            <div className="skeleton-actions-row">
              <div className="skeleton" />
              <div className="skeleton" />
              <div className="skeleton" />
              <div className="skeleton" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // If empty and not loading
  if (!loading && posts.length === 0) {
    return (
      <div className="empty-news-box">
        <i className="fa-solid fa-newspaper"></i>
        <h3 style={{ color: '#fff', fontSize: '16px', marginBottom: '6px' }}>কোনো নিউজ পাওয়া যায়নি</h3>
        <p style={{ fontSize: '13px', marginBottom: '16px' }}>
          নির্বাচিত ক্যাটাগরি বা ফিল্টারে বর্তমানে কোনো প্রকাশিত নিউজ নেই।
        </p>
        <button
          type="button"
          className="btn-edit-news"
          onClick={onOpenCreateNews}
          style={{ padding: '10px 18px', fontSize: '13px', margin: '0 auto', display: 'inline-flex' }}
        >
          <i className="fa-solid fa-plus"></i> নতুন নিউজ তৈরি করুন
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
      {posts.map((post) => (
        <NewsCard
          key={post.id}
          post={post}
          currentUser={currentUser}
          onOpenDetail={onOpenDetail}
          onEdit={onEdit}
          onDelete={onDelete}
          onShare={onShare}
        />
      ))}

      {/* Home Feed 10-News Limit Hint: Remaining news found via search */}
      {!isSearchActive && posts.length >= 10 && (
        <div
          style={{
            margin: '18px 0 8px',
            padding: '16px 20px',
            backgroundColor: '#0d1622',
            border: '1px solid #1f3349',
            borderRadius: '12px',
            textAlign: 'center',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.2)'
          }}
        >
          <p style={{ margin: '0 0 10px 0', color: '#c5d1de', fontSize: '13px', lineHeight: 1.5 }}>
            <i className="fa-solid fa-circle-info" style={{ color: '#2aacc8', marginRight: '6px' }}></i>
            হোম পেজে সর্বশেষ ১০টি নিউজ প্রদর্শিত হচ্ছে। অন্যান্য যেকোনো নিউজ খুঁজে পেতে ওপরের সার্চ অপশন ব্যবহার করুন।
          </p>
          {onOpenSearch && (
            <button
              type="button"
              className="btn-modal secondary"
              onClick={onOpenSearch}
              style={{ fontSize: '12px', padding: '7px 16px', display: 'inline-flex', alignItems: 'center', gap: '6px', margin: '0 auto' }}
            >
              <i className="fa-solid fa-magnifying-glass"></i> নিউজ অনুসন্ধান করুন
            </button>
          )}
        </div>
      )}

      {/* Scroll Sentinel for Progressive Scroll Loading (Active only during search) */}
      {isSearchActive && (
        <div ref={scrollSentinelRef} className="scroll-load-sentinel">
          {loading && posts.length > 0 && (
            <div className="scroll-spinner-box">
              <i className="fa-solid fa-spinner fa-spin"></i>
              <span>পরবর্তী ফলাফল লোড হচ্ছে...</span>
            </div>
          )}
          {!hasMore && posts.length > 0 && !loading && (
            <div className="scroll-all-loaded">
              <i className="fa-solid fa-circle-check" style={{ color: '#66bb6a' }}></i>
              <span>অনুসন্ধানের সকল ফলাফল প্রদর্শিত হয়েছে</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
