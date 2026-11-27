import React, { useState, useEffect } from 'react';
import type { User, LiveUpdate } from '../types.ts';
import { apiRequest, formatBanglaDate } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface LiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
}

function extractYouTubeId(url: string): string | null {
  if (!url) return null;
  const cleanUrl = url.trim();
  const regExp = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/)([^"&?\/\s]{11})/;
  const match = cleanUrl.match(regExp);
  return match ? match[1] : null;
}

export const LiveModal: React.FC<LiveModalProps> = ({
  isOpen,
  onClose,
  currentUser
}) => {
  const { showToast } = useToast();
  const [updates, setUpdates] = useState<LiveUpdate[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'feed' | 'create'>('feed');

  // Form states
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [pinned, setPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Load updates
  const fetchLiveUpdates = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; updates: LiveUpdate[] }>('/api/live-updates');
      if (res.ok && res.data?.updates) {
        setUpdates(res.data.updates);
      }
    } catch {
      // silently handle
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchLiveUpdates();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentYtId = extractYouTubeId(youtubeUrl);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      showToast('লাইভ আপডেটের বিবরণ বা টেক্সট লিখুন', true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ success: boolean; update: LiveUpdate; message: string }>('/api/live-updates', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          youtubeUrl: youtubeUrl.trim(),
          pinned
        })
      });

      if (res.ok && res.data?.update) {
        showToast(res.data.message || 'লাইভ আপডেট প্রকাশিত হয়েছে!');
        setTitle('');
        setContent('');
        setYoutubeUrl('');
        setPinned(false);
        setActiveTab('feed');
        fetchLiveUpdates();
      } else {
        showToast(res.error || 'লাইভ আপডেট প্রকাশ ব্যর্থ হয়েছে', true);
      }
    } catch (err: any) {
      showToast(err.message || 'নেটওয়ার্ক সমস্যা', true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('আপনি কি নিশ্চিতভাবে এই লাইভ আপডেটটি মুছে ফেলতে চান?')) return;
    try {
      const res = await apiRequest<{ success: boolean }>(`/api/live-updates/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showToast('লাইভ আপডেটটি মুছে ফেলা হয়েছে');
        setUpdates(prev => prev.filter(u => u.id !== id));
      } else {
        showToast(res.error || 'ডিলিট ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'ত্রুটি', true);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(5, 12, 20, 0.85)',
        backdropFilter: 'blur(6px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        className="live-modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#121d2b',
          border: '1px solid #1f3349',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden'
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #1f3349',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(180deg, rgba(239, 83, 80, 0.12) 0%, transparent 100%)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: '#ef5350',
                color: '#fff',
                fontSize: '11px',
                fontWeight: 700,
                letterSpacing: '0.5px',
                padding: '4px 10px',
                borderRadius: '20px',
                boxShadow: '0 0 10px rgba(239, 83, 80, 0.5)'
              }}
            >
              <span
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: '#fff',
                  display: 'inline-block',
                  animation: 'pulse 1.5s infinite'
                }}
              />
              LIVE
            </span>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#fff' }}>
              লাইভ আপডেট ও সম্প্রচার
            </h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={fetchLiveUpdates}
              title="রিফ্রেশ করুন"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#7f91a4',
                fontSize: '15px',
                cursor: 'pointer',
                padding: '6px'
              }}
            >
              <i className={`fa-solid fa-rotate-right ${loading ? 'fa-spin' : ''}`}></i>
            </button>
            <button
              type="button"
              onClick={onClose}
              title="বন্ধ করুন"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#7f91a4',
                fontSize: '18px',
                cursor: 'pointer',
                padding: '6px'
              }}
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        {/* Tab Switcher */}
        <div
          style={{
            display: 'flex',
            padding: '10px 20px',
            background: '#0d1622',
            borderBottom: '1px solid #1f3349',
            gap: '12px'
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            style={{
              flex: 1,
              padding: '8px 14px',
              borderRadius: '8px',
              border: activeTab === 'feed' ? '1px solid #2aacc8' : '1px solid transparent',
              background: activeTab === 'feed' ? 'rgba(42, 172, 200, 0.15)' : 'transparent',
              color: activeTab === 'feed' ? '#2aacc8' : '#7f91a4',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            <i className="fa-solid fa-tower-broadcast"></i>
            <span>লাইভ ফিড ({updates.length})</span>
          </button>

          {currentUser && (
            <button
              type="button"
              onClick={() => setActiveTab('create')}
              style={{
                flex: 1,
                padding: '8px 14px',
                borderRadius: '8px',
                border: activeTab === 'create' ? '1px solid #ef5350' : '1px solid transparent',
                background: activeTab === 'create' ? 'rgba(239, 83, 80, 0.18)' : 'transparent',
                color: activeTab === 'create' ? '#ef5350' : '#7f91a4',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <i className="fa-solid fa-plus-circle"></i>
              <span>নতুন আপডেট প্রকাশ করুন</span>
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          {activeTab === 'create' ? (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', color: '#c5d1de', marginBottom: '6px', fontWeight: 600 }}>
                  শিরোনাম (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: জরুরি ব্রিফিং / লাইভ স্কোর / ব্রেকিং নিউজ"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    backgroundColor: '#0d1622',
                    border: '1px solid #1f3349',
                    borderRadius: '8px',
                    color: '#fff',
                    fontSize: '14px',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', color: '#c5d1de', marginBottom: '6px', fontWeight: 600 }}>
                  লাইভ আপডেট টেক্সট / বিবরণ *
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="লাইভ আপডেটের বিস্তারিত বিবরণ এখানে লিখুন..."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    backgroundColor: '#0d1622',
                    border: '1px solid #1f3349',
                    borderRadius: '8px',
                    color: '#fff',
                    fontSize: '14px',
                    outline: 'none',
                    resize: 'vertical',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', color: '#c5d1de', marginBottom: '6px', fontWeight: 600 }}>
                  <i className="fa-brands fa-youtube" style={{ color: '#ef5350', marginRight: '6px' }}></i>
                  YouTube ভিডিও / লাইভ স্ট্রিম লিঙ্ক (ঐচ্ছিক)
                </label>
                <input
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=... অথবা https://youtu.be/..."
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    backgroundColor: '#0d1622',
                    border: '1px solid #1f3349',
                    borderRadius: '8px',
                    color: '#fff',
                    fontSize: '14px',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                <small style={{ display: 'block', marginTop: '4px', color: '#7f91a4', fontSize: '11px' }}>
                  যেকোনো YouTube ভিডিও বা সরাসরি লাইভ স্ট্রিমের লিঙ্ক এখানে পেস্ট করলে সরাসরি ভিডিও প্লেয়ার দেখা যাবে।
                </small>
              </div>

              {/* YouTube Live Preview Box */}
              {currentYtId && (
                <div
                  style={{
                    padding: '12px',
                    backgroundColor: '#09101a',
                    border: '1px solid rgba(239, 83, 80, 0.4)',
                    borderRadius: '10px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: '#ef5350', fontSize: '12px', fontWeight: 700 }}>
                    <i className="fa-solid fa-eye"></i> YouTube প্রিভিউ
                  </div>
                  <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, overflow: 'hidden', borderRadius: '8px' }}>
                    <iframe
                      src={`https://www.youtube.com/embed/${currentYtId}`}
                      title="YouTube Preview"
                      frameBorder="0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none' }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="checkbox"
                  id="live-pinned"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: '#ef5350', cursor: 'pointer' }}
                />
                <label htmlFor="live-pinned" style={{ fontSize: '13px', color: '#c5d1de', cursor: 'pointer' }}>
                  এই লাইভ আপডেটটি শীর্ষে পিন (Pin to Top) করে রাখুন
                </label>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    flex: 1,
                    padding: '12px 20px',
                    backgroundColor: '#ef5350',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 4px 14px rgba(239, 83, 80, 0.4)'
                  }}
                >
                  {submitting ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>প্রকাশিত হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-paper-plane"></i>
                      <span>লাইভ আপডেট প্রকাশ করুন</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('feed')}
                  style={{
                    padding: '12px 18px',
                    backgroundColor: 'transparent',
                    border: '1px solid #1f3349',
                    borderRadius: '8px',
                    color: '#c5d1de',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: 'pointer'
                  }}
                >
                  বাতিল
                </button>
              </div>
            </form>
          ) : (
            <div>
              {loading && updates.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 0', color: '#7f91a4' }}>
                  <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '28px', color: '#2aacc8', marginBottom: '12px' }}></i>
                  <p>লাইভ আপডেট লোড হচ্ছে...</p>
                </div>
              ) : updates.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '50px 20px', color: '#7f91a4' }}>
                  <div
                    style={{
                      width: '64px',
                      height: '64px',
                      borderRadius: '50%',
                      background: 'rgba(239, 83, 80, 0.1)',
                      color: '#ef5350',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '26px',
                      marginBottom: '16px'
                    }}
                  >
                    <i className="fa-solid fa-tower-broadcast"></i>
                  </div>
                  <h4 style={{ color: '#fff', fontSize: '16px', margin: '0 0 6px 0' }}>কোনো লাইভ আপডেট নেই</h4>
                  <p style={{ fontSize: '13px', margin: '0 0 16px 0' }}>এই মুহূর্তে কোনো সক্রিয় লাইভ আপডেট বা সম্প্রচার নেই।</p>
                  {currentUser && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('create')}
                      style={{
                        padding: '10px 18px',
                        background: '#ef5350',
                        color: '#fff',
                        border: 'none',
                        borderRadius: '8px',
                        fontWeight: 600,
                        fontSize: '13px',
                        cursor: 'pointer'
                      }}
                    >
                      প্রথম লাইভ আপডেট দিন
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {updates.map((item) => {
                    const ytId = item.youtubeId || extractYouTubeId(item.youtubeUrl || '');
                    const isAuthorOrAdmin = currentUser && (
                      currentUser.role === 'admin' ||
                      currentUser.role === 'super_admin' ||
                      (item.authorId && String(item.authorId) === String(currentUser.id))
                    );

                    return (
                      <div
                        key={item.id}
                        style={{
                          backgroundColor: '#0d1622',
                          border: item.pinned ? '1px solid rgba(239, 83, 80, 0.5)' : '1px solid #1f3349',
                          borderRadius: '12px',
                          padding: '16px',
                          boxShadow: item.pinned ? '0 4px 14px rgba(239, 83, 80, 0.1)' : 'none',
                          position: 'relative'
                        }}
                      >
                        {/* Header Row: Author + Date + Badges */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            {/* Author Avatar */}
                            <div
                              style={{
                                width: '36px',
                                height: '36px',
                                borderRadius: '50%',
                                backgroundColor: '#1f3349',
                                overflow: 'hidden',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                border: '1.5px solid rgba(42, 172, 200, 0.4)'
                              }}
                            >
                              {item.authorAvatar ? (
                                <img
                                  src={item.authorAvatar}
                                  alt=""
                                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                />
                              ) : (
                                <span style={{ color: '#2aacc8', fontWeight: 700, fontSize: '14px' }}>
                                  {(item.authorName || 'U').charAt(0).toUpperCase()}
                                </span>
                              )}
                            </div>

                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontWeight: 600, fontSize: '13px', color: '#fff' }}>
                                  {item.authorName}
                                </span>
                                {item.pinned && (
                                  <span
                                    style={{
                                      fontSize: '10px',
                                      background: 'rgba(239, 83, 80, 0.2)',
                                      color: '#ef5350',
                                      padding: '2px 6px',
                                      borderRadius: '4px',
                                      fontWeight: 700
                                    }}
                                  >
                                    <i className="fa-solid fa-thumbtack"></i> পিন করা
                                  </span>
                                )}
                              </div>
                              <span style={{ fontSize: '11px', color: '#7f91a4' }}>
                                <i className="fa-regular fa-clock" style={{ marginRight: '4px' }}></i>
                                {formatBanglaDate(item.createdAt)}
                              </span>
                            </div>
                          </div>

                          {isAuthorOrAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDelete(item.id)}
                              title="মুছে ফেলুন"
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#7f91a4',
                                fontSize: '14px',
                                cursor: 'pointer',
                                padding: '4px 8px'
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.color = '#ef5350')}
                              onMouseLeave={(e) => (e.currentTarget.style.color = '#7f91a4')}
                            >
                              <i className="fa-regular fa-trash-can"></i>
                            </button>
                          )}
                        </div>

                        {/* Title if present */}
                        {item.title && (
                          <h4 style={{ margin: '0 0 8px 0', fontSize: '15px', color: '#fff', fontWeight: 700 }}>
                            {item.title}
                          </h4>
                        )}

                        {/* Text Content */}
                        <p style={{ margin: 0, fontSize: '14px', color: '#c5d1de', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                          {item.content}
                        </p>

                        {/* YouTube Player Embed */}
                        {ytId && (
                          <div style={{ marginTop: '14px' }}>
                            <div
                              style={{
                                position: 'relative',
                                paddingBottom: '56.25%',
                                height: 0,
                                overflow: 'hidden',
                                borderRadius: '8px',
                                backgroundColor: '#000',
                                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.4)'
                              }}
                            >
                              <iframe
                                src={`https://www.youtube.com/embed/${ytId}`}
                                title={item.title || 'YouTube Live Video'}
                                frameBorder="0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 'none' }}
                              />
                            </div>
                            {item.youtubeUrl && (
                              <a
                                href={item.youtubeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  marginTop: '6px',
                                  fontSize: '11px',
                                  color: '#ef5350',
                                  textDecoration: 'none'
                                }}
                              >
                                <i className="fa-brands fa-youtube"></i> YouTube-এ দেখুন <i className="fa-solid fa-arrow-up-right-from-square" style={{ fontSize: '9px' }}></i>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
