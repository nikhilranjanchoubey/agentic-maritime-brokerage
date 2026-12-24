import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import AccountProfileModal from './AccountProfileModal';

export default function Navbar({
  onOpenAuth,
  currentView = 'how-it-works',
  setCurrentView,
  onNavClick,
  unreadCount = 0,
}) {
  const { user, isAuthenticated, logout } = useAuth();
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const handleNavigate = (target) => {
    if (onNavClick) {
      onNavClick(target);
    } else if (setCurrentView) {
      if (target === 'home') setCurrentView('main');
      else setCurrentView(target);
    }
  };

  const handleLogout = () => {
    logout();
    handleNavigate('home');
  };

  const navItems = [
    { key: 'home', label: 'Home', active: currentView === 'home' || currentView === 'main' },
    { key: 'quotations', label: 'My Quotations', active: currentView === 'quotations' },
    { key: 'tracking', label: 'Track Shipment', active: ['tracking', 'bookings', 'consignments', 'dashboard'].includes(currentView) },
    { key: 'notifications', label: 'Notifications', active: currentView === 'notifications', badge: isAuthenticated && unreadCount > 0 ? unreadCount : 0 },
    { key: 'how-it-works', label: 'How It Works', active: currentView === 'manual' || currentView === 'how-it-works' },
    { key: 'contact', label: 'Contact Us', active: currentView === 'contact' },
  ];

  return (
    <header className="shipper-header-nav">
      <div
        className="shipper-header-brand"
        onClick={() => handleNavigate('home')}
        style={{ cursor: 'pointer' }}
        role="button"
        tabIndex={0}
      >
        <img src="/searoute-logo.jpg" alt="SeaRoute Logo" className="brand-logo-img" />
        <h1 className="shipper-brand-title">SeaRoute</h1>
      </div>

      {/* Navigation Tabs (6 Shipper Dashboard Sections) */}
      <nav className="shipper-nav-tabs" aria-label="Primary Navigation">
        {navItems.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`shipper-nav-btn ${item.active ? 'active' : ''}`}
            onClick={() => handleNavigate(item.key)}
          >
            <span>{item.label}</span>
            {item.badge > 0 && (
              <span className="nav-unread-badge">{item.badge > 99 ? '99+' : item.badge}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="shipper-header-actions">
        {isAuthenticated ? (
          <>
            <button
              type="button"
              className="shipper-badge profile-trigger-btn"
              onClick={() => setProfileModalOpen(true)}
              title="View & edit account profile"
            >
              <span className="user-avatar-circle">
                {(user?.first_name || user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
              </span>
              <span className="user-name-text">
                {user?.full_name || user?.email?.split('@')[0] || 'Shipper'}
              </span>
            </button>
            <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>
              Sign Out
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => onOpenAuth && onOpenAuth('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => onOpenAuth && onOpenAuth('signup')}
            >
              Register
            </button>
          </>
        )}
      </div>

      <AccountProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
      />
    </header>
  );
}
