import React, { useState, useEffect } from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  User,
  Phone,
  MapPin,
  Check,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { validateMobileNumber, validateEmailAddress } from '../utils/validation';

const LOGIN_POINTS = [
  'Compare live ocean corridors and container rates',
  'Track active shipments across vessel milestones',
  'Download commercial quotation PDF receipts',
];

const SIGNUP_POINTS = [
  'Instant quotes across direct and hub routes',
  'Built-in customs screening & invoice sync',
  '24/7 dispatch status updates and support',
];

function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: '', tone: '' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 9 && /[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) && (/[^a-zA-Z0-9]/.test(pw) || pw.length >= 11)) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', tone: 'weak' };
  if (score === 2) return { score: 2, label: 'Fair', tone: 'fair' };
  return { score: 3, label: 'Strong', tone: 'strong' };
}

export default function AuthModal({ isOpen, initialMode = 'login', onClose, onSuccess }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState(initialMode); // 'login' or 'signup'

  // Login State
  const [loginEmail, setLoginEmail] = useState(() => localStorage.getItem('searoute_remembered_email') || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(() => Boolean(localStorage.getItem('searoute_remembered_email')));
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Register State
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [address, setAddress] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setError('');
    setShowLoginPw(false);
    setShowRegPw(false);
    setShowConfirmPw(false);
    const saved = localStorage.getItem('searoute_remembered_email') || '';
    setLoginEmail(saved);
    setRememberEmail(Boolean(saved));
    setLoginPassword('');
    setFirstName('');
    setSurname('');
    setMobileNumber('');
    setRegEmail('');
    setAddress('');
    setRegPassword('');
    setConfirmPassword('');
  }, [initialMode, isOpen]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const points = mode === 'login' ? LOGIN_POINTS : SIGNUP_POINTS;
  const pwStrength = getPasswordStrength(regPassword);
  const mobileErrLive = mobileNumber ? validateMobileNumber(mobileNumber) : null;
  const emailErrLive = regEmail ? validateEmailAddress(regEmail) : null;
  const pwMismatch = Boolean(confirmPassword && regPassword !== confirmPassword);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    if (mode === 'signup') {
      const cleanFirst = firstName.trim();
      const cleanLast = surname.trim();
      const cleanMobile = mobileNumber.trim();
      const cleanEmail = regEmail.trim();
      const cleanAddress = address.trim();

      if (!cleanFirst) {
        setError('First Name is required.');
        return;
      }
      if (/\d/.test(cleanFirst) || !/^[a-zA-Z\s'-]+$/.test(cleanFirst)) {
        setError('First Name must contain letters only (no numbers or digits allowed).');
        return;
      }

      if (!cleanLast) {
        setError('Surname is required.');
        return;
      }
      if (/\d/.test(cleanLast) || !/^[a-zA-Z\s'-]+$/.test(cleanLast)) {
        setError('Surname must contain letters only (no numbers or digits allowed).');
        return;
      }

      const mobileError = validateMobileNumber(cleanMobile);
      if (mobileError) {
        setError(mobileError);
        return;
      }

      const emailError = validateEmailAddress(cleanEmail);
      if (emailError) {
        setError(emailError);
        return;
      }

      if (!cleanAddress || cleanAddress.length < 5) {
        setError('Full Address / Port Facility must be at least 5 characters.');
        return;
      }

      if (!regPassword || regPassword.length < 6) {
        setError('Password must be at least 6 characters in length.');
        return;
      }
      if (!confirmPassword || regPassword !== confirmPassword) {
        setError('Confirm Password does not match Password.');
        return;
      }

      setLoading(true);
      try {
        const newUser = await register({
          first_name: cleanFirst,
          surname: cleanLast,
          full_name: `${cleanFirst} ${cleanLast}`,
          email: cleanEmail,
          mobile_number: cleanMobile,
          address: cleanAddress,
          password: regPassword,
          confirm_password: confirmPassword,
        });
        if (onSuccess) onSuccess(newUser);
        onClose();
      } catch (err) {
        setError(err.message || 'Registration failed.');
      } finally {
        setLoading(false);
      }
    } else {
      const cleanEmail = loginEmail.trim();
      if (!cleanEmail || !loginPassword) {
        setError('Please enter both email address and password.');
        return;
      }
      setLoading(true);
      try {
        const logged = await login(cleanEmail, loginPassword);
        if (rememberEmail) {
          localStorage.setItem('searoute_remembered_email', cleanEmail);
        } else {
          localStorage.removeItem('searoute_remembered_email');
        }
        if (onSuccess) onSuccess(logged);
        onClose();
      } catch (err) {
        setError(err.message || 'Invalid email address or password.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div
      className="modal-backdrop auth-backdrop-blur"
      onClick={(e) => {
        if (!loading && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`auth-card-modal ${mode === 'signup' ? 'auth-modal-signup' : 'auth-modal-login'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-heading"
      >
        {/* Left Sidebar: Clean Real Maritime Photo Panel */}
        <div className="auth-modal-sidebar is-photo-panel">
          <div className="auth-sidebar-brand">
            <img src="/searoute-vessel-real.jpg" alt="SeaRoute Vessel" className="auth-sidebar-logo" />
            <div>
              <span className="auth-sidebar-title">SeaRoute</span>
              <span className="auth-sidebar-sub">MARITIME LOGISTICS</span>
            </div>
          </div>

          <div className="auth-sidebar-body">
            <h3 className="auth-sidebar-heading">
              {mode === 'login' ? 'Ocean Freight Operations' : 'Open a Freight Account'}
            </h3>
            <p className="auth-sidebar-desc">
              {mode === 'login'
                ? 'Manage container quotes, cargo bookings, and vessel schedules from a single dispatch portal.'
                : 'Quote port-to-port ocean rates, verify customs documents, and track shipments end to end.'}
            </p>

            <ul className="auth-sidebar-checklist">
              {points.map((pt) => (
                <li key={pt} className="auth-sidebar-check-item">
                  <Check size={15} className="auth-check-icon" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="auth-sidebar-footer">
            <div className="auth-sidebar-support-label">24/7 Operations Support</div>
            <a href="mailto:support@adminsearoute.com" className="auth-sidebar-support">
              support@adminsearoute.com
            </a>
            <div className="auth-sidebar-phone">+1 (800) 555-0194</div>
          </div>
        </div>

        {/* Right Panel: Interactive Form */}
        <div className="auth-modal-main">
          <div className="modal-header auth-main-header">
            <div>
              <h2 id="auth-modal-heading" className="modal-title">
                {mode === 'login' ? 'Sign In to SeaRoute' : 'Create Your Account'}
              </h2>
              <p className="modal-subtitle-text">
                {mode === 'login'
                  ? 'Enter your credentials to access your freight dashboard.'
                  : 'Complete your details below to get started in seconds.'}
              </p>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              disabled={loading}
              onClick={onClose}
              aria-label="Close modal"
            >
              ✕
            </button>
          </div>

          {/* Interactive Segmented Mode Toggle */}
          <div className="auth-mode-switcher" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-mode-pill ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
              disabled={loading}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-mode-pill ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => switchMode('signup')}
              disabled={loading}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="modal-body auth-modal-form" noValidate>
            {error && (
              <div className="alert-banner alert-danger auth-error-banner">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {mode === 'signup' ? (
              <>
                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="auth-reg-first">First Name *</label>
                    <div className="auth-input-wrap">
                      <User size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-first"
                        type="text"
                        className="input-field has-left-icon"
                        placeholder="Enter first name"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value.replace(/[^a-zA-Z\s'-]/g, ''))}
                        autoComplete="given-name"
                      />
                    </div>
                  </div>
                  <div className="form-group">
                    <label htmlFor="auth-reg-last">Surname *</label>
                    <div className="auth-input-wrap">
                      <User size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-last"
                        type="text"
                        className="input-field has-left-icon"
                        placeholder="Enter surname"
                        value={surname}
                        onChange={(e) => setSurname(e.target.value.replace(/[^a-zA-Z\s'-]/g, ''))}
                        autoComplete="family-name"
                      />
                    </div>
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="auth-reg-mobile">Mobile Number *</label>
                    <div className="auth-input-wrap">
                      <Phone size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-mobile"
                        type="tel"
                        className="input-field has-left-icon"
                        placeholder="10-digit number"
                        maxLength={10}
                        value={mobileNumber}
                        onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        autoComplete="tel"
                      />
                    </div>
                    {mobileNumber && mobileErrLive && (
                      <span className="auth-inline-hint is-warn">{mobileErrLive}</span>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="auth-reg-email">Email Address *</label>
                    <div className="auth-input-wrap">
                      <Mail size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-email"
                        type="email"
                        className="input-field has-left-icon"
                        placeholder="name@company.com"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        autoComplete="email"
                      />
                    </div>
                    {regEmail && emailErrLive && (
                      <span className="auth-inline-hint is-warn">{emailErrLive}</span>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="auth-reg-address">Full Address / Port Facility *</label>
                  <div className="auth-input-wrap">
                    <MapPin size={15} className="auth-input-icon" />
                    <input
                      id="auth-reg-address"
                      type="text"
                      className="input-field has-left-icon"
                      placeholder="e.g. Port Terminal 3, Container Road"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      autoComplete="street-address"
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <div className="auth-label-row">
                      <label htmlFor="auth-reg-pw">Password *</label>
                      {regPassword && (
                        <span className={`auth-strength-chip tone-${pwStrength.tone}`}>
                          {pwStrength.label}
                        </span>
                      )}
                    </div>
                    <div className="auth-input-wrap">
                      <Lock size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-pw"
                        type={showRegPw ? 'text' : 'password'}
                        className="input-field has-left-icon has-right-icon"
                        placeholder="Minimum 6 characters"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="auth-pw-toggle"
                        onClick={() => setShowRegPw((v) => !v)}
                        aria-label={showRegPw ? 'Hide password' : 'Show password'}
                      >
                        {showRegPw ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    {regPassword && (
                      <div className="auth-strength-bars" aria-hidden="true">
                        {[1, 2, 3].map((lvl) => (
                          <span
                            key={lvl}
                            className={`auth-strength-bar ${pwStrength.score >= lvl ? `tone-${pwStrength.tone}` : ''}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <div className="auth-label-row">
                      <label htmlFor="auth-reg-confirm">Confirm Password *</label>
                      {pwMismatch && (
                        <span className="auth-warn-chip">Mismatch</span>
                      )}
                    </div>
                    <div className="auth-input-wrap">
                      <Lock size={15} className="auth-input-icon" />
                      <input
                        id="auth-reg-confirm"
                        type={showConfirmPw ? 'text' : 'password'}
                        className="input-field has-left-icon has-right-icon"
                        placeholder="Re-enter password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="auth-pw-toggle"
                        onClick={() => setShowConfirmPw((v) => !v)}
                        aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPw ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="form-group">
                  <label htmlFor="auth-login-email">Email Address *</label>
                  <div className="auth-input-wrap">
                    <Mail size={15} className="auth-input-icon" />
                    <input
                      id="auth-login-email"
                      type="email"
                      className="input-field has-left-icon"
                      placeholder="name@company.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      required
                      autoComplete="email"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="auth-login-pw">Password *</label>
                  <div className="auth-input-wrap">
                    <Lock size={15} className="auth-input-icon" />
                    <input
                      id="auth-login-pw"
                      type={showLoginPw ? 'text' : 'password'}
                      className="input-field has-left-icon has-right-icon"
                      placeholder="Enter password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="auth-pw-toggle"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                    >
                      {showLoginPw ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div className="auth-login-meta-row">
                  <label className="auth-remember-check">
                    <input
                      type="checkbox"
                      checked={rememberEmail}
                      onChange={(e) => setRememberEmail(e.target.checked)}
                    />
                    <span>Remember my email</span>
                  </label>
                </div>
              </>
            )}

            <div className="auth-modal-actions">
              <button type="submit" className="btn-primary auth-submit-btn" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 size={16} className="icon-spin" />
                    <span>{mode === 'login' ? 'Signing In...' : 'Creating Account...'}</span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </div>

            <div className="auth-switch-prompt">
              {mode === 'login' ? (
                <p>
                  Don&apos;t have an account?
                  <button type="button" className="btn-link" onClick={() => switchMode('signup')}>
                    Create Account
                  </button>
                </p>
              ) : (
                <p>
                  Already registered?
                  <button type="button" className="btn-link" onClick={() => switchMode('login')}>
                    Sign In
                  </button>
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
