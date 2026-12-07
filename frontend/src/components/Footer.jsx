import React from 'react';
import { useAuth } from '../context/AuthContext';

export default function Footer({ onNavClick, onOpenAuth }) {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();

  const handleBrandClick = () => {
    if (!onNavClick) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onNavClick(isAuthenticated && isAdmin ? 'admin_dashboard' : 'home');
  };

  const quickLinks = isAuthenticated && isAdmin
    ? [
        { key: 'admin_dashboard', label: 'Executive Dashboard' },
        { key: 'admin_shipments', label: 'Shipment Management' },
        { key: 'admin_routes', label: 'Route & Pricing Management' },
        { key: 'admin_shippers', label: 'Registered Shippers' },
      ]
    : isAuthenticated
      ? [
          { key: 'home', label: 'Home' },
          { key: 'quotations', label: 'My Quotations' },
          { key: 'bookings', label: 'My Bookings' },
          { key: 'consignments', label: 'My Consignments' },
          { key: 'notifications', label: 'Notifications' },
          { key: 'how-it-works', label: 'How It Works' },
        ]
      : [
          { key: 'home', label: 'Home' },
          { key: 'quotation', label: 'Search Routes' },
          { key: 'how-it-works', label: 'How It Works' },
        ];

  return (
    <footer className="footer-full">
      <div className="footer-container">
        <div className="footer-columns-grid">
          {/* Brand & Platform Description */}
          <div className="footer-brand-col">
            <div
              className="footer-brand-header"
              onClick={handleBrandClick}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleBrandClick();
                }
              }}
              style={{ cursor: 'pointer' }}
            >
              <img src="/searoute-logo.jpg" alt="SeaRoute Logo" className="footer-logo-img" />
              <div>
                <span className="footer-brand-name">SeaRoute</span>
                {isAuthenticated && isAdmin && (
                  <span className="footer-portal-tag">Admin Portal</span>
                )}
              </div>
            </div>
            <p className="footer-brand-desc">
              {isAuthenticated && isAdmin
                ? 'Port Administration & Freight Governance — commercial analytics, shipment approvals, corridor pricing control, and shipper governance.'
                : 'Maritime freight benchmarking, corridor intelligence, and end-to-end consignment milestone tracking platform.'}
            </p>
          </div>

          {/* Quick Links (Role-Aware) */}
          <div className="footer-links-col">
            <h4 className="footer-col-title">
              {isAuthenticated && isAdmin ? 'Administration' : 'Quick Links'}
            </h4>
            <ul className={`footer-links-list ${quickLinks.length >= 4 ? 'is-two-col' : ''}`}>
              {quickLinks.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="footer-link-btn"
                    onClick={() => onNavClick && onNavClick(item.key)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Account */}
          <div className="footer-links-col">
            <h4 className="footer-col-title">Account</h4>
            <ul className="footer-links-list">
              {!isAuthenticated ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="footer-link-btn"
                      onClick={() => onOpenAuth && onOpenAuth('login')}
                    >
                      Sign In
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="footer-link-btn"
                      onClick={() => onOpenAuth && onOpenAuth('signup')}
                    >
                      Register
                    </button>
                  </li>
                </>
              ) : (
                <>
                  <li className="footer-account-identity">
                    <span className="footer-account-name">
                      {isAdmin ? (user?.full_name || 'Admin') : (user?.full_name || user?.email?.split('@')[0] || 'Shipper')}
                    </span>
                  </li>
                  {user?.email && (
                    <li className="footer-account-email">{user.email}</li>
                  )}
                  <li>
                    <button
                      type="button"
                      className="footer-link-btn"
                      onClick={() => onNavClick && onNavClick(isAdmin ? 'admin_dashboard' : 'consignments')}
                    >
                      {isAdmin ? 'Executive Dashboard' : 'Track Consignments'}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="footer-link-btn footer-signout-link"
                      onClick={logout}
                    >
                      Sign Out
                    </button>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>

        {/* Copyright */}
        <div className="footer-bottom-row">
          <p className="footer-copyright-text">
            © 2026 SeaRoute Maritime Brokerage Platform. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
