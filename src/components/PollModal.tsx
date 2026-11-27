import React, { useState, useEffect } from 'react';
import type { Poll, User } from '../types.ts';
import { apiRequest, formatBanglaNumber } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';

interface PollModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'create' | 'list';
  onPollsUpdated?: () => void;
  currentUser: User | null;
}

export const PollModal: React.FC<PollModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'create',
  onPollsUpdated,
  currentUser
}) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<'create' | 'list'>(initialTab);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [loading, setLoading] = useState(false);

  // Form state
  const [editingPollId, setEditingPollId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<{ id?: string; text: string }[]>([{ text: '' }, { text: '' }]);
  const [status, setStatus] = useState<'active' | 'closed'>('active');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      loadPolls();
    }
  }, [isOpen, initialTab]);

  const loadPolls = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; polls: Poll[] }>('/api/polls');
      if (res.ok && res.data?.polls) {
        setPolls(res.data.polls);
      }
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingPollId(null);
    setQuestion('');
    setOptions([{ text: '' }, { text: '' }]);
    setStatus('active');
  };

  const handleAddOption = () => {
    setOptions(prev => [...prev, { text: '' }]);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions(prev => prev.filter((_, i) => i !== index));
  };

  const handleOptionChange = (index: number, val: string) => {
    setOptions(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], text: val };
      return copy;
    });
  };

  const handleSubmitPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) {
      showToast('পোলের প্রশ্নটি লিখুন', true);
      return;
    }

    const filteredOptions = options
      .map(o => ({ id: o.id, text: o.text.trim() }))
      .filter(o => o.text);
    if (filteredOptions.length < 2) {
      showToast('কমপক্ষে ২টি অপশন প্রদান করুন', true);
      return;
    }

    setSaving(true);
    try {
      const endpoint = editingPollId ? `/api/polls/${editingPollId}` : '/api/polls';
      const method = editingPollId ? 'PUT' : 'POST';

      const payload = {
        question: question.trim(),
        // Existing options keep their id so the server updates them instead of adding copies
        options: filteredOptions.map(o => (o.id ? { id: o.id, text: o.text } : { text: o.text })),
        status,
        privacy: 'public'
      };

      const res = await apiRequest(endpoint, {
        method,
        body: JSON.stringify(payload)
      });

      if (res.ok && res.data?.success) {
        showToast(editingPollId ? 'পোল সফলভাবে আপডেট হয়েছে!' : 'স্বতন্ত্র পোল সফলভাবে তৈরি ও প্রকাশিত হয়েছে!');
        resetForm();
        await loadPolls();
        setActiveTab('list');
        onPollsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'পোল সংরক্ষণ ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'পোল সংরক্ষণে ত্রুটি ঘটেছে', true);
    } finally {
      setSaving(false);
    }
  };

  const handleEditPoll = (poll: Poll) => {
    setEditingPollId(poll.id);
    setQuestion(poll.question);
    setStatus(poll.status);
    setOptions(poll.options.map(o => ({ id: o.id, text: o.text })));
    setActiveTab('create');
  };

  const handleToggleStatus = async (poll: Poll) => {
    const newStatus = poll.status === 'active' ? 'closed' : 'active';
    try {
      const res = await apiRequest(`/api/polls/${poll.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus })
      });

      if (res.ok) {
        showToast(newStatus === 'active' ? 'পোলে পুনরায় ভোটগ্রহণ চালু হয়েছে' : 'পোলে ভোটগ্রহণ বন্ধ করা হয়েছে');
        await loadPolls();
        onPollsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'স্ট্যাটাস পরিবর্তন ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'সমস্যা হয়েছে', true);
    }
  };

  const handleDeletePoll = async (poll: Poll) => {
    if (!window.confirm('আপনি কি নিশ্চিতভাবে এই পোলটি মুছে ফেলতে চান? এতে সংগৃহীত সকল ভোটের ফলাফলও মুছে যাবে।')) {
      return;
    }

    try {
      const res = await apiRequest(`/api/polls/${poll.id}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('পোল সফলভাবে মুছে ফেলা হয়েছে');
        await loadPolls();
        onPollsUpdated?.();
      } else {
        showToast(res.data?.message || res.error || 'পোল ডিলিট ব্যর্থ', true);
      }
    } catch (err: any) {
      showToast(err.message || 'সমস্যা হয়েছে', true);
    }
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-content poll-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="poll-header-row">
          <h3 className="poll-title">
            <i className="fa-solid fa-chart-simple" style={{ color: '#2aacc8' }}></i>
            <span>{editingPollId ? 'পোল সম্পাদনা' : 'স্বতন্ত্র পোল তৈরি ও পরিচালনা'}</span>
          </h3>
          <button
            type="button"
            className="poll-close-btn"
            onClick={onClose}
            title="বন্ধ করুন"
            aria-label="Close"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="poll-nav-tabs">
          <button
            type="button"
            className={`poll-tab-btn ${activeTab === 'create' ? 'active' : ''}`}
            onClick={() => setActiveTab('create')}
          >
            <i className="fa-solid fa-plus-circle"></i>
            <span>{editingPollId ? 'পোল সম্পাদন' : 'নতুন পোল তৈরি'}</span>
          </button>
          <button
            type="button"
            className={`poll-tab-btn ${activeTab === 'list' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('list');
              loadPolls();
            }}
          >
            <i className="fa-solid fa-list-check"></i>
            <span>পোল তালিকা ও ফলাফল</span>
            <span className="poll-tab-badge">{polls.length}</span>
          </button>
        </div>

        <div className="poll-modal-body">
          {activeTab === 'create' ? (
            <form onSubmit={handleSubmitPoll}>
              <label style={{ fontSize: '12px', color: '#7f91a4', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                পোলের প্রশ্ন (Question)*
              </label>
              <input
                type="text"
                className="poll-input"
                placeholder="যেমন: আপনার মতে দেশের সার্বিক অর্থনৈতিক গতি কেমন?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                required
              />

              <label style={{ fontSize: '12px', color: '#7f91a4', fontWeight: 600, display: 'block', margin: '8px 0 6px 0' }}>
                ভোটের অপশনসমূহ (কমপক্ষে ২টি)*
              </label>

              <div id="poll-options-container">
                {options.map((opt, idx) => (
                  <div key={idx} className="poll-option-row">
                    <input
                      type="text"
                      className="poll-input poll-option-input"
                      placeholder={`অপশন ${idx + 1}`}
                      value={opt.text}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      required={idx < 2}
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        className="poll-del-opt-btn"
                        onClick={() => handleRemoveOption(idx)}
                        title="অপশনটি বাদ দিন"
                      >
                        <i className="fa-solid fa-xmark"></i>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="button"
                className="add-option-btn"
                onClick={handleAddOption}
              >
                <i className="fa-solid fa-plus"></i> আরও অপশন যোগ করুন
              </button>

              <div className="poll-status-group">
                <label htmlFor="poll-status-select">
                  <i className="fa-solid fa-signal"></i> ভোটগ্রহণের স্থিতি:
                </label>
                <select
                  id="poll-status-select"
                  className="poll-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as any)}
                >
                  <option value="active">সক্রিয় (Active) - ভোট গ্রহণ চলবে</option>
                  <option value="closed">বন্ধ (Closed) - শুধুমাত্র ফলাফল দেখাবে</option>
                </select>
              </div>

              <div className="poll-actions">
                {editingPollId && (
                  <button
                    type="button"
                    className="poll-btn cancel"
                    onClick={resetForm}
                  >
                    নতুন তৈরি মোড
                  </button>
                )}
                <button
                  type="button"
                  className="poll-btn cancel"
                  onClick={onClose}
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="poll-btn create"
                  disabled={saving}
                >
                  <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}></i>
                  <span>{editingPollId ? 'পোল আপডেট করুন' : 'পোল প্রকাশ করুন'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div>
              {loading ? (
                <div style={{ textAlign: 'center', color: '#7f91a4', padding: '24px' }}>
                  <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '20px', color: '#2aacc8' }}></i>
                  <p style={{ marginTop: '8px', fontSize: '12px' }}>পোল তালিকা লোড হচ্ছে...</p>
                </div>
              ) : polls.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#7f91a4', padding: '24px' }}>
                  কোনো পোল পাওয়া যায়নি।
                </div>
              ) : (
                polls.map((poll) => {
                  const isActive = poll.status === 'active';
                  const totalVotes = poll.totalVotes || 0;
                  return (
                    <div key={poll.id} className="poll-item-card">
                      <div className="poll-item-header">
                        <h4 className="poll-item-question">
                          <i className="fa-solid fa-chart-pie" style={{ color: '#2aacc8', fontSize: '12px', marginRight: '6px' }}></i>
                          {poll.question}
                        </h4>
                        <span className={`poll-badge-chip ${isActive ? 'active' : 'closed'}`}>
                          <i className={`fa-solid ${isActive ? 'fa-circle-dot' : 'fa-lock'}`}></i>{' '}
                          {isActive ? 'সক্রিয় (Active)' : 'বন্ধ (Closed)'}
                        </span>
                      </div>

                      <div className="poll-item-meta">
                        <span>
                          <i className="fa-solid fa-users"></i> মোট ভোট: <strong>{totalVotes}</strong>
                        </span>
                        {poll.creatorName && (
                          <span>
                            <i className="fa-solid fa-user"></i> {poll.creatorName}
                          </span>
                        )}
                      </div>

                      <div className="poll-results-preview">
                        {poll.options.map((opt) => {
                          const votes = opt.votes || 0;
                          const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                          return (
                            <div key={opt.id} className="poll-result-bar-wrap">
                              <div className="poll-result-fill" style={{ width: `${pct}%` }} />
                              <div className="poll-result-text">
                                <span>{opt.text}</span>
                                <strong>
                                  {votes} ভোট ({pct}%)
                                </strong>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="poll-item-actions">
                        <button
                          type="button"
                          className="poll-action-btn edit"
                          onClick={() => handleEditPoll(poll)}
                        >
                          <i className="fa-solid fa-pen"></i> সম্পাদনা
                        </button>
                        <button
                          type="button"
                          className="poll-action-btn toggle"
                          onClick={() => handleToggleStatus(poll)}
                        >
                          <i className={`fa-solid ${isActive ? 'fa-lock' : 'fa-lock-open'}`}></i>{' '}
                          {isActive ? 'ভোটগ্রহণ বন্ধ করুন' : 'ভোটগ্রহণ চালু করুন'}
                        </button>
                        <button
                          type="button"
                          className="poll-action-btn delete"
                          onClick={() => handleDeletePoll(poll)}
                        >
                          <i className="fa-solid fa-trash-can"></i> ডিলিট
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
