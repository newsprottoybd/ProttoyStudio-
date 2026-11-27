import React from 'react';
import type { User } from '../types.ts';

interface AccountOverviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onOpenEditProfile: () => void;
}

export const AccountOverviewModal: React.FC<AccountOverviewModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenEditProfile
}) => {
  if (!isOpen) return null;

  const roleText = currentUser?.role === 'super_admin' ? 'Super Admin' : (currentUser?.role === 'moderator' ? 'Moderator' : 'Admin');
  const initial = (currentUser?.name || 'A').charAt(0).toUpperCase();

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-box-header">
          <h3>
            <i className="fa-solid fa-user-shield" style={{ color: '#2aacc8' }}></i>
            <span>অ্যাকাউন্ট তথ্য</span>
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
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              marginBottom: '20px',
              background: '#111a24',
              padding: '16px',
              borderRadius: '10px',
              border: '1px solid #1a2533'
            }}
          >
            <div className="drawer-avatar" style={{ width: '52px', height: '52px', fontSize: '22px' }}>
              {currentUser?.avatarUrl ? (
                <img src={currentUser.avatarUrl} alt="" />
              ) : (
                initial
              )}
            </div>
            <div>
              <h3 style={{ fontSize: '16px', color: '#fff', marginBottom: '2px' }}>
                {currentUser?.name || 'Prottoy Studio Admin'}
              </h3>
              <p style={{ fontSize: '12px', color: '#7f91a4' }}>{currentUser?.email || ''}</p>
              {currentUser?.phone && (
                <p style={{ fontSize: '12px', color: '#2aacc8', marginTop: '2px' }}>
                  <i className="fa-solid fa-phone" style={{ fontSize: '10px' }}></i> {currentUser.phone}
                </p>
              )}
              <span className="brand-live-pill" style={{ marginTop: '6px', display: 'inline-block' }}>
                {roleText}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', background: '#111a24', borderRadius: '8px' }}>
              <span style={{ color: '#7f91a4' }}>অ্যাকাউন্ট স্ট্যাটাস:</span>
              <span style={{ color: '#66bb6a', fontWeight: 700 }}>
                <i className="fa-solid fa-circle-check"></i> সক্রিয় ও অনুমোদিত (Approved)
              </span>
            </div>
          </div>
        </div>

        <div className="modal-box-footer">
          <button
            type="button"
            className="btn-modal secondary"
            onClick={() => {
              onClose();
              onOpenEditProfile();
            }}
          >
            <i className="fa-solid fa-user-pen"></i> প্রোফাইল তথ্য পরিবর্তন
          </button>
          <button type="button" className="btn-modal primary" onClick={onClose}>
            ঠিক আছে
          </button>
        </div>
      </div>
    </div>
  );
};
