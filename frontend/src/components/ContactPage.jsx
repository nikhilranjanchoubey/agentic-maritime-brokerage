import React, { useState, useEffect } from 'react';
import { Phone, Mail, MapPin, ShieldCheck, ArrowRight, CheckCircle2, Loader2, MessageSquare } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { submitContactInquiry, fetchUserInquiries } from '../services/api';

const SUBJECT_OPTIONS = [
  'Track a shipment',
  'Request a freight rate quote',
  'Customs & shipping documents',
  'Billing & invoice support',
  'Other',
];

export default function ContactPage() {
  const { user, isAuthenticated } = useAuth();

  const [fullNameInput, setFullNameInput] = useState(null);
  const [emailInput, setEmailInput] = useState(null);
  const fullName = fullNameInput !== null ? fullNameInput : (isAuthenticated && user?.full_name ? user.full_name : '');
  const email = emailInput !== null ? emailInput : (isAuthenticated && user?.email ? user.email : '');
  const [subject, setSubject] = useState('Track a shipment');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState(null);
  const [myInquiries, setMyInquiries] = useState([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);

  const loadMyInquiries = async () => {
    if (!isAuthenticated) return;
    setInquiriesLoading(true);
    try {
      const list = await fetchUserInquiries();
      setMyInquiries(list || []);
    } catch {
      // Non-critical
    } finally {
      setInquiriesLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      loadMyInquiries();
    } else {
      setMyInquiries([]);
    }
  }, [isAuthenticated]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (!fullName.trim() || fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    const emailTrim = email.trim();
    if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailTrim)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!message.trim() || message.trim().length < 5) {
      setError('Please describe how our freight team can help (minimum 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitContactInquiry({
        full_name: fullName.trim(),
        email: emailTrim,
        subject,
        message: message.trim(),
      });
      setSubmittedTicket(res.inquiry || {
        ticket_ref: `INQ-${new Date().getFullYear()}-001`,
        subject,
        email: emailTrim,
      });
      setMessage('');
      if (isAuthenticated) {
        loadMyInquiries();
      }
    } catch (err) {
      setError(err.message || 'Unable to send your message right now. Please email support@adminsearoute.com.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="contact-page-shell">
      {/* Executive Ocean Ship Hero Banner */}
      <section className="contact-hero-banner">
        <div className="contact-hero-inner">
          <h1 className="contact-hero-title">Talk to our team</h1>
          <p className="contact-hero-subtitle">
            Have a question about freight rates, routes, or an active shipment?
          </p>
        </div>
      </section>

      {/* Main Content Two-Column Section */}
      <div className="contact-main-container">
        <div className="contact-main-grid">
          {/* Left Column: Direct Support & Headquarters */}
          <div className="contact-left-column">
            <div className="contact-direct-list">
              <div className="contact-direct-item">
                <div className="contact-icon-tile">
                  <Phone size={18} />
                </div>
                <div>
                  <div className="contact-direct-label">Call us</div>
                  <div className="contact-direct-value">+1 (800) 555-0194 • Available 24/7</div>
                </div>
              </div>

              <div className="contact-direct-item">
                <div className="contact-icon-tile">
                  <Mail size={18} />
                </div>
                <div>
                  <div className="contact-direct-label">Email us</div>
                  <div className="contact-direct-value">
                    <a href="mailto:support@adminsearoute.com" className="contact-direct-link">
                      support@adminsearoute.com
                    </a>{' '}
                    • Available 24/7
                  </div>
                </div>
              </div>

              <div className="contact-direct-item">
                <div className="contact-icon-tile">
                  <MapPin size={18} />
                </div>
                <div>
                  <div className="contact-direct-label">Headquarters</div>
                  <div className="contact-direct-value">
                    18th Floor, One BKC, C-Wing, Bandra Kurla Complex, Mumbai, Maharashtra 400051
                  </div>
                </div>
              </div>

              <div className="contact-direct-item">
                <div className="contact-icon-tile">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <div className="contact-direct-label">Shipment Assistance &amp; Support</div>
                  <div className="contact-direct-value">
                    Assistance with shipment bookings, freight quotations, route inquiries, and customs documentation.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Inquiry Form Card */}
          <div className="contact-form-card">
            {submittedTicket ? (
              <div className="contact-success-state">
                <div className="contact-success-icon">
                  <CheckCircle2 size={30} />
                </div>
                <h2 className="contact-success-title">Message Sent to Our Team</h2>
                <p className="contact-success-desc">
                  Thank you for contacting SeaRoute Maritime Logistics. Your inquiry has been logged under ticket{' '}
                  <strong className="font-mono text-navy">{submittedTicket.ticket_ref}</strong> for{' '}
                  <strong>{submittedTicket.subject}</strong>. Our operations team will reply to{' '}
                  <strong>{submittedTicket.email}</strong> shortly.
                </p>
                <div className="contact-success-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSubmittedTicket(null)}
                  >
                    Send Another Message
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => onBackToHome && onBackToHome()}
                  >
                    Return to Home
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="contact-form-body" noValidate>
                {error && <div className="alert-banner alert-danger">{error}</div>}

                <div className="form-group">
                  <label htmlFor="contact-full-name">Full name</label>
                  <input
                    id="contact-full-name"
                    type="text"
                    className="input-field"
                    placeholder="Your name"
                    value={fullName}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="contact-email">Email</label>
                  <input
                    id="contact-email"
                    type="email"
                    className="input-field"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmailInput(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="contact-subject">Subject</label>
                  <select
                    id="contact-subject"
                    className="input-field"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  >
                    {SUBJECT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="contact-message">Message</label>
                  <textarea
                    id="contact-message"
                    rows={5}
                    className="input-field contact-textarea"
                    placeholder="How can we help?"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn-primary contact-submit-btn"
                  disabled={submitting}
                >
                  {submitting ? <Loader2 size={16} className="icon-spin" /> : <ArrowRight size={16} />}
                  <span>{submitting ? 'Sending message...' : 'Send message'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Signed-in User Inquiries & Admin Replies */}
        {isAuthenticated && (
          <section className="card-box mt-4" style={{ marginTop: '32px' }}>
            <div className="card-box-header">
              <div>
                <h2 className="card-box-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MessageSquare size={18} color="#1769AA" />
                  <span>Your Inquiries &amp; Team Replies</span>
                </h2>
                <p className="card-box-subtitle">
                  Track status and responses from SeaRoute Operations Desk on your submitted messages.
                </p>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={loadMyInquiries}>
                Refresh
              </button>
            </div>

            {inquiriesLoading ? (
              <div className="loading-state">Loading your inquiries...</div>
            ) : myInquiries.length === 0 ? (
              <div className="empty-state-notice">No messages sent yet. Use the form above anytime to contact our team.</div>
            ) : (
              <div className="contact-inquiries-list">
                {myInquiries.map((inq) => {
                  const isReplied = Boolean((inq.admin_reply || '').trim());
                  return (
                    <div key={inq.ticket_ref} className="contact-inquiry-history-card">
                      <div className="cih-top-row">
                        <div className="cih-title-group">
                          <span className="font-mono font-bold text-navy">{inq.ticket_ref}</span>
                          <span className="cih-subject">{inq.subject}</span>
                        </div>
                        <span className={`status-badge ${isReplied ? 'status-approved' : 'status-pending'}`}>
                          {isReplied ? 'Replied' : 'Open'}
                        </span>
                      </div>
                      <p className="cih-user-msg">{inq.message}</p>
                      {isReplied && (
                        <div className="cih-admin-reply">
                          <div className="cih-reply-header">
                            <strong>Reply from {inq.replied_by || 'Operations Desk'}</strong>
                            {inq.replied_at && (
                              <span>{new Date(inq.replied_at).toLocaleString()}</span>
                            )}
                          </div>
                          <p>{inq.admin_reply}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
