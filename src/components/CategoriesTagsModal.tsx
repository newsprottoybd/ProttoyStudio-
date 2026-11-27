import React, { useState, useEffect } from 'react';
import { apiRequest } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface CategoriesTagsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCategoriesUpdated: () => void;
}

export const CategoriesTagsModal: React.FC<CategoriesTagsModalProps> = ({
  isOpen,
  onClose,
  onCategoriesUpdated
}) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<'categories' | 'tags'>('categories');
  const [categories, setCategories] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  const [newCatInput, setNewCatInput] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [savingTag, setSavingTag] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [catRes, tagRes] = await Promise.all([
        apiRequest<{ success: boolean; categories: string[] }>('/api/categories'),
        apiRequest<{ success: boolean; tags: string[] }>('/api/tags')
      ]);

      if (catRes.ok && catRes.data?.categories) {
        setCategories(catRes.data.categories);
      }
      if (tagRes.ok && tagRes.data?.tags) {
        setTags(tagRes.data.tags);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCatInput.trim();
    if (!name) {
      showToast('ক্যাটাগরির নাম লিখুন', true);
      return;
    }

    setSavingCat(true);
    try {
      const res = await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name })
      });

      if (res.ok && res.data?.success) {
        showToast('নতুন ক্যাটাগরি সফলভাবে সংরক্ষিত হয়েছে!');
        setNewCatInput('');
        await loadData();
        onCategoriesUpdated();
      } else {
        showToast(res.data?.message || res.error || 'ক্যাটাগরি সংরক্ষণ ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'ক্যাটাগরি সংরক্ষণে সমস্যা হয়েছে', true);
    } finally {
      setSavingCat(false);
    }
  };

  const handleEditCategory = async (oldName: string) => {
    const newName = window.prompt(`"${oldName}" এর নতুন নাম লিখুন:`, oldName);
    if (!newName || !newName.trim() || newName.trim() === oldName) return;

    try {
      const res = await apiRequest(`/api/categories/${encodeURIComponent(oldName)}`, {
        method: 'PUT',
        body: JSON.stringify({ newName: newName.trim() })
      });

      if (res.ok && res.data?.success) {
        showToast('ক্যাটাগরি সফলভাবে আপডেট করা হয়েছে');
        await loadData();
        onCategoriesUpdated();
      } else {
        showToast(res.data?.message || res.error || 'আপডেট ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'আপডেট করতে সমস্যা হয়েছে', true);
    }
  };

  const handleDeleteCategory = async (catName: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিতভাবে "${catName}" ক্যাটাগরি মুছে ফেলতে চান?`)) return;

    try {
      const res = await apiRequest(`/api/categories/${encodeURIComponent(catName)}`, {
        method: 'DELETE'
      });

      if (res.ok && res.data?.success) {
        showToast('ক্যাটাগরি সফলভাবে মুছে ফেলা হয়েছে');
        await loadData();
        onCategoriesUpdated();
      } else {
        showToast(res.data?.message || res.error || 'ক্যাটাগরি মুছতে ব্যর্থ হয়েছে', true);
      }
    } catch (err: any) {
      showToast(err.message || 'মুছতে সমস্যা হয়েছে', true);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTagInput.trim().replace(/^#+/, '');
    if (!name) {
      showToast('ট্যাগের নাম লিখুন', true);
      return;
    }

    setSavingTag(true);
    try {
      const res = await apiRequest('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ name })
      });

      if (res.ok && res.data?.success) {
        showToast('নতুন ট্যাগ সফলভাবে সংরক্ষিত হয়েছে!');
        setNewTagInput('');
        await loadData();
      } else {
        showToast(res.data?.message || res.error || 'ট্যাগ সংরক্ষণ ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'ট্যাগ সংরক্ষণে সমস্যা হয়েছে', true);
    } finally {
      setSavingTag(false);
    }
  };

  const handleEditTag = async (oldName: string) => {
    const newName = window.prompt(`"${oldName}" ট্যাগের নতুন নাম লিখুন:`, oldName);
    if (!newName || !newName.trim() || newName.trim() === oldName) return;

    try {
      const res = await apiRequest(`/api/tags/${encodeURIComponent(oldName)}`, {
        method: 'PUT',
        body: JSON.stringify({ newName: newName.trim() })
      });

      if (res.ok && res.data?.success) {
        showToast('ট্যাগ সফলভাবে আপডেট করা হয়েছে');
        await loadData();
      } else {
        showToast(res.data?.message || res.error || 'আপডেট ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'আপডেট করতে সমস্যা হয়েছে', true);
    }
  };

  const handleDeleteTag = async (tagName: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিতভাবে "${tagName}" ট্যাগ মুছে ফেলতে চান?`)) return;

    try {
      const res = await apiRequest(`/api/tags/${encodeURIComponent(tagName)}`, {
        method: 'DELETE'
      });

      if (res.ok && res.data?.success) {
        showToast('ট্যাগ সফলভাবে মুছে ফেলা হয়েছে');
        await loadData();
      } else {
        showToast(res.data?.message || res.error || 'ট্যাগ মুছতে ব্যর্থ হয়েছে', true);
      }
    } catch (err: any) {
      showToast(err.message || 'মুছতে সমস্যা হয়েছে', true);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-tags" style={{ color: '#2aacc8' }}></i>
            <span>ক্যাটাগরি ও ট্যাগ ব্যবস্থাপনা</span>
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
          {/* Tab Switcher */}
          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            <button
              type="button"
              className={`btn-modal ${activeTab === 'categories' ? 'primary' : 'secondary'}`}
              style={{ flex: 1, padding: '8px 12px', fontSize: '13px' }}
              onClick={() => setActiveTab('categories')}
            >
              <i className="fa-solid fa-folder"></i> ক্যাটাগরি তালিকা ({categories.length})
            </button>
            <button
              type="button"
              className={`btn-modal ${activeTab === 'tags' ? 'primary' : 'secondary'}`}
              style={{ flex: 1, padding: '8px 12px', fontSize: '13px' }}
              onClick={() => setActiveTab('tags')}
            >
              <i className="fa-solid fa-hashtag"></i> ট্যাগ তালিকা ({tags.length})
            </button>
          </div>

          {/* Category Panel */}
          {activeTab === 'categories' && (
            <div>
              <div style={{ fontSize: '12px', color: '#7f91a4', marginBottom: '12px' }}>
                <i className="fa-solid fa-circle-info" style={{ color: '#2aacc8' }}></i>{' '}
                নতুন ক্যাটাগরি যোগ করুন অথবা বিদ্যমান ক্যাটাগরি সম্পাদনা বা ডিলিট করুন।
              </div>

              {/* Add Category Form */}
              <form onSubmit={handleAddCategory} style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="নতুন ক্যাটাগরির নাম লিখুন..."
                  style={{ flex: 1 }}
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-modal primary"
                  disabled={savingCat}
                  style={{ whiteSpace: 'nowrap', padding: '8px 16px' }}
                >
                  <i className={`fa-solid ${savingCat ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> যোগ করুন
                </button>
              </form>

              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '4px' }}>
                {loading ? (
                  <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px' }}>
                    <i className="fa-solid fa-spinner fa-spin"></i> লোড হচ্ছে...
                  </div>
                ) : categories.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px' }}>
                    কোনো ক্যাটাগরি পাওয়া যায়নি
                  </div>
                ) : (
                  categories.map((cat) => (
                    <div
                      key={cat}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: '#1b2432',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        border: '1px solid #283548'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <i className="fa-solid fa-folder" style={{ color: '#2aacc8' }}></i>
                        <span style={{ fontWeight: 600, color: '#fff', fontSize: '14px' }}>{cat}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => handleEditCategory(cat)}
                          style={{
                            background: '#223247',
                            color: '#2aacc8',
                            border: 'none',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '12px'
                          }}
                          title="সম্পাদনা"
                        >
                          <i className="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat)}
                          style={{
                            background: '#223247',
                            color: '#ef5350',
                            border: 'none',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '12px'
                          }}
                          title="মুছে ফেলুন"
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Tag Panel */}
          {activeTab === 'tags' && (
            <div>
              <div style={{ fontSize: '12px', color: '#7f91a4', marginBottom: '12px' }}>
                <i className="fa-solid fa-circle-info" style={{ color: '#2aacc8' }}></i>{' '}
                নতুন ট্যাগ যোগ করুন অথবা বিদ্যমান ট্যাগ সম্পাদনা বা ডিলিট করুন।
              </div>

              {/* Add Tag Form */}
              <form onSubmit={handleAddTag} style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                <input
                  type="text"
                  className="modal-input"
                  placeholder="নতুন ট্যাগের নাম (যেমন: নির্বাচন, ঢাকা)..."
                  style={{ flex: 1 }}
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-modal primary"
                  disabled={savingTag}
                  style={{ whiteSpace: 'nowrap', padding: '8px 16px' }}
                >
                  <i className={`fa-solid ${savingTag ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> যোগ করুন
                </button>
              </form>

              <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '4px' }}>
                {loading ? (
                  <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px' }}>
                    <i className="fa-solid fa-spinner fa-spin"></i> লোড হচ্ছে...
                  </div>
                ) : tags.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#7f91a4', padding: '20px' }}>
                    কোনো ট্যাগ পাওয়া যায়নি
                  </div>
                ) : (
                  tags.map((tg) => (
                    <div
                      key={tg}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: '#1b2432',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        border: '1px solid #283548'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <i className="fa-solid fa-hashtag" style={{ color: '#2aacc8' }}></i>
                        <span style={{ fontWeight: 600, color: '#fff', fontSize: '14px' }}>{tg}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => handleEditTag(tg)}
                          style={{
                            background: '#223247',
                            color: '#2aacc8',
                            border: 'none',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '12px'
                          }}
                          title="সম্পাদনা"
                        >
                          <i className="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTag(tg)}
                          style={{
                            background: '#223247',
                            color: '#ef5350',
                            border: 'none',
                            padding: '6px 10px',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '12px'
                          }}
                          title="মুছে ফেলুন"
                        >
                          <i className="fa-solid fa-trash"></i>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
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
