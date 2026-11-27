import React, { useState, useEffect } from 'react';
import type { Advertisement } from '../types.ts';
import { apiRequest } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface AdvertisementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdsUpdated?: () => void;
}

export const AdvertisementModal: React.FC<AdvertisementModalProps> = ({
  isOpen,
  onClose,
  onAdsUpdated
}) => {
  const { showToast } = useToast();
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [loading, setLoading] = useState(false);

  const [title, setTitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [position, setPosition] = useState<'header' | 'sidebar' | 'in-article' | 'footer' | 'popup'>('header');
  const [saving, setSaving] = useState(false);

  const loadAds = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; advertisements: Advertisement[] }>('/api/advertisements');
      if (res.ok && res.data?.advertisements) {
        setAds(res.data.advertisements);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAds();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !imageUrl.trim()) {
      showToast('শিরোনাম ও ছবির লিংক প্রদান করুন', true);
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest('/api/advertisements', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          imageUrl: imageUrl.trim(),
          targetUrl: targetUrl.trim() || '#',
          position,
          status: 'active'
        })
      });

      if (res.ok && res.data?.success) {
        showToast('নতুন বিজ্ঞাপন সংরক্ষিত হয়েছে!');
        setTitle('');
        setImageUrl('');
        setTargetUrl('');
        await loadAds();
        onAdsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'সংরক্ষণ ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'বিজ্ঞাপন সংরক্ষণে সমস্যা হয়েছে', true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (ad: Advertisement) => {
    const newStatus = ad.status === 'active' ? 'inactive' : 'active';
    try {
      const res = await apiRequest(`/api/advertisements/${ad.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus })
      });

      if (res.ok) {
        showToast(`বিজ্ঞাপন স্ট্যাটাস ${newStatus === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে`);
        await loadAds();
        onAdsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'স্ট্যাটাস পরিবর্তন ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'সমস্যা হয়েছে', true);
    }
  };

  const handleDeleteAd = async (ad: Advertisement) => {
    if (!window.confirm(`আপনি কি "${ad.title}" বিজ্ঞাপনটি মুছে ফেলতে চান?`)) return;

    try {
      const res = await apiRequest(`/api/advertisements/${ad.id}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('বিজ্ঞাপন সফলভাবে মুছে ফেলা হয়েছে');
        await loadAds();
        onAdsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'ডিলিট ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'সমস্যা হয়েছে', true);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-rectangle-ad" style={{ color: '#ffa726' }}></i>
            <span>বিজ্ঞাপন ব্যবস্থাপনা</span>
          </h3>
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

        <div className="modal-box-body">
          <div style={{ fontSize: '12px', color: '#7f91a4', marginBottom: '14px' }}>
            <i className="fa-solid fa-circle-info" style={{ color: '#ffa726' }}></i> "advertisement" টেবিলে নতুন বিজ্ঞাপন যোগ করুন অথবা বিদ্যমান বিজ্ঞাপন সক্রিয়/নিষ্ক্রিয় বা মুছে ফেলুন।
          </div>

          {/* Create Ad Form */}
          <form
            onSubmit={handleCreateAd}
            style={{
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '10px',
              padding: '14px',
              marginBottom: '16px'
            }}
          >
            <h4 style={{ fontSize: '13px', margin: '0 0 10px 0', color: '#e0e6ed' }}>
              <i className="fa-solid fa-plus-circle" style={{ color: '#ffa726' }}></i> নতুন বিজ্ঞাপন তৈরি
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="text"
                className="modal-input"
                placeholder="বিজ্ঞাপনের শিরোনাম..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              <input
                type="url"
                className="modal-input"
                placeholder="ছবির লিংক (Image URL)..."
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                required
              />
              <div style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="url"
                  className="modal-input"
                  placeholder="ক্লিক লিংক (Target URL)..."
                  style={{ flex: 1 }}
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                />
                <select
                  className="modal-input"
                  style={{ width: '160px' }}
                  value={position}
                  onChange={(e) => setPosition(e.target.value as any)}
                >
                  <option value="header">Header Banner</option>
                  <option value="sidebar">Sidebar</option>
                  <option value="in-article">In-Article</option>
                  <option value="footer">Footer</option>
                  <option value="popup">Popup</option>
                </select>
              </div>
              <button
                type="submit"
                className="btn-modal primary"
                disabled={saving}
                style={{ alignSelf: 'flex-end', padding: '8px 18px' }}
              >
                <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}></i>{' '}
                বিজ্ঞাপন যোগ করুন
              </button>
            </div>
          </form>

          {/* Ads List */}
          <h4 style={{ fontSize: '13px', margin: '0 0 8px 0', color: '#e0e6ed' }}>
            <i className="fa-solid fa-list"></i> সংরক্ষিত বিজ্ঞাপনসমূহ ({ads.length})
          </h4>
          <div style={{ maxHeight: '300px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '4px' }}>
            {loading ? (
              <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px' }}>
                <i className="fa-solid fa-spinner fa-spin"></i> লোড হচ্ছে...
              </div>
            ) : ads.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px', fontStyle: 'italic' }}>
                কোনো বিজ্ঞাপন সংরক্ষিত নেই। উপরের ফর্ম দিয়ে নতুন বিজ্ঞাপন যোগ করুন।
              </div>
            ) : (
              ads.map((ad) => {
                const isActive = ad.status === 'active';
                return (
                  <div
                    key={ad.id}
                    style={{
                      background: '#18222d',
                      border: '1px solid #233140',
                      borderRadius: '8px',
                      padding: '12px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                      <img
                        src={ad.imageUrl}
                        alt=""
                        style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '6px', background: '#0e1621', flexShrink: 0 }}
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = 'https://placehold.co/48x48/18222d/7f91a4?text=Ad';
                        }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: '13px', color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ad.title}
                        </div>
                        <div style={{ fontSize: '11px', color: '#7f91a4', marginTop: '2px' }}>
                          <span style={{ background: 'rgba(42,172,200,0.15)', color: '#2aacc8', padding: '1px 6px', borderRadius: '4px', fontSize: '10px', textTransform: 'uppercase' }}>
                            {ad.position}
                          </span>
                          <span style={{ marginLeft: '6px' }}>
                            <i className="fa-solid fa-arrow-up-right-from-square" style={{ fontSize: '9px' }}></i>{' '}
                            <a href={ad.targetUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7f91a4', textDecoration: 'none' }}>
                              {ad.targetUrl}
                            </a>
                          </span>
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(ad)}
                        style={{
                          background: isActive ? 'rgba(102,187,106,0.15)' : 'rgba(255,167,38,0.15)',
                          color: isActive ? '#66bb6a' : '#ffa726',
                          border: `1px solid ${isActive ? 'rgba(102,187,106,0.3)' : 'rgba(255,167,38,0.3)'}`,
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                      >
                        <i className={`fa-solid ${isActive ? 'fa-check' : 'fa-pause'}`}></i> {isActive ? 'Active' : 'Inactive'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAd(ad)}
                        style={{
                          background: 'rgba(229,57,53,0.15)',
                          color: '#ef5350',
                          border: '1px solid rgba(229,57,53,0.3)',
                          borderRadius: '6px',
                          padding: '6px 10px',
                          fontSize: '11px',
                          cursor: 'pointer'
                        }}
                        title="মুছে ফেলুন"
                      >
                        <i className="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="modal-box-footer">
          <button type="button" className="btn-modal primary" onClick={onClose}>
            সম্পন্ন
          </button>
        </div>
      </div>
    </div>
  );
};
