import React from 'react';
import { Mail, Phone } from 'lucide-react';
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

  const navLinks = isAuthenticated && isAdmin
    ? [
        { key: 'admin_dashboard', label: 'Executive Dashboard' },
        { key: 'admin_shipments', label: 'Shipment Management' },
        { key: 'admin_routes', label: 'Data Management' },
        { key: 'admin_shippers', label: 'Registered Users' },
        { key: 'admin_inquiries', label: 'Customer Inquiries' },
      ]
    : isAuthenticated
      ? [
          { key: 'home', label: 'Home' },
          { key: 'quotations', label: 'My Quotations' },
          { key: 'tracking', label: 'Track Shipment' },
          { key: 'how-it-works', label: 'How It Works' },
          { key: 'contact', label: 'Contact Us' },
        ]
      : [
          { key: 'home', label: 'Home' },
          { key: 'how-it-works', label: 'How It Works' },
          { key: 'contact', label: 'Contact Us' },
        ];

  return (
    <footer className="footer-dark">
      <div className="footer-dark-container">
        <div className="footer-dark-grid">
          {/* Column 1: Brand & Direct Support */}
          <div className="footer-dark-brand-col">
            <div
              className="footer-dark-brand-header"
              onClick={handleBrandClick}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleBrandClick();
                }
              }}
            >
              <img src="/searoute-vessel-real.jpg" alt="SeaRoute Logo" className="footer-dark-logo" />
              <div className="footer-dark-title-row">
                <span className="footer-dark-brand-name">SeaRoute</span>
                {isAuthenticated && isAdmin && (
                  <span className="footer-dark-portal-tag">Admin Portal</span>
                )}
              </div>
            </div>

            <p className="footer-dark-desc">
              {isAuthenticated && isAdmin
                ? 'Port administration, freight analytics, corridor pricing, and live dispatch management.'
                : 'Ocean freight rate comparison, corridor intelligence, and end-to-end shipment tracking.'}
            </p>

            <div className="footer-dark-contact-strip">
              <a href="mailto:support@adminsearoute.com" className="footer-dark-contact-item">
                <Mail size={13} />
                <span>support@adminsearoute.com</span>
              </a>
              <span className="footer-dark-contact-item">
                <Phone size={13} />
                <span>+1 (800) 555-0194</span>
              </span>
            </div>
          </div>

          {/* Column 2: Navigation */}
          <div className="footer-dark-col">
            <h4 className="footer-dark-col-title">
              {isAuthenticated && isAdmin ? 'Administration' : 'Navigation'}
            </h4>
            <ul className="footer-dark-links">
              {navLinks.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="footer-dark-link-btn"
                    onClick={() => onNavClick && onNavClick(item.key)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Account */}
          <div className="footer-dark-col">
            <h4 className="footer-dark-col-title">Account</h4>
            <ul className="footer-dark-links">
              {!isAuthenticated ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="footer-dark-link-btn"
                      onClick={() => onOpenAuth && onOpenAuth('login')}
                    >
                      Sign In
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="footer-dark-link-btn"
                      onClick={() => onOpenAuth && onOpenAuth('signup')}
                    >
                      Create Account
                    </button>
                  </li>
                </>
              ) : (
                <>
                  <li className="footer-dark-user-info">
                    <span className="footer-dark-user-name">
                      {isAdmin ? (user?.full_name || 'Admin') : (user?.full_name || user?.email?.split('@')[0] || 'User')}
                    </span>
                    {user?.email && <span className="footer-dark-user-email">{user.email}</span>}
                  </li>
                  <li>
                    <button
                      type="button"
                      className="footer-dark-link-btn is-signout"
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

        <div className="footer-dark-bottom">
          <p className="footer-dark-copyright">
            © 2026 SeaRoute Maritime Logistics. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
