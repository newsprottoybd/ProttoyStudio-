import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';

interface ProfileEditModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProfileEditModal: React.FC<ProfileEditModalProps> = ({ isOpen, onClose }) => {
  const { user, updateProfile, updateAvatar } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [alertMsg, setAlertMsg] = useState<{ text: string; type: 'danger' | 'success' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user && isOpen) {
      setName(user.name || '');
      setEmail(user.email || '');
      setPhone(user.phone || '');
      setAlertMsg(null);
    }
  }, [user, isOpen]);

  if (!isOpen) return null;

  const roleText = user?.role === 'super_admin' ? 'Super Admin' : (user?.role === 'moderator' ? 'মডারেটর' : 'অ্যাডমিন');
  const initial = (name || user?.name || 'A').charAt(0).toUpperCase();

  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const base64 = evt.target?.result as string;
      if (base64) {
        await updateAvatar(base64);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      setAlertMsg({ text: 'নাম এবং ইমেইল পূরণ করা আবশ্যক।', type: 'danger' });
      return;
    }

    setSaving(true);
    setAlertMsg(null);
    const success = await updateProfile(name, email, phone);
    setSaving(false);

    if (success) {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-user-pen" style={{ color: '#2aacc8' }}></i>
            <span>প্রোফাইল সম্পাদন</span>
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
          <div
            style={{
              fontSize: '12px',
              color: '#7f91a4',
              marginBottom: '16px',
              background: 'rgba(42,172,200,0.08)',
              padding: '10px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(42,172,200,0.25)'
            }}
          >
            <i className="fa-solid fa-circle-info" style={{ color: '#2aacc8' }}></i>{' '}
            আপনার নাম ও ইমেইল পরিবর্তন করলে আপনার প্রকাশিত পূর্ববর্তী নিউজগুলোতে তথ্য স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।
          </div>

          {/* Profile Photo Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              marginBottom: '18px',
              background: '#111a24',
              padding: '12px 16px',
              borderRadius: '10px',
              border: '1px solid #1a2533'
            }}
          >
            <div
              className="drawer-avatar"
              style={{ width: '54px', height: '54px', fontSize: '22px', cursor: 'pointer' }}
              onClick={() => fileInputRef.current?.click()}
              title="ছবি পরিবর্তন করুন"
            >
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
                />
              ) : (
                initial
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#fff' }}>প্রোফাইল ছবি (Avatar)</div>
              <div style={{ fontSize: '11px', color: '#7f91a4', marginTop: '2px' }}>ডিভাইস থেকে ছবি আপলোড করুন</div>
              <button
                type="button"
                className="btn-modal secondary"
                onClick={() => fileInputRef.current?.click()}
                style={{ padding: '4px 10px', fontSize: '11px', marginTop: '6px' }}
              >
                <i className="fa-solid fa-camera"></i> ছবি বেছে নিন
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarFile}
              />
            </div>
          </div>

          <form onSubmit={handleSave}>
            <div className="form-group-modal">
              <label htmlFor="edit-profile-name">
                <i className="fa-solid fa-user"></i> পুরো নাম (Full Name)*
              </label>
              <input
                id="edit-profile-name"
                type="text"
                className="modal-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="আপনার নাম লিখুন"
                required
              />
            </div>

            <div className="form-group-modal">
              <label htmlFor="edit-profile-email">
                <i className="fa-solid fa-envelope"></i> ইমেইল ঠিকানা (Email Address)*
              </label>
              <input
                id="edit-profile-email"
                type="email"
                className="modal-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@domain.com"
                required
              />
            </div>

            <div className="form-group-modal">
              <label htmlFor="edit-profile-phone">
                <i className="fa-solid fa-phone"></i> মোবাইল নম্বর (Phone Number){' '}
                <span style={{ fontSize: '11px', color: '#2aacc8', fontWeight: 'normal' }}>
                  [সম্পূর্ণ ঐচ্ছিক / Optional]
                </span>
              </label>
              <input
                id="edit-profile-phone"
                type="tel"
                className="modal-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880 17XXXXXXXX (ঐচ্ছিক)"
              />
            </div>

            <div className="form-group-modal">
              <label>
                <i className="fa-solid fa-id-badge"></i> বর্তমান ভূমিকা (Role)
              </label>
              <input
                type="text"
                className="modal-input"
                value={roleText}
                readOnly
                style={{ opacity: 0.7, cursor: 'not-allowed' }}
              />
            </div>

            {alertMsg && (
              <div
                className={`auth-alert ${alertMsg.type}`}
                style={{ marginTop: '12px', padding: '8px 12px', fontSize: '12px' }}
              >
                <i className="fa-solid fa-circle-exclamation"></i>
                <span>{alertMsg.text}</span>
              </div>
            )}
          </form>
        </div>

        <div className="modal-box-footer">
          <button type="button" className="btn-modal secondary" onClick={onClose}>
            বাতিল
          </button>
          <button
            type="button"
            className="btn-modal primary"
            onClick={handleSave}
            disabled={saving}
          >
            <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`}></i>
            <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন (Save)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
