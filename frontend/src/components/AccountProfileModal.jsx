import React, { useState, useEffect } from 'react';
import { User, ShieldCheck, Mail, Phone, Building2, MapPin, Globe, Calendar, Lock, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchUserProfile, updateUserProfile, changeUserPassword } from '../services/api';

function splitName(fullName = '') {
  const parts = String(fullName || '').trim().split(/\s+/);
  if (!parts[0]) return { first: '', last: '' };
  return {
    first: parts[0],
    last: parts.slice(1).join(' '),
  };
}

function formatMemberSince(isoValue) {
  if (!isoValue) return 'Active';
  const d = new Date(isoValue);
  if (Number.isNaN(d.getTime())) return String(isoValue);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

export default function AccountProfileModal({ isOpen, onClose }) {
  const { user, updateUser, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('profile');

  // Profile form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [address, setAddress] = useState('');
  const [country, setCountry] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordErr, setPasswordErr] = useState('');

  const syncFieldsFromUser = (u) => {
    if (!u) return;
    const parsed = splitName(u.full_name || '');
    setFirstName((u.first_name || parsed.first || '').trim());
    setLastName((u.last_name !== undefined && u.last_name !== null ? u.last_name : parsed.last).trim());
    setPhone(u.phone || '');
    setCompany(u.company || '');
    setAddress(u.address || '');
    setCountry(u.country || '');
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('profile');
    setProfileMsg('');
    setProfileErr('');
    setPasswordMsg('');
    setPasswordErr('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    syncFieldsFromUser(user);

    let active = true;
    fetchUserProfile()
      .then((freshUser) => {
        if (active && freshUser) {
          updateUser(freshUser);
          syncFieldsFromUser(freshUser);
        }
      })
      .catch(() => {
        // Fallback to cached user in AuthContext
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen || !user) return null;

  const isAdminUser = user.role === 'admin';
  const roleLabel = isAdminUser ? 'Port Administrator' : 'Shipper';
  const displayFullName =
    `${firstName} ${lastName}`.trim() || user.full_name || user.email?.split('@')[0] || 'User';
  const avatarInitial = displayFullName.charAt(0).toUpperCase();

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');

    const fn = firstName.trim();
    const ln = lastName.trim();

    if (!fn) {
      setProfileErr('First Name is required.');
      return;
    }
    if (/\d/.test(fn) || !/^[a-zA-Z\s'-]+$/.test(fn)) {
      setProfileErr('First Name must contain letters only (no numbers allowed).');
      return;
    }
    if (ln && (/\d/.test(ln) || !/^[a-zA-Z\s'-]+$/.test(ln))) {
      setProfileErr('Last Name must contain letters only (no numbers allowed).');
      return;
    }

    const cleanPhone = phone.trim();
    if (cleanPhone && (!/^[6-9]\d{9}$/.test(cleanPhone))) {
      setProfileErr('Phone number must be 10 digits starting with 6, 7, 8, or 9.');
      return;
    }

    setProfileSaving(true);
    try {
      const res = await updateUserProfile({
        first_name: fn,
        last_name: ln,
        full_name: `${fn} ${ln}`.trim(),
        company: company.trim(),
        phone: cleanPhone,
        address: address.trim(),
        country: country.trim(),
      });
      if (res?.user) {
        updateUser(res.user);
        syncFieldsFromUser(res.user);
      }
      setProfileMsg('Profile details saved successfully.');
    } catch (err) {
      setProfileErr(err.message || 'Failed to save profile changes.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    setPasswordMsg('');
    setPasswordErr('');

    if (!currentPassword) {
      setPasswordErr('Please enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordErr('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordErr('New password and confirmation do not match.');
      return;
    }

    setPasswordSaving(true);
    try {
      await changeUserPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPasswordMsg('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordErr(err.message || 'Failed to update password.');
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target.classList.contains('modal-backdrop')) onClose();
      }}
    >
      <div
        className="modal-dialog profile-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
      >
        <div className="modal-header">
          <div>
            <h3 id="profile-modal-title">Account Profile &amp; Settings</h3>
            <p className="profile-modal-subtitle">
              Manage your personal information, contact details, and account security
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <div className="modal-body profile-modal-body">
          {/* Account Summary Banner */}
          <div className="profile-banner-card">
            <div className="profile-banner-left">
              <div className={`profile-large-avatar ${isAdminUser ? 'is-admin' : ''}`}>
                {avatarInitial}
              </div>
              <div className="profile-banner-meta">
                <div className="profile-banner-name-row">
                  <span className="profile-banner-name">{displayFullName}</span>
                </div>
                <div className="profile-banner-email">
                  <Mail size={13} />
                  <span>{user.email}</span>
                </div>
                <div className="profile-banner-dates">
                  <span>
                    <Calendar size={12} /> Member since {formatMemberSince(user.created_at)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Profile Tabs */}
          <div className="profile-modal-tabs">
            <button
              type="button"
              className={`profile-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
              onClick={() => setActiveTab('profile')}
            >
              <User size={15} />
              <span>Profile Details</span>
            </button>
            <button
              type="button"
              className={`profile-tab-btn ${activeTab === 'security' ? 'active' : ''}`}
              onClick={() => setActiveTab('security')}
            >
              <Lock size={15} />
              <span>Security &amp; Password</span>
            </button>
          </div>

          {activeTab === 'profile' ? (
            <form id="account-profile-form" onSubmit={handleSaveProfile} className="profile-form-stack">
              {profileErr && <div className="alert-banner alert-danger">{profileErr}</div>}
              {profileMsg && <div className="alert-banner alert-success">{profileMsg}</div>}

              <div className="form-row-2">
                <div className="form-group">
                  <label htmlFor="prof-first-name">First Name *</label>
                  <input
                    id="prof-first-name"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Nikhil"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value.replace(/[^a-zA-Z\s'-]/g, ''))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="prof-last-name">Last Name</label>
                  <input
                    id="prof-last-name"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Sharma"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value.replace(/[^a-zA-Z\s'-]/g, ''))}
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label htmlFor="prof-email">
                    <Mail size={13} className="inline-field-icon" /> Email Address
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    className="input-field input-readonly"
                    value={user.email || ''}
                    readOnly
                    disabled
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="prof-role">
                    <ShieldCheck size={13} className="inline-field-icon" /> Account Role
                  </label>
                  <input
                    id="prof-role"
                    type="text"
                    className="input-field input-readonly"
                    value={roleLabel}
                    readOnly
                    disabled
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label htmlFor="prof-phone">
                    <Phone size={13} className="inline-field-icon" /> Phone Number
                  </label>
                  <input
                    id="prof-phone"
                    type="tel"
                    className="input-field"
                    placeholder="10-digit mobile number"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="prof-company">
                    <Building2 size={13} className="inline-field-icon" /> Company / Organization
                  </label>
                  <input
                    id="prof-company"
                    type="text"
                    className="input-field"
                    placeholder={isAdminUser ? 'e.g. SeaRoute Port Authority' : 'e.g. Global Trade Exports Pvt Ltd'}
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label htmlFor="prof-address">
                    <MapPin size={13} className="inline-field-icon" /> Address / City
                  </label>
                  <input
                    id="prof-address"
                    type="text"
                    className="input-field"
                    placeholder="Street address, city, or port office"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="prof-country">
                    <Globe size={13} className="inline-field-icon" /> Country
                  </label>
                  <input
                    id="prof-country"
                    type="text"
                    className="input-field"
                    placeholder="e.g. India"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  />
                </div>
              </div>

              <div className="profile-save-row">
                <button type="submit" className="btn-primary" disabled={profileSaving}>
                  {profileSaving ? 'Saving Changes...' : 'Save Profile Changes'}
                </button>
              </div>
            </form>
          ) : (
            <form id="account-password-form" onSubmit={handleUpdatePassword} className="profile-form-stack">
              {passwordErr && <div className="alert-banner alert-danger">{passwordErr}</div>}
              {passwordMsg && <div className="alert-banner alert-success">{passwordMsg}</div>}

              <div className="form-group">
                <label htmlFor="prof-curr-pwd">Current Password *</label>
                <input
                  id="prof-curr-pwd"
                  type="password"
                  className="input-field"
                  placeholder="Enter current password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label htmlFor="prof-new-pwd">New Password *</label>
                  <input
                    id="prof-new-pwd"
                    type="password"
                    className="input-field"
                    placeholder="Minimum 6 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="prof-conf-pwd">Confirm New Password *</label>
                  <input
                    id="prof-conf-pwd"
                    type="password"
                    className="input-field"
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="profile-save-row">
                <button type="submit" className="btn-primary" disabled={passwordSaving}>
                  {passwordSaving ? 'Updating Password...' : 'Update Password'}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="modal-footer profile-modal-footer">
          <button
            type="button"
            className="btn-outline-danger profile-signout-btn"
            onClick={() => {
              onClose();
              logout();
            }}
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
