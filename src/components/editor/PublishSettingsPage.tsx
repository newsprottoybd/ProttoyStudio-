import React, { useState, useEffect } from 'react';
import type { User, PostLocation } from '../../types.ts';
import { BD_LOCATIONS } from '../../data/bangladesh-locations.ts';
import { apiRequest, formatBanglaNumber } from '../../services/api.ts';
import { useToast } from '../../context/ToastContext.tsx';
import { buildPermalink, generatePostId, extractFirstContentImage } from '../../utils/shareUtils.ts';

interface PublishSettingsPageProps {
  articleData: {
    title: string;
    content: string;
    category: string;
    channel: string;
    privacy?: 'public' | 'private' | 'draft';
    publishedAs?: 'profile' | 'website';
    tags?: string[];
    location?: any;
  };
  editingPostId: string | null;
  currentUser: User | null;
  onBackToEditor: (updatedData?: any) => void;
  onPublishSuccess: () => void;
}

export const PublishSettingsPage: React.FC<PublishSettingsPageProps> = ({
  articleData,
  editingPostId,
  currentUser,
  onBackToEditor,
  onPublishSuccess
}) => {
  const { showToast } = useToast();

  const [privacy, setPrivacy] = useState<'public' | 'private' | 'draft'>(articleData.privacy || 'public');
  const [publishedAs, setPublishedAs] = useState<'profile' | 'website'>(articleData.publishedAs || 'website');

  // Location fields
  const [division, setDivision] = useState(articleData.location?.division || '');
  const [district, setDistrict] = useState(articleData.location?.district || '');
  const [upazila, setUpazila] = useState(articleData.location?.upazila || '');
  const [detailArea, setDetailArea] = useState(articleData.location?.detail || '');

  // Tags
  const [tags, setTags] = useState<string[]>(
    Array.isArray(articleData.tags) && articleData.tags.length > 0 ? articleData.tags : ['বাংলাদেশ', 'ব্রেকিং']
  );
  const [tagInput, setTagInput] = useState('');

  // Accordion drawer states: which section is currently expanded to show all options
  const [openSection, setOpenSection] = useState<'privacy' | 'identity' | 'location' | 'tags' | null>(null);

  const toggleSection = (section: 'privacy' | 'identity' | 'location' | 'tags') => {
    setOpenSection(prev => (prev === section ? null : section));
  };

  // If editing an existing post and fields were not pre-passed, fetch them
  useEffect(() => {
    if (editingPostId && (!articleData.tags || !articleData.location)) {
      apiRequest<{ success: boolean; post: any }>(`/api/posts/${editingPostId}`).then(res => {
        if (res.ok && res.data?.post) {
          const p = res.data.post;
          if (p.privacy) setPrivacy(p.privacy);
          if (p.publishedAs) setPublishedAs(p.publishedAs);
          if (Array.isArray(p.tags) && p.tags.length > 0) setTags(p.tags);
          if (p.location) {
            if (p.location.division) setDivision(p.location.division);
            if (p.location.district) setDistrict(p.location.district);
            if (p.location.upazila) setUpazila(p.location.upazila);
            if (p.location.detail) setDetailArea(p.location.detail);
          }
        }
      });
    }
  }, [editingPostId]);

  const [saving, setSaving] = useState(false);

  // One stable id per new article: clean sequential 7-digit numeric ID (e.g. 7531246)
  const [newPostId, setNewPostId] = useState(() => generatePostId());

  useEffect(() => {
    if (!editingPostId) {
      apiRequest<{ success: boolean; nextId?: string }>('/api/posts/next-id').then(res => {
        if (res.ok && res.data?.nextId) {
          setNewPostId(res.data.nextId);
        }
      }).catch(() => {});
    }
  }, [editingPostId]);

  const popularSuggestedTags = [
    'ব্রেকিং', 'রাজনীতি', 'বাংলাদেশ', 'জাতীয়', 'আন্তর্জাতিক',
    'খেলাধুলা', 'বাণিজ্য', 'প্রযুক্তি', 'শিক্ষা', 'বিনোদন',
    'স্বাস্থ্য', 'মতামত', 'ঢাকা', 'চট্টগ্রাম', 'সিলেট', 'অর্থনীতি', 'আবহাওয়া'
  ];

  // Stats
  const plainText = (articleData.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const wordCount = (articleData.title + ' ' + plainText).split(/\s+/).filter(Boolean).length;
  const charCount = (articleData.title + ' ' + plainText).length;

  const isModerator = currentUser?.role === 'moderator';
  const [existingTags, setExistingTags] = useState<string[]>([]);

  useEffect(() => {
    if (!isModerator) return;
    apiRequest<{ success: boolean; tags: string[] }>('/api/tags').then(res => {
      if (res.ok && Array.isArray(res.data?.tags)) setExistingTags(res.data.tags);
    });
  }, [isModerator]);

  const handleAddTag = (tagStr: string) => {
    let clean = tagStr.trim().replace(/^#+/, '');
    if (!clean) return;
    if (isModerator) {
      const match = existingTags.find(t => t.toLowerCase() === clean.toLowerCase());
      if (!match) {
        showToast('শুধুমাত্র বিদ্যমান ট্যাগ ব্যবহার করা যাবে', true);
        return;
      }
      clean = match;
    }
    if (!tags.includes(clean)) {
      setTags(prev => [...prev, clean]);
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(prev => prev.filter(t => t !== tagToRemove));
  };

  const handleClearLocation = () => {
    setDivision('');
    setDistrict('');
    setUpazila('');
    setDetailArea('');
    showToast('লোকেশন মুছে ফেলা হয়েছে');
  };

  // Return to editor while keeping ALL changes and inputs 100% intact
  const handleBackToEditor = () => {
    let locationPayload: PostLocation | null = null;
    if (division || detailArea || district || upazila) {
      locationPayload = {
        division,
        district,
        upazila,
        detail: detailArea
      };
    }
    onBackToEditor({
      title: articleData.title,
      content: articleData.content,
      category: articleData.category,
      channel: articleData.channel,
      privacy,
      publishedAs,
      tags,
      location: locationPayload
    });
  };

  // Submit & Publish to D1 Database
  const handleConfirmPublish = async () => {
    setSaving(true);
    try {
      let locationPayload: PostLocation | null = null;
      if (division || detailArea) {
        locationPayload = {
          division,
          district,
          upazila,
          detail: detailArea
        };
      }

      const payload = {
        ...(editingPostId ? {} : { id: newPostId, numericId: newPostId }),
        title: articleData.title,
        content: articleData.content,
        imageUrl: extractFirstContentImage(articleData.content),
        category: articleData.category,
        channel: articleData.channel,
        privacy,
        publishedAs,
        published: privacy === 'public',
        tags,
        location: locationPayload
      };

      const endpoint = editingPostId ? `/api/posts/${editingPostId}` : '/api/posts';
      const method = editingPostId ? 'PUT' : 'POST';

      const res = await apiRequest(endpoint, {
        method,
        body: JSON.stringify(payload)
      });

      if (res.ok && res.data?.success) {
        try {
          localStorage.removeItem('prottoy_editor_autosaved_draft');
        } catch {}
        const privNames = { public: 'Public (উন্মুক্ত)', private: 'Private (ব্যক্তিগত)', draft: 'Drafts (খসড়া)' };
        showToast(
          editingPostId
            ? `নিউজ সফলভাবে "${privNames[privacy]}" হিসেবে আপডেট হয়েছে!`
            : `নিউজ সফলভাবে "${privNames[privacy]}" মোডে পোস্ট হয়েছে!`
        );
        onPublishSuccess();
      } else {
        showToast(res.data?.message || res.error || 'নিউজ প্রকাশে সমস্যা হয়েছে', true);
      }
    } catch (err: any) {
      showToast(err.message || 'পোস্ট ব্যর্থ হয়েছে', true);
    } finally {
      setSaving(false);
    }
  };

  const districts = division && BD_LOCATIONS[division] ? Object.keys(BD_LOCATIONS[division]) : [];
  const upazilas = division && district && BD_LOCATIONS[division]?.[district] ? BD_LOCATIONS[division][district] : [];

  const locationSummaryText = [detailArea, upazila, district, division].filter(Boolean).join(', ');

  return (
    <div className="publish-settings-page">
      {/* Top Header */}
      <header className="publish-page-header">
        <div className="publish-header-left">
          <div className="publish-header-title-box">
            <h1 className="publish-page-title">
              <i className="fa-solid fa-sliders" style={{ color: '#2aacc8' }}></i> নিউজ প্রকাশনা সেটিংস
            </h1>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="publish-page-main">
        <div className="publish-settings-scroll-container">
          {/* 1. Prepared News Brief Card */}
          <div className="publish-card news-summary-card">
            <div className="card-header-row">
              <span className="card-section-label">
                <i className="fa-solid fa-file-lines" style={{ color: '#2aacc8' }}></i> প্রস্তুতকৃত নিউজ
              </span>
            </div>
            <div className="news-brief-body">
              <div className="news-brief-category">
                <i className="fa-solid fa-tag"></i> ক্যাটাগরি: <span>{articleData.category || 'সাধারণ'}</span>
              </div>
              <h2 className="news-brief-title">{articleData.title || 'শিরোনামহীন'}</h2>
              <div className="news-brief-stats">
                <span>
                  <i className="fa-solid fa-align-left"></i> <b>{formatBanglaNumber(wordCount)}</b> শব্দ
                </span>
                <span className="dot-separator">•</span>
                <span>
                  <i className="fa-solid fa-font"></i> <b>{formatBanglaNumber(charCount)}</b> অক্ষর
                </span>
                <span className="dot-separator">•</span>
                <span>
                  <i className="fa-solid fa-tv"></i> চ্যানেল: <b>{articleData.channel || 'Prottoy Studio'}</b>
                </span>
              </div>
            </div>
          </div>

          {/* 2. Publication Settings: Privacy (Only currently selected option displayed outside) */}
          <div className="publish-card">
            <div className="card-header-row">
              <span className="card-section-label">
                <i className="fa-solid fa-shield-halved" style={{ color: '#66bb6a' }}></i> প্রকাশনা স্থিতি ও গোপনীয়তা
              </span>
              <span className="card-status-hint">
                {privacy === 'public' && 'Public (উন্মুক্ত)'}
                {privacy === 'private' && 'Private (ব্যক্তিগত)'}
                {privacy === 'draft' && 'Drafts (খসড়া)'}
              </span>
            </div>

            {/* Main Display: Shows ONLY the currently selected option */}
            <div
              className={`setting-selected-card ${openSection === 'privacy' ? 'is-open' : ''}`}
              onClick={() => toggleSection('privacy')}
              title="অন্যান্য প্রকাশনা বিকল্প দেখতে ক্লিক করুন"
            >
              <div className="setting-selected-main">
                <div className={`setting-selected-icon-box ${privacy}`}>
                  {privacy === 'public' && <i className="fa-solid fa-globe"></i>}
                  {privacy === 'private' && <i className="fa-solid fa-lock"></i>}
                  {privacy === 'draft' && <i className="fa-solid fa-file-pen"></i>}
                </div>
                <div className="setting-selected-text">
                  <div className="setting-selected-title-row">
                    <span className="setting-selected-title">
                      {privacy === 'public' && 'Public (উন্মুক্ত)'}
                      {privacy === 'private' && 'Private (ব্যক্তিগত)'}
                      {privacy === 'draft' && 'Drafts (খসড়া)'}
                    </span>
                    <span className={`status-badge ${privacy === 'public' ? 'online' : privacy === 'private' ? 'pending' : 'online'}`}>
                      {privacy === 'public' && 'সরাসরি উন্মুক্ত'}
                      {privacy === 'private' && 'ফিডে গোপন'}
                      {privacy === 'draft' && 'খসড়া সংরক্ষিত'}
                    </span>
                  </div>
                  <span className="setting-selected-desc">
                    {privacy === 'public' && 'সকল সাধারণ পাঠক ও ভিজিটরের জন্য হোম ফিডে সরাসরি প্রকাশিত হবে।'}
                    {privacy === 'private' && 'শুধুমাত্র আপনি ও অনুমোদিত অ্যাডমিনরা দেখতে পাবেন, হোম ফিডে গোপন থাকবে।'}
                    {privacy === 'draft' && 'খসড়া হিসেবে সংরক্ষিত থাকবে, পরবর্তীতে যেকোনো সময় প্রকাশ করা যাবে।'}
                  </span>
                </div>
              </div>
              <div className="setting-toggle-btn">
                <span>{openSection === 'privacy' ? 'লুকান' : 'পরিবর্তন করুন'}</span>
                <i className={`fa-solid ${openSection === 'privacy' ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
              </div>
            </div>

            {/* Collapsible Drawer: All options revealed only when expanded */}
            {openSection === 'privacy' && (
              <div className="setting-drawer-container">
                <div className="setting-drawer-header-row">
                  <span className="setting-drawer-tip">
                    <i className="fa-solid fa-hand-pointer"></i> যেকোনো অপশনে ক্লিক করে সেটিংস পরিবর্তন করুন:
                  </span>
                  <button
                    type="button"
                    className="btn-drawer-done"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenSection(null);
                    }}
                  >
                    <i className="fa-solid fa-check"></i> সম্পন্ন
                  </button>
                </div>
                <div className="publication-options-grid">
                  <div
                    className={`pub-option-card ${privacy === 'public' ? 'active' : ''}`}
                    onClick={() => {
                      setPrivacy('public');
                      showToast('প্রকাশনা স্থিতি সেট করা হয়েছে: Public (উন্মুক্ত)');
                    }}
                  >
                    <div className="pub-option-radio">
                      <i className={`fa-solid ${privacy === 'public' ? 'fa-circle-check' : 'fa-regular fa-circle'}`}></i>
                    </div>
                    <div className="pub-option-content">
                      <div className="pub-option-head">
                        <i className="fa-solid fa-globe icon-public" style={{ color: '#66bb6a' }}></i>
                        <span className="pub-option-title">Public (উন্মুক্ত)</span>
                      </div>
                      <p className="pub-option-desc">সকল সাধারণ পাঠক ও ভিজিটরের জন্য হোম ফিডে সরাসরি প্রকাশিত হবে।</p>
                    </div>
                  </div>

                  <div
                    className={`pub-option-card ${privacy === 'private' ? 'active' : ''}`}
                    onClick={() => {
                      setPrivacy('private');
                      showToast('প্রকাশনা স্থিতি সেট করা হয়েছে: Private (ব্যক্তিগত)');
                    }}
                  >
                    <div className="pub-option-radio">
                      <i className={`fa-solid ${privacy === 'private' ? 'fa-circle-check' : 'fa-regular fa-circle'}`}></i>
                    </div>
                    <div className="pub-option-content">
                      <div className="pub-option-head">
                        <i className="fa-solid fa-lock icon-private" style={{ color: '#ffa726' }}></i>
                        <span className="pub-option-title">Private (ব্যক্তিগত)</span>
                      </div>
                      <p className="pub-option-desc">শুধুমাত্র আপনি ও অনুমোদিত অ্যাডমিনরা দেখতে পাবেন, হোম ফিডে গোপন থাকবে।</p>
                    </div>
                  </div>

                  <div
                    className={`pub-option-card ${privacy === 'draft' ? 'active' : ''}`}
                    onClick={() => {
                      setPrivacy('draft');
                      showToast('প্রকাশনা স্থিতি সেট করা হয়েছে: Drafts (খসড়া)');
                    }}
                  >
                    <div className="pub-option-radio">
                      <i className={`fa-solid ${privacy === 'draft' ? 'fa-circle-check' : 'fa-regular fa-circle'}`}></i>
                    </div>
                    <div className="pub-option-content">
                      <div className="pub-option-head">
                        <i className="fa-solid fa-file-pen icon-draft" style={{ color: '#2aacc8' }}></i>
                        <span className="pub-option-title">Drafts (খসড়া)</span>
                      </div>
                      <p className="pub-option-desc">খসড়া হিসেবে সংরক্ষিত থাকবে, পরবর্তীতে যেকোনো সময় প্রকাশ করা যাবে।</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Publisher Identity (Only currently selected option displayed outside) */}
          <div className="publish-card">
            <div className="card-header-row">
              <span className="card-section-label">
                <i className="fa-solid fa-user-tag" style={{ color: '#2aacc8' }}></i> প্রকাশকের পরিচিতি
              </span>
              <span className="card-status-hint">
                {publishedAs === 'website' ? 'Prottoy Studio (অফিসিয়াল)' : (currentUser?.name || 'ব্যক্তিগত প্রোফাইল')}
              </span>
            </div>

            {/* Main Display: Shows ONLY the currently selected identity */}
            <div
              className={`setting-selected-card ${openSection === 'identity' ? 'is-open' : ''}`}
              onClick={() => toggleSection('identity')}
              title="প্রকাশকের পরিচিতি পরিবর্তন করতে ক্লিক করুন"
            >
              <div className="setting-selected-main">
                {publishedAs === 'website' ? (
                  <div className="setting-selected-icon-box identity">
                    <i className="fa-solid fa-shield-halved" style={{ color: '#2aacc8' }}></i>
                  </div>
                ) : (
                  <div className="identity-avatar-box" style={{ overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {currentUser?.avatarUrl ? (
                      <img src={currentUser.avatarUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      (currentUser?.name || 'U').charAt(0).toUpperCase()
                    )}
                  </div>
                )}
                <div className="setting-selected-text">
                  <div className="setting-selected-title-row">
                    <span className="setting-selected-title">
                      {publishedAs === 'website' ? 'Prottoy Studio (অফিসিয়াল)' : (currentUser?.name || 'ব্যক্তিগত প্রোফাইল')}
                    </span>
                    <span className="status-badge online">
                      {publishedAs === 'website' ? 'অফিসিয়াল ব্র্যান্ড' : 'ব্যক্তিগত প্রোফাইল'}
                    </span>
                  </div>
                  <span className="setting-selected-desc">
                    {publishedAs === 'website'
                      ? 'অফিসিয়াল ওয়েবসাইট ও ব্র্যান্ড পরিচিতি প্রদর্শন করা হবে।'
                      : 'আপনার ব্যক্তিগত নাম ও প্রোফাইল সংবাদের লেখক হিসেবে প্রদর্শিত হবে।'}
                  </span>
                </div>
              </div>
              <div className="setting-toggle-btn">
                <span>{openSection === 'identity' ? 'লুকান' : 'পরিবর্তন করুন'}</span>
                <i className={`fa-solid ${openSection === 'identity' ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
              </div>
            </div>

            {/* Collapsible Drawer: Revealed only on click */}
            {openSection === 'identity' && (
              <div className="setting-drawer-container">
                <div className="setting-drawer-header-row">
                  <span className="setting-drawer-tip">
                    <i className="fa-solid fa-user-check"></i> প্রকাশকের পরিচিতি বেছে নিন:
                  </span>
                  <button
                    type="button"
                    className="btn-drawer-done"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenSection(null);
                    }}
                  >
                    <i className="fa-solid fa-check"></i> সম্পন্ন
                  </button>
                </div>
                <div className="pub-identity-grid">
                  <div
                    className={`identity-card-btn ${publishedAs === 'website' ? 'active' : ''}`}
                    onClick={() => {
                      setPublishedAs('website');
                      showToast('প্রকাশক নির্বাচিত: Prottoy Studio (অফিসিয়াল)');
                    }}
                  >
                    <div className="identity-avatar-box website">
                      <i className="fa-solid fa-shield-halved"></i>
                    </div>
                    <div className="identity-text-box">
                      <strong>Prottoy Studio (অফিসিয়াল)</strong>
                      <span>অফিসিয়াল ওয়েবসাইট ও ব্র্যান্ড পরিচিতি</span>
                    </div>
                    <i className={`fa-solid fa-circle-check identity-check-icon ${publishedAs !== 'website' ? 'hidden' : ''}`}></i>
                  </div>

                  <div
                    className={`identity-card-btn ${publishedAs === 'profile' ? 'active' : ''}`}
                    onClick={() => {
                      setPublishedAs('profile');
                      showToast(`প্রকাশক নির্বাচিত: ${currentUser?.name || 'ব্যক্তিগত প্রোফাইল'}`);
                    }}
                  >
                    <div className="identity-avatar-box" style={{ overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {currentUser?.avatarUrl ? (
                        <img src={currentUser.avatarUrl} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
                      ) : (
                        (currentUser?.name || 'U').charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="identity-text-box">
                      <strong>{currentUser?.name || 'ব্যক্তিগত প্রোফাইল'}</strong>
                      <span>ব্যক্তিগত প্রোফাইল ও নাম প্রদর্শিত হবে</span>
                    </div>
                    <i className={`fa-solid fa-circle-check identity-check-icon ${publishedAs !== 'profile' ? 'hidden' : ''}`}></i>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4. Location Selection (Only currently selected option displayed outside) */}
          <div className="publish-card">
            <div className="card-header-row">
              <span className="card-section-label">
                <i className="fa-solid fa-location-dot" style={{ color: '#ef5350' }}></i> লোকেশন নির্বাচন
              </span>
              {locationSummaryText && (
                <button
                  type="button"
                  className="btn-clear-location-inline"
                  onClick={handleClearLocation}
                  title="লোকেশন মুছে ফেলুন"
                >
                  <i className="fa-solid fa-xmark"></i> লোকেশন মুছুন
                </button>
              )}
            </div>

            {/* Main Display: Shows ONLY the currently selected location */}
            <div
              className={`setting-selected-card ${openSection === 'location' ? 'is-open' : ''}`}
              onClick={() => toggleSection('location')}
              title="লোকেশন নির্বাচন বা পরিবর্তন করতে ক্লিক করুন"
            >
              <div className="setting-selected-main">
                <div className="setting-selected-icon-box location">
                  <i className="fa-solid fa-location-dot"></i>
                </div>
                <div className="setting-selected-text">
                  <div className="setting-selected-title-row">
                    <span className="setting-selected-title">
                      {locationSummaryText ? `লোকেশন: ${locationSummaryText}` : 'কোনো লোকেশন নির্ধারিত নেই'}
                    </span>
                    <span className={`status-badge ${locationSummaryText ? 'online' : 'pending'}`}>
                      {locationSummaryText ? 'ভৌগোলিক এলাকা চিহ্নিত' : 'উন্মুক্ত (সারাদেশ)'}
                    </span>
                  </div>
                  <span className="setting-selected-desc">
                    {locationSummaryText
                      ? `প্রশাসনিক এলাকা: ${locationSummaryText} অনুযায়ী ফিল্টারিং সমর্থিত হবে।`
                      : 'ক্লিক করে প্রশাসনিক বিভাগ, জেলা ও উপজেলা অনুযায়ী লোকেশন সেট করুন।'}
                  </span>
                </div>
              </div>
              <div className="setting-toggle-btn">
                <span>{openSection === 'location' ? 'লুকান' : locationSummaryText ? 'পরিবর্তন করুন' : 'লোকেশন যোগ করুন'}</span>
                <i className={`fa-solid ${openSection === 'location' ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
              </div>
            </div>

            {/* Collapsible Drawer: Location Dropdowns & Fields revealed on click */}
            {openSection === 'location' && (
              <div className="setting-drawer-container">
                <div className="setting-drawer-header-row">
                  <span className="setting-drawer-tip">
                    <i className="fa-solid fa-map-location-dot"></i> বিভাগ, জেলা ও উপজেলা নির্বাচন করুন:
                  </span>
                  <button
                    type="button"
                    className="btn-drawer-done"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenSection(null);
                    }}
                  >
                    <i className="fa-solid fa-check"></i> সম্পন্ন
                  </button>
                </div>
                <div className="location-fields-grid">
                  <div className="loc-field-group">
                    <label htmlFor="pub-loc-division">
                      <i className="fa-solid fa-map"></i> ১. প্রশাসনিক বিভাগ
                    </label>
                    <select
                      id="pub-loc-division"
                      className="pub-select-input"
                      value={division}
                      onChange={(e) => {
                        setDivision(e.target.value);
                        setDistrict('');
                        setUpazila('');
                      }}
                    >
                      <option value="">-- বিভাগ বেছে নিন (ঐচ্ছিক) --</option>
                      {Object.keys(BD_LOCATIONS).map((div) => (
                        <option key={div} value={div}>
                          {div}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="loc-field-group">
                    <label htmlFor="pub-loc-district">
                      <i className="fa-solid fa-city"></i> ২. জেলা
                    </label>
                    <select
                      id="pub-loc-district"
                      className="pub-select-input"
                      value={district}
                      disabled={!division}
                      onChange={(e) => {
                        setDistrict(e.target.value);
                        setUpazila('');
                      }}
                    >
                      <option value="">-- প্রথমে বিভাগ নির্বাচন করুন --</option>
                      {districts.map((dst) => (
                        <option key={dst} value={dst}>
                          {dst}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="loc-field-group">
                    <label htmlFor="pub-loc-upazila">
                      <i className="fa-solid fa-map-pin"></i> ৩. উপজেলা / থানা
                    </label>
                    <select
                      id="pub-loc-upazila"
                      className="pub-select-input"
                      value={upazila}
                      disabled={!district}
                      onChange={(e) => setUpazila(e.target.value)}
                    >
                      <option value="">-- প্রথমে জেলা নির্বাচন করুন --</option>
                      {upazilas.map((upa) => (
                        <option key={upa} value={upa}>
                          {upa}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="loc-field-group">
                    <label htmlFor="pub-loc-detail">
                      <i className="fa-solid fa-location-arrow"></i> ৪. নির্দিষ্ট স্থান / এলাকা (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      id="pub-loc-detail"
                      className="pub-text-input"
                      placeholder="যেমন: পল্টন মোড়, সাভার বাসস্ট্যান্ড, সদর হাসপাতাল..."
                      value={detailArea}
                      onChange={(e) => setDetailArea(e.target.value)}
                    />
                  </div>
                </div>

                {locationSummaryText && (
                  <div className="selected-location-summary" style={{ marginTop: '12px' }}>
                    <i className="fa-solid fa-location-dot" style={{ color: '#ef5350' }}></i>
                    <span>বর্তমান লোকেশন: <b>{locationSummaryText}</b></span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5. Tags Management (Only currently selected tags displayed outside) */}
          <div className="publish-card">
            <div className="card-header-row">
              <span className="card-section-label">
                <i className="fa-solid fa-tags" style={{ color: '#2aacc8' }}></i> ট্যাগ নির্বাচন
              </span>
              <span className="card-status-hint">{tags.length}টি ট্যাগ যুক্ত</span>
            </div>

            {/* Main Display: Shows ONLY the currently selected tags */}
            <div
              className={`setting-selected-card ${openSection === 'tags' ? 'is-open' : ''}`}
              onClick={() => toggleSection('tags')}
              title="ট্যাগ যুক্ত বা পরিবর্তন করতে ক্লিক করুন"
            >
              <div className="setting-selected-main">
                <div className="setting-selected-icon-box tags">
                  <i className="fa-solid fa-tags"></i>
                </div>
                <div className="setting-selected-text">
                  <div className="setting-selected-title-row">
                    <span className="setting-selected-title">
                      {tags.length > 0 ? `যুক্ত ট্যাগসমূহ (${tags.length}টি)` : 'কোনো ট্যাগ নির্ধারিত নেই'}
                    </span>
                    <span className="status-badge online">{tags.length} Active</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                    {tags.length > 0 ? (
                      tags.slice(0, 6).map(t => (
                        <span key={t} className="tag-chip" style={{ fontSize: '10.5px', padding: '2px 7px' }}>
                          #{t}
                        </span>
                      ))
                    ) : (
                      <span className="setting-selected-desc">ক্লিক করে সংবাদের বিষয়ভিত্তিক ট্যাগ যুক্ত করুন।</span>
                    )}
                    {tags.length > 6 && (
                      <span style={{ fontSize: '11px', color: '#2aacc8', alignSelf: 'center' }}>
                        +{tags.length - 6} আরও
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="setting-toggle-btn">
                <span>{openSection === 'tags' ? 'লুকান' : 'ট্যাগ পরিবর্তন'}</span>
                <i className={`fa-solid ${openSection === 'tags' ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
              </div>
            </div>

            {/* Collapsible Drawer: Tag Chips Editor & Suggested Tags revealed on click */}
            {openSection === 'tags' && (
              <div className="setting-drawer-container">
                <div className="setting-drawer-header-row">
                  <span className="setting-drawer-tip">
                    <i className="fa-solid fa-tag"></i> ট্যাগ টাইপ করুন অথবা তালিকা থেকে বেছে নিন:
                  </span>
                  <button
                    type="button"
                    className="btn-drawer-done"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenSection(null);
                    }}
                  >
                    <i className="fa-solid fa-check"></i> সম্পন্ন
                  </button>
                </div>

                <div className="pub-tags-chips-wrapper">
                  <div className="pub-tags-list">
                    {tags.map((t) => (
                      <span key={t} className="tag-chip">
                        <span className="tag-chip-text">#{t}</span>
                        <button
                          type="button"
                          className="tag-chip-remove"
                          onClick={() => handleRemoveTag(t)}
                          title="ট্যাগ বাদ দিন"
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="pub-tag-input-box">
                    <input
                      type="text"
                      className="pub-tag-field"
                      placeholder={isModerator ? "+ বিদ্যমান ট্যাগ লিখে Enter চাপুন..." : "+ নতুন ট্যাগ লিখে Enter চাপুন..."}
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(tagInput);
                        }
                      }}
                      autoComplete="off"
                    />
                  </div>
                </div>

                {/* Popular Suggested Tags List */}
                <div className="pub-suggested-tags-container">
                  <span className="suggested-tags-title">
                    <i className="fa-solid fa-wand-magic-sparkles"></i> প্রস্তাবিত জনপ্রিয় ট্যাগ (ক্লিক করে চালু/বন্ধ করুন):
                  </span>
                  <div className="suggested-tags-list">
                    {popularSuggestedTags.filter(sug => !isModerator || existingTags.some(t => t.toLowerCase() === sug.toLowerCase())).map((sug) => {
                      const isAdded = tags.includes(sug);
                      return (
                        <span
                          key={sug}
                          className={`suggested-tag-pill ${isAdded ? 'active' : ''}`}
                          onClick={() => {
                            if (isAdded) handleRemoveTag(sug);
                            else handleAddTag(sug);
                          }}
                        >
                          {isAdded ? (
                            <i className="fa-solid fa-check" style={{ fontSize: '9px', marginRight: '4px' }}></i>
                          ) : (
                            '+ '
                          )}
                          #{sug}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Confirm Post Action Card */}
          <div className="publish-bottom-action-card">
            <div className="action-buttons-group">
              <button
                type="button"
                className="btn-action-cancel"
                onClick={handleBackToEditor}
              >
                <i className="fa-solid fa-arrow-left"></i> এডিটরে ফিরুন
              </button>
              <button
                type="button"
                className="btn-confirm-post"
                onClick={handleConfirmPublish}
                disabled={saving}
              >
                <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}></i>
                <span>{saving ? 'পোস্ট আপলোড হচ্ছে...' : 'কনফার্ম পোস্ট'}</span>
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
