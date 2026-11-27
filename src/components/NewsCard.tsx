import React, { useState } from 'react';
import type { Post, User } from '../types.ts';
import { formatBanglaDate } from '../services/api.ts';

interface NewsCardProps {
  post: Post;
  currentUser: User | null;
  onOpenDetail: (post: Post) => void;
  onEdit: (postId: string) => void;
  onDelete: (postId: string) => void;
  onShare: (post: Post) => void;
}

function extractFirstImg(html?: string): string | null {
  if (!html) return null;
  const m = html.match(/<img[^>]+src=["']([^"'>]+)["']/i);
  return m ? m[1] : null;
}

export const NewsCard: React.FC<NewsCardProps> = ({
  post,
  currentUser,
  onOpenDetail,
  onEdit,
  onDelete,
  onShare
}) => {
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  // Permissions (unchanged business rules)
  const isModerator = currentUser?.role === 'moderator';
  const isOwner = Boolean(
    currentUser &&
    post.author &&
    post.author.toLowerCase() === currentUser.email.toLowerCase()
  );
  const canEdit = !isModerator || isOwner;
  const canDelete = currentUser?.role === 'admin' || currentUser?.role === 'super_admin';

  // Thumbnail: post.imageUrl or first image found in content
  const thumbnail = post.imageUrl || extractFirstImg(post.content);

  // Privacy
  const privacyVal = (post.privacy || (post.published ? 'public' : 'draft')).toLowerCase();

  // Location (single line, plain text)
  let locationText = '';
  if (post.location && (post.location.division || post.location.detail)) {
    locationText = [post.location.detail, post.location.upazila, post.location.district, post.location.division]
      .filter(Boolean)
      .join(', ');
  }

  const publishedTime = formatBanglaDate(post.createdAt);
  const title = post.title || 'শিরোনামহীন নিউজ';
  const openDetail = () => onOpenDetail(post);

  return (
    <div className="news-item-wrapper">
      <article className="pn-card">
        {/* 1. Thumbnail + Headline */}
        <div
          className="pn-card-media"
          role="button"
          tabIndex={0}
          onClick={openDetail}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openDetail();
            }
          }}
        >
          {thumbnail && !imageError ? (
            <>
              {!imageLoaded && <div className="pn-card-thumb-skeleton" />}
              <img
                src={thumbnail}
                alt={title}
                className={`pn-card-thumb ${imageLoaded ? 'loaded' : ''}`}
                loading="lazy"
                onLoad={() => setImageLoaded(true)}
                onError={() => {
                  setImageError(true);
                  setImageLoaded(true);
                }}
              />
            </>
          ) : (
            <div className="pn-card-thumb-fallback">
              <i className="fa-solid fa-newspaper"></i>
            </div>
          )}
          <div className="pn-card-media-shade" />
          <h3 className="pn-card-title">{title}</h3>
        </div>

        <div className="pn-card-body">
          {/* 2. Location */}
          {locationText && (
            <div className="pn-card-location" title={`লোকেশন: ${locationText}`}>
              <i className="fa-solid fa-location-dot"></i>
              <span>{locationText}</span>
            </div>
          )}

          {/* 3. Profile (left) — Privacy + Published time (right) */}
          <div className="pn-card-meta">
            <div className="pn-card-profile">
              {post.publishedAs === 'website' ? (
                <span
                  className="pn-card-avatar official"
                  title="প্রকাশক: Prottoy Studio"
                >
                  <i className="fa-solid fa-shield-halved"></i>
                </span>
              ) : (
                <span className="pn-card-avatar" title="প্রকাশকের প্রোফাইল">
                  {post.authorAvatar ? (
                    <img
                      src={post.authorAvatar}
                      alt=""
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    (post.authorName || 'U').charAt(0).toUpperCase()
                  )}
                </span>
              )}
            </div>

            <div className="pn-card-meta-right">
              {privacyVal === 'public' && (
                <span className="privacy-badge public" title="সবার জন্য উন্মুক্ত">
                  <i className="fa-solid fa-globe"></i> Public
                </span>
              )}
              {privacyVal === 'private' && (
                <span className="privacy-badge private" title="ব্যক্তিগত মোড">
                  <i className="fa-solid fa-lock"></i> Private
                </span>
              )}
              {privacyVal === 'draft' && (
                <span className="privacy-badge draft" title="খসড়া হিসেবে সংরক্ষিত">
                  <i className="fa-solid fa-file-pen"></i> Draft
                </span>
              )}
              {publishedTime && (
                <span className="pn-card-time" title="প্রকাশের সময়">
                  <i className="fa-regular fa-clock"></i> {publishedTime}
                </span>
              )}
            </div>
          </div>

          {/* 4. Actions: View · Edit · Share · Delete (only these four) */}
          <div className="pn-card-actions">
            <button
              type="button"
              className="pn-action view"
              onClick={openDetail}
              title="নিউজ দেখুন"
            >
              <i className="fa-solid fa-eye"></i>
              <span>View</span>
            </button>

            <button
              type="button"
              className="pn-action edit"
              onClick={() => onEdit(post.id)}
              disabled={!canEdit}
              title={canEdit ? 'সম্পাদনা করুন' : 'মডারেটর হিসেবে অন্যের পোস্ট সম্পাদনা করা যাবে না'}
            >
              <i className="fa-solid fa-pen-to-square"></i>
              <span>Edit</span>
            </button>

            <button
              type="button"
              className="pn-action share"
              onClick={() => onShare(post)}
              title="শেয়ার করুন"
            >
              <i className="fa-solid fa-share-nodes"></i>
              <span>Share</span>
            </button>

            <button
              type="button"
              className="pn-action delete"
              onClick={() => onDelete(post.id)}
              disabled={!canDelete}
              title={canDelete ? 'মুছে ফেলুন' : 'শুধুমাত্র অ্যাডমিন নিউজ ডিলিট করতে পারেন'}
            >
              <i className="fa-solid fa-trash-can"></i>
              <span>Delete</span>
            </button>
          </div>
        </div>
      </article>
    </div>
  );
};
