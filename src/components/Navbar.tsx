import React from 'react';
import { useAuth } from '../context/AuthContext.tsx';

interface NavbarProps {
  onToggleSearch: () => void;
  onOpenProfileEdit: () => void;
  onOpenCreateNews: () => void;
  onOpenMenuDrawer: () => void;
  onLogout?: () => void;
  pendingCount?: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  onToggleSearch,
  onOpenProfileEdit,
  onOpenCreateNews,
  onOpenMenuDrawer,
  onLogout,
  pendingCount = 0
}) => {
  const { user } = useAuth();

  const roleText = user?.role === 'super_admin' ? 'Super Admin' : (user?.role === 'moderator' ? 'Moderator' : 'Admin');
  const roleSubtitle = user?.role === 'moderator' ? 'মডারেটর ড্যাশবোর্ড' : 'নিউজ ম্যানেজমেন্ট কন্ট্রোল';

  return (
    <header className="home-navbar">
      {/* Publisher Profile: Photo right beside Name */}
      <div
        className="home-nav-left"
        onClick={onOpenProfileEdit}
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}
        title="প্রোফাইল সম্পাদন (Edit Profile)"
      >
        <div
          className="brand-logo-badge"
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '50%',
            overflow: 'hidden',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '2px solid rgba(42, 172, 200, 0.45)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
            backgroundColor: '#1f3349',
            flexShrink: 0
          }}
        >
          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.name || 'Profile'}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <span style={{ fontWeight: 700, fontSize: '16px', color: '#fff' }}>
              {(user?.name || 'P').trim().charAt(0).toUpperCase()}
            </span>
          )}
        </div>
        <div className="brand-text-block">
          <div className="brand-title" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontWeight: 700, fontSize: '15px', color: '#fff' }}>
              Prottoy Studio
            </span>
          </div>
          <span className="brand-subtitle" style={{ fontSize: '11px', color: '#7f91a4' }}>
            নিউজ ম্যানেজমেন্ট কন্ট্রোল
          </span>
        </div>
      </div>

      <div className="home-nav-right">
        {/* Search Icon Button */}
        <button
          type="button"
          className="nav-icon-btn"
          onClick={onToggleSearch}
          title="অনুসন্ধান করুন (Search)"
          aria-label="Search"
        >
          <i className="fa-solid fa-magnifying-glass"></i>
        </button>

        {/* Plus (+) Icon: Leads Directly to News Editor Page */}
        <button
          type="button"
          className="nav-plus-btn"
          onClick={onOpenCreateNews}
          title="নতুন নিউজ লিখুন"
          aria-label="Create Article"
        >
          <i className="fa-solid fa-plus"></i>
        </button>

        {/* Menu Icon (Hamburger) */}
        <button
          type="button"
          className="nav-icon-btn"
          onClick={onOpenMenuDrawer}
          title="প্রধান মেনু"
          aria-label="Open Menu"
        >
          <i className="fa-solid fa-bars"></i>
          {pendingCount > 0 && <span className="badge-dot" />}
        </button>
      </div>
    </header>
  );
};
