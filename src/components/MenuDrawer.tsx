import React from 'react';
import type { User } from '../types.ts';

interface MenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onNavigateEditor: () => void;
  onNavigatePolls: () => void;
  onOpenLiveUpdates: () => void;
  onOpenCategoriesTags: () => void;
  onOpenAdvertisements: () => void;
  onOpenEditProfile: () => void;
  onOpenUserApprovals: () => void;
  onOpenAccountSecurity: () => void;
  onOpenDashboard: () => void;
  onLogout: () => void;
  pendingCount?: number;
  pollsCount?: number;
  categoriesCount?: number;
  adsCount?: number;
}

export const MenuDrawer: React.FC<MenuDrawerProps> = ({
  isOpen,
  onClose,
  currentUser,
  onNavigateEditor,
  onNavigatePolls,
  onOpenLiveUpdates,
  onOpenCategoriesTags,
  onOpenAdvertisements,
  onOpenEditProfile,
  onOpenUserApprovals,
  onOpenAccountSecurity,
  onOpenDashboard,
  onLogout,
  pendingCount = 0,
  pollsCount = 0,
  categoriesCount = 0,
  adsCount = 0
}) => {
  const isModerator = currentUser?.role === 'moderator';
  const roleName = currentUser?.role === 'super_admin' ? 'Super Admin' : (currentUser?.role === 'moderator' ? 'Moderator' : 'Admin');
  const initial = (currentUser?.name || 'P').charAt(0).toUpperCase();

  return (
    <>
      <div
        className={`menu-drawer-backdrop ${!isOpen ? 'hidden' : ''}`}
        onClick={onClose}
      />
      <aside className={`menu-drawer ${isOpen ? 'open' : ''}`}>
        <div className="drawer-header">
          <div className="drawer-user-info">
            <div className="drawer-avatar" style={{ overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {currentUser?.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt={currentUser.name || 'User'}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                initial
              )}
            </div>
            <div className="drawer-user-text">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <h4>{currentUser?.name || 'Prottoy Studio Admin'}</h4>
                <span className={`user-role-tag ${currentUser?.role || 'admin'}`}>
                  {roleName}
                </span>
              </div>
              <p>{currentUser?.email || ''}</p>
              {currentUser?.phone && (
                <p style={{ fontSize: '11px', color: '#2aacc8', marginTop: '2px' }}>
                  <i className="fa-solid fa-phone" style={{ fontSize: '10px' }}></i> {currentUser.phone}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            title="বন্ধ করুন"
            aria-label="Close Drawer"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="drawer-content">
          <div className="drawer-section-title">কুইক অ্যাকশন</div>

          {/* Live Updates Option */}
          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onOpenLiveUpdates();
            }}
          >
            <div className="drawer-item-left">
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(239, 83, 80, 0.15)', color: '#ef5350' }}>
                <i className="fa-solid fa-tower-broadcast" style={{ fontSize: '11px' }}></i>
              </span>
              <span>লাইভ আপডেট ও সম্প্রচার (Live)</span>
            </div>
            <span style={{ fontSize: '10px', background: '#ef5350', color: '#fff', padding: '2px 8px', borderRadius: '10px', fontWeight: 700, letterSpacing: '0.5px' }}>
              🔴 LIVE
            </span>
          </button>

          {/* Dashboard (statistics) */}
          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onOpenDashboard();
            }}
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-gauge-high" style={{ color: '#2aacc8' }}></i>
              <span>ড্যাশবোর্ড (Dashboard)</span>
            </div>
            <i className="fa-solid fa-chevron-right" style={{ fontSize: '12px', color: '#7f91a4' }}></i>
          </button>

          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onNavigateEditor();
            }}
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-feather-pointed"></i>
              <span>নিউজ এডিটর (Editor)</span>
            </div>
            <i className="fa-solid fa-arrow-right" style={{ fontSize: '12px', color: '#7f91a4' }}></i>
          </button>

          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onNavigatePolls();
            }}
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-chart-simple" style={{ color: '#2aacc8' }}></i>
              <span>জনমত পোল (Polls)</span>
            </div>
            {pollsCount > 0 && (
              <span style={{ fontSize: '11px', background: '#2aacc8', color: '#fff', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                {pollsCount}
              </span>
            )}
          </button>

          {/* Categories, Tags & Advertisements are hidden from moderators */}
          {!isModerator && (
            <>
            <button
              type="button"
              className="drawer-menu-item"
              style={{ width: '100%', background: 'transparent', border: 'none' }}
              onClick={() => {
                onClose();
                onOpenCategoriesTags();
              }}
            >
              <div className="drawer-item-left">
                <i className="fa-solid fa-tags" style={{ color: '#2aacc8' }}></i>
                <span>ক্যাটাগরি ও ট্যাগ পরিচালনা</span>
              </div>
              {categoriesCount > 0 && (
                <span style={{ fontSize: '11px', background: '#1f3349', color: '#2aacc8', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                  {categoriesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className="drawer-menu-item"
              style={{ width: '100%', background: 'transparent', border: 'none' }}
              onClick={() => {
                onClose();
                onOpenAdvertisements();
              }}
            >
              <div className="drawer-item-left">
                <i className="fa-solid fa-rectangle-ad" style={{ color: '#ffa726' }}></i>
                <span>বিজ্ঞাপন ব্যবস্থাপনা (Advertisements)</span>
              </div>
              {adsCount > 0 && (
                <span style={{ fontSize: '11px', background: '#1f3349', color: '#ffa726', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                  {adsCount}
                </span>
              )}
            </button>
            </>
          )}

          <div className="drawer-divider" />
          <div className="drawer-section-title">প্যানেল ও নিরাপত্তা</div>

          {/* Edit Profile */}
          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onOpenEditProfile();
            }}
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-user-pen" style={{ color: '#64b5f6' }}></i>
              <span>প্রোফাইল সম্পাদন (Edit Profile)</span>
            </div>
            <i className="fa-solid fa-chevron-right" style={{ fontSize: '12px', color: '#7f91a4' }}></i>
          </button>

          {/* User Approvals (Only for Admin / Super Admin) */}
          {!isModerator && (
            <button
              type="button"
              className="drawer-menu-item"
              style={{ width: '100%', background: 'transparent', border: 'none' }}
              onClick={() => {
                onClose();
                onOpenUserApprovals();
              }}
            >
              <div className="drawer-item-left">
                <i className="fa-solid fa-users-gear" style={{ color: '#ffa726' }}></i>
                <span>অ্যাডমিন ও মডারেটর অনুমোদন</span>
              </div>
              {pendingCount > 0 && (
                <span style={{ fontSize: '11px', background: '#ef5350', color: '#fff', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                  {pendingCount}
                </span>
              )}
            </button>
          )}

          {/* Account Overview */}
          <button
            type="button"
            className="drawer-menu-item"
            style={{ width: '100%', background: 'transparent', border: 'none' }}
            onClick={() => {
              onClose();
              onOpenAccountSecurity();
            }}
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-user-shield"></i>
              <span>অ্যাকাউন্ট তথ্য</span>
            </div>
            <i className="fa-solid fa-chevron-right" style={{ fontSize: '12px', color: '#7f91a4' }}></i>
          </button>

          {/* Live Reader Site */}
          <a
            href="https://news724media-theprottoy-world-999.techlimited-org.workers.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="drawer-menu-item"
          >
            <div className="drawer-item-left">
              <i className="fa-solid fa-arrow-up-right-from-square"></i>
              <span>লাইভ পাঠক সাইট ভিজিট</span>
            </div>
            <i className="fa-solid fa-external-link" style={{ fontSize: '12px', color: '#7f91a4' }}></i>
          </a>
        </div>

        <div className="drawer-footer">
          <button type="button" className="btn-drawer-logout" onClick={onLogout}>
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
            <span>লগআউট করুন (Logout)</span>
          </button>
          <div style={{ textAlign: 'center', marginTop: '10px', fontSize: '11px', color: '#7f91a4' }}>
            © Prottoy Studio
          </div>
        </div>
      </aside>
    </>
  );
};
