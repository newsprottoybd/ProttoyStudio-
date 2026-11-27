import React, { useEffect, useState } from 'react';
import type { Post } from '../types.ts';
import { apiRequest, formatBanglaNumber, formatBanglaDate } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';
import { buildPermalink } from '../utils/shareUtils.ts';

interface NewsDetailModalProps {
  post: Post | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (postId: string) => void;
  onShare: (post: Post) => void;
}

export const NewsDetailModal: React.FC<NewsDetailModalProps> = ({
  post,
  isOpen,
  onClose,
  onEdit,
  onShare
}) => {
  const { showToast } = useToast();
  const [fullPost, setFullPost] = useState<Post | null>(post);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen || !post) return;
    setFullPost(post);

    // If full content is missing, fetch it
    if (post.content === undefined) {
      setLoading(true);
      apiRequest<{ success: boolean; post: Post }>(`/api/posts/${post.id}`)
        .then((res) => {
          if (res.ok && res.data && res.data.post) {
            setFullPost(res.data.post);
          }
        })
        .finally(() => setLoading(false));
    }
  }, [isOpen, post]);

  if (!isOpen || !post) return null;

  const current = fullPost || post;
  const canonicalUrl = current.canonicalUrl || current.canonical_url || buildPermalink(current.category, current.id);
  const privacyVal = (current.privacy || (current.published ? 'public' : 'draft')).toLowerCase();

  const copyPermalink = async () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(canonicalUrl);
        showToast(`স্থায়ী লিংক কপি হয়েছে: ${canonicalUrl}`);
        return;
      } catch {}
    }
    showToast(`স্থায়ী লিংক: ${canonicalUrl}`);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-newspaper" style={{ color: '#2aacc8' }}></i>
            <span>{current.category || 'নিউজ বিবরণ'}</span>
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="drawer-close-btn"
              onClick={copyPermalink}
              title="নিউজ লিংক কপি করুন"
              aria-label="Copy Link"
              style={{ fontSize: '15px' }}
            >
              <i className="fa-regular fa-copy"></i>
            </button>
            <button
              type="button"
              className="drawer-close-btn"
              onClick={onClose}
              title="বন্ধ করুন"
              aria-label="Close"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        <div className="modal-box-body">
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="skeleton" style={{ width: '100%', height: '200px', borderRadius: '10px' }} />
              <div className="skeleton" style={{ width: '80%', height: '22px' }} />
              <div className="skeleton" style={{ width: '100%', height: '14px' }} />
              <div className="skeleton" style={{ width: '90%', height: '14px' }} />
            </div>
          ) : (
            <div>
              {current.imageUrl && (
                <img
                  src={current.imageUrl}
                  alt={current.title}
                  className="news-detail-header-image"
                />
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                {privacyVal === 'public' && (
                  <span className="privacy-badge public">
                    <i className="fa-solid fa-globe"></i> Public
                  </span>
                )}
                {privacyVal === 'private' && (
                  <span className="privacy-badge private">
                    <i className="fa-solid fa-lock"></i> Private
                  </span>
                )}
                {privacyVal === 'draft' && (
                  <span className="privacy-badge draft">
                    <i className="fa-solid fa-file-pen"></i> Draft
                  </span>
                )}

                {/* Publisher Identity (Set in publish settings) */}
                {current.publishedAs === 'website' ? (
                  <span className="author-pill" title="প্রকাশক: Prottoy Studio অফিসিয়াল">
                    <span className="author-avatar-tiny" style={{ background: 'linear-gradient(135deg, #0088cc, #2aacc8)' }}>
                      <i className="fa-solid fa-shield-halved" style={{ fontSize: '11px', color: '#fff' }}></i>
                    </span>
                    <span>Prottoy Studio (অফিসিয়াল)</span>
                  </span>
                ) : (
                  <span className="author-pill" title={`প্রকাশক: ${current.authorName || 'লেখক'}`}>
                    <span className="author-avatar-tiny" style={{ width: '24px', height: '24px', borderRadius: '50%', overflow: 'hidden', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      {current.authorAvatar ? (
                        <img
                          src={current.authorAvatar}
                          alt=""
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => {
                            (e.currentTarget as HTMLElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        (current.authorName || 'U').charAt(0).toUpperCase()
                      )}
                    </span>
                    <span>{current.authorName || 'লেখক'}</span>
                  </span>
                )}

                <span style={{ fontSize: '12px', color: '#7f91a4' }}>
                  <i className="fa-regular fa-clock"></i> {formatBanglaDate(current.createdAt)}
                </span>

                {current.location && (current.location.division || current.location.detail) && (
                  <span className="news-location-badge">
                    <i className="fa-solid fa-location-dot"></i>{' '}
                    {[current.location.detail, current.location.upazila, current.location.district, current.location.division].filter(Boolean).join(', ')}
                  </span>
                )}
              </div>

              <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#fff', lineHeight: 1.4, marginBottom: '14px' }}>
                {current.title}
              </h2>

              {Array.isArray(current.tags) && current.tags.length > 0 && (
                <div className="news-card-tags" style={{ marginBottom: '14px' }}>
                  {current.tags.map((t) => (
                    <span key={t} className="news-tag-chip">#{t}</span>
                  ))}
                </div>
              )}

              {/* Formatted Article Content */}
              <div
                className="news-detail-body-content"
                dangerouslySetInnerHTML={{ __html: current.content || '<p style="color:#7f91a4; font-style:italic;">কোনো বিস্তারিত বিবরণ নেই</p>' }}
              />
            </div>
          )}
        </div>

        <div className="modal-box-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: '12px', color: '#7f91a4', display: 'flex', gap: '12px' }}>
            <span>
              <i className="fa-solid fa-eye" style={{ color: '#2aacc8' }}></i>{' '}
              <strong>{formatBanglaNumber(current.views || 0)}</strong>
            </span>
            <span>
              <i className="fa-solid fa-share-nodes" style={{ color: '#ba68c8' }}></i>{' '}
              <strong>{formatBanglaNumber(current.shares || 0)}</strong>
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn-modal primary"
              style={{ background: '#2aacc8', borderColor: '#2aacc8' }}
              onClick={() => onShare(current)}
            >
              <i className="fa-solid fa-share-nodes"></i> <span>শেয়ার</span>
            </button>
            <button
              type="button"
              className="btn-modal primary"
              onClick={() => {
                onClose();
                onEdit(current.id);
              }}
            >
              <i className="fa-solid fa-pen-to-square"></i> <span>সম্পাদনা করুন</span>
            </button>
            <button type="button" className="btn-modal secondary" onClick={onClose}>
              বন্ধ করুন
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
