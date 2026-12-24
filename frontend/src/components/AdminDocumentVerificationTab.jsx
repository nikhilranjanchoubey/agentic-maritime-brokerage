import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Eye,
  Download,
  CheckCircle2,
  XCircle,
  History,
  FileText,
  ExternalLink,
  X,
  Ban,
} from 'lucide-react';
import {
  fetchAdminDocumentVerifications,
  fetchAdminBookingDocumentDossier,
  reviewAdminDocument,
  fetchProtectedDocumentBlob,
  updateBookingHsCode,
} from '../services/api';
import { formatFileSize, getDocStatusBadgeMeta } from './PdfUploadCard';

const FILTER_OPTIONS = [
  { key: 'ALL', label: 'All Bookings' },
  { key: 'NEEDS_REVIEW', label: 'Needs Review' },
  { key: 'ACTION_REQUIRED', label: 'Action Required' },
  { key: 'DOCUMENTS_APPROVED', label: 'Docs Approved' },
  { key: 'PENDING_BOOKING', label: 'Pending Booking' },
];

function formatDocSummaryBadge(status, bookingStatus = '') {
  const bLow = String(bookingStatus || '').trim().toLowerCase();
  const s = String(status || 'PENDING_UPLOAD').toUpperCase();
  if (bLow === 'cancelled' || s === 'CANCELLED') return { label: 'Cancelled', tone: 'rejected' };
  if (bLow === 'rejected' || s === 'BOOKING_REJECTED') return { label: 'Rejected', tone: 'rejected' };
  if (s === 'DOCUMENTS_APPROVED') return { label: 'Docs Approved', tone: 'approved' };
  if (s === 'ACTION_REQUIRED') return { label: 'Action Required', tone: 'rejected' };
  if (s === 'DOCUMENTS_UNDER_REVIEW') return { label: 'Under Review', tone: 'review' };
  return { label: 'Pending Upload', tone: 'neutral' };
}

export default function AdminDocumentVerificationTab({
  initialBookingId = '',
  refreshKey = 0,
  onBookingDecisionComplete,
}) {
  const [queue, setQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [selectedBookingId, setSelectedBookingId] = useState(initialBookingId || '');
  const [dossier, setDossier] = useState(null);
  const [dossierLoading, setDossierLoading] = useState(false);

  const [showHsEditor, setShowHsEditor] = useState(false);
  const [rejectingDocId, setRejectingDocId] = useState(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSavingId, setReviewSavingId] = useState(null);
  const [expandedHistoryType, setExpandedHistoryType] = useState(null);

  const [hsDraft, setHsDraft] = useState('');
  const [hsReason, setHsReason] = useState('');
  const [hsSaving, setHsSaving] = useState(false);

  const [previewDoc, setPreviewDoc] = useState(null);

  const loadQueue = useCallback(async (f = filterStatus, q = search) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchAdminDocumentVerifications(f, q);
      const list = res.verifications || [];
      setQueue(list);
      setSelectedBookingId((prev) => {
        if (prev && list.some((b) => b.booking_id === prev)) return prev;
        return list[0]?.booking_id || '';
      });
    } catch (err) {
      setError(err.message || 'Failed to load document verification queue.');
    } finally {
      setLoading(false);
    }
  }, [filterStatus, search]);

  const loadDossier = useCallback(async (bookingId) => {
    if (!bookingId) {
      setDossier(null);
      return;
    }
    setDossierLoading(true);
    try {
      const res = await fetchAdminBookingDocumentDossier(bookingId);
      setDossier(res);
      setHsDraft(res?.booking?.hs_code || '');
    } catch (err) {
      setError(err.message || 'Failed to load booking verification dossier.');
    } finally {
      setDossierLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue(filterStatus, search);
  }, [filterStatus, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialBookingId) {
      setSelectedBookingId(initialBookingId);
    }
  }, [initialBookingId]);

  useEffect(() => {
    if (selectedBookingId) {
      setRejectingDocId(null);
      setReviewComment('');
      setShowHsEditor(false);
      loadDossier(selectedBookingId);
    } else {
      setDossier(null);
    }
  }, [selectedBookingId, refreshKey, loadDossier]);

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) URL.revokeObjectURL(previewDoc.blobUrl);
    };
  }, [previewDoc]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 5000);
    return () => clearTimeout(t);
  }, [error]);

  const handleReviewDecision = async (doc, decision, commentText = '') => {
    setError('');
    setNotice('');
    if (['REJECT', 'REQUEST_CORRECTION'].includes(decision) && !commentText.trim()) {
      setError('A clear reason comment is required when rejecting or requesting a corrected document.');
      return;
    }

    setReviewSavingId(doc.id);
    try {
      const res = await reviewAdminDocument(doc.id, decision, commentText.trim());
      setNotice(res.message || `${doc.label} updated.`);
      setRejectingDocId(null);
      setReviewComment('');
      await Promise.all([loadDossier(selectedBookingId), loadQueue(filterStatus, search)]);
      if (onBookingDecisionComplete) onBookingDecisionComplete();
    } catch (err) {
      setError(err.message || 'Failed to save document review decision.');
    } finally {
      setReviewSavingId(null);
    }
  };

  const handlePreview = async (doc) => {
    try {
      const { blobUrl, filename } = await fetchProtectedDocumentBlob(doc.id, true);
      setPreviewDoc((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return { title: `${doc.label} — ${doc.original_filename || filename}`, blobUrl };
      });
    } catch (err) {
      setError(err.message || 'Unable to open PDF preview.');
    }
  };

  const handleDownload = async (doc) => {
    try {
      const { blobUrl, filename } = await fetchProtectedDocumentBlob(doc.id, false);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = doc.original_filename || filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    } catch (err) {
      setError(err.message || 'Unable to download PDF.');
    }
  };

  const handleSaveOrRequestHs = async (requestOnly = false) => {
    if (!dossier?.booking?.booking_id) return;
    setError('');
    setNotice('');
    setHsSaving(true);
    try {
      const res = await updateBookingHsCode(
        dossier.booking.booking_id,
        requestOnly ? '' : hsDraft.trim(),
        requestOnly ? (hsReason.trim() || 'Please submit HS Code for customs verification.') : ''
      );
      setNotice(res.message || 'HS Code updated.');
      setHsReason('');
      setShowHsEditor(false);
      await Promise.all([loadDossier(selectedBookingId), loadQueue(filterStatus, search)]);
    } catch (err) {
      setError(err.message || 'Failed to update HS Code.');
    } finally {
      setHsSaving(false);
    }
  };

  const b = dossier?.booking;
  const docs = dossier?.documents || [];
  const summary = dossier?.summary || {};
  const bStatusLow = String(b?.booking_status || '').trim().toLowerCase();
  const isClosedBooking = bStatusLow === 'cancelled' || bStatusLow === 'rejected';
  const docBadge = formatDocSummaryBadge(summary.document_verification_status, b?.booking_status);

  return (
    <div className="admin-section">
      <div className="section-header-block header-flex">
        <div>
          <h2>Document Verification</h2>
          <p className="section-desc">
            Review and verify uploaded shipment PDF documents.
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm btn-with-icon"
          onClick={() => {
            loadQueue(filterStatus, search);
            if (selectedBookingId) loadDossier(selectedBookingId);
          }}
        >
          <RefreshCw size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="alert-banner alert-danger">{error}</div>}
      {notice && <div className="alert-banner alert-success">{notice}</div>}

      {/* Clean Filter & Search Toolbar */}
      <div className="shipment-toolbar-card">
        <div className="shipment-toolbar-top">
          <div className="shipment-search-input-wrap">
            <Search size={16} className="shipment-search-icon" />
            <input
              type="text"
              className="input-field shipment-search-input"
              placeholder="Search Booking ID, Shipper, Origin, or Destination..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadQueue(filterStatus, search)}
            />
          </div>
          <button type="button" className="btn-primary btn-sm" onClick={() => loadQueue(filterStatus, search)}>
            Search
          </button>
        </div>

        <div className="shipment-toolbar-bottom">
          <div className="segmented-filter-track" role="group" aria-label="Document verification filter">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`segmented-filter-btn ${filterStatus === opt.key ? 'active' : ''}`}
                onClick={() => setFilterStatus(opt.key)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="shipment-sort-tag">{queue.length} Booking{queue.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {/* Master-Detail Split Workspace */}
      <div className="adv-workspace-grid mt-3">
        {/* Left Submissions Queue */}
        <div className="adv-queue-panel card-box">
          <h3 className="adv-panel-heading">Submissions ({queue.length})</h3>
          {loading ? (
            <div className="loading-state">Loading submissions...</div>
          ) : queue.length === 0 ? (
            <div className="empty-state-notice">No bookings match this filter.</div>
          ) : (
            <div className="adv-queue-list">
              {queue.map((item) => {
                const isSel = item.booking_id === selectedBookingId;
                const dSum = item.document_summary || {};
                const dv = formatDocSummaryBadge(item.document_verification_status || dSum.document_verification_status, item.booking_status);

                return (
                  <button
                    key={item.booking_id}
                    type="button"
                    className={`adv-queue-card ${isSel ? 'is-selected' : ''}`}
                    onClick={() => setSelectedBookingId(item.booking_id)}
                  >
                    <div className="aqc-top">
                      <span className="font-mono font-bold text-navy">{item.booking_id}</span>
                      <span className={`doc-ver-badge tone-${dv.tone}`}>{dv.label}</span>
                    </div>
                    <div className="aqc-lane">{item.origin} → {item.destination}</div>
                    <div className="aqc-meta">
                      <span>{item.shipper_name || item.user_email}</span>
                      <span>{dSum.uploaded_count || 0}/4 PDFs • {item.booking_status}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Dossier */}
        <div className="adv-dossier-panel card-box">
          {!selectedBookingId ? (
            <div className="empty-state-notice">Select a booking from the list to review its documents.</div>
          ) : dossierLoading || !b ? (
            <div className="loading-state">Loading verification dossier...</div>
          ) : (
            <div className="adv-dossier-content">
              {/* Clean Top Header */}
              <div className="adv-dossier-header">
                <div className="adv-ref-row">
                  <h3 className="adv-dossier-title font-mono">{b.booking_id}</h3>
                  {!isClosedBooking && (
                    <span className={`doc-ver-badge tone-${docBadge.tone}`}>{docBadge.label}</span>
                  )}
                  <span className={`status-badge ${b.booking_status === 'Approved' ? 'status-approved' : isClosedBooking ? 'status-rejected' : 'status-pending'}`}>
                    Booking: {b.booking_status}
                  </span>
                </div>
                <p className="text-muted text-xs" style={{ margin: '4px 0 0' }}>
                  {b.shipper_name} ({b.user_email}{b.contact_phone ? ` • ${b.contact_phone}` : ''}) • Submitted {b.created_at}
                </p>
              </div>

              {/* Clean 4-Cell Summary Strip */}
              <div className="admin-breakdown-summary-strip">
                <div>
                  <span className="abs-label">Corridor</span>
                  <strong>{b.origin} → {b.destination}</strong>
                </div>
                <div>
                  <span className="abs-label">Cargo &amp; Weight</span>
                  <strong>
                    {b.cargo_type} ({b.containers} TEU)
                    {b.cargo_weight_kg ? ` • ${Number(b.cargo_weight_kg).toLocaleString()} kg` : ''}
                  </strong>
                  <div className="text-xs text-muted">{b.cargo_desc}</div>
                </div>
                <div>
                  <span className="abs-label">HS Code</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong className="font-mono">{b.hs_code || 'Not provided'}</strong>
                    {!isClosedBooking && (
                      <button
                        type="button"
                        className="puc-history-toggle"
                        onClick={() => setShowHsEditor((p) => !p)}
                      >
                        {showHsEditor ? 'Close' : 'Edit / Request'}
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <span className="abs-label">Incoterm &amp; Invoice</span>
                  <strong>{b.incoterm || 'CIF'}{b.invoice_number ? ` • ${b.invoice_number}` : ''}</strong>
                </div>
              </div>

              {/* Collapsible Optional HS Code Editor */}
              {!isClosedBooking && showHsEditor && (
                <div className="adv-hs-bar">
                  <input
                    type="text"
                    className="input-field font-mono"
                    style={{ maxWidth: '170px' }}
                    placeholder="Enter HS Code"
                    value={hsDraft}
                    onChange={(e) => setHsDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    disabled={hsSaving || !hsDraft.trim()}
                    onClick={() => handleSaveOrRequestHs(false)}
                  >
                    Save HS Code
                  </button>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="Message to request HS Code from shipper"
                    value={hsReason}
                    onChange={(e) => setHsReason(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-outline btn-xs"
                    disabled={hsSaving}
                    onClick={() => handleSaveOrRequestHs(true)}
                  >
                    Request HS Code
                  </button>
                </div>
              )}

              {/* Clean Uploaded Document Cards */}
              <div className="adv-docs-list">
                <h4 className="adv-panel-heading">Shipment Documents ({docs.length})</h4>
                {docs.map((doc) => {
                  const st = String(doc.admin_status || 'NOT_UPLOADED').toUpperCase();
                  const badge = getDocStatusBadgeMeta(st);
                  const BadgeIcon = badge.Icon;
                  const hasFile = Number(doc.version || 0) > 0;
                  const isBusy = reviewSavingId === doc.id;
                  const isDocFinalized = st === 'ADMIN_APPROVED' || st === 'NOT_REQUIRED';
                  const versionsList = Array.isArray(doc.versions) ? doc.versions : [];

                  return (
                    <div key={doc.id || doc.document_type} className={`adv-doc-card tone-${badge.tone}`}>
                      <div className="adv-doc-top">
                        <div>
                          <div className="puc-title-row">
                            <span className="puc-name">{doc.label}</span>
                          </div>
                          {hasFile ? (
                            <div className="text-xs text-muted">
                              <FileText size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                              <strong>{doc.original_filename}</strong> ({formatFileSize(doc.file_size_bytes)}) •{' '}
                              {doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleString() : '—'}
                            </div>
                          ) : (
                            <div className="text-xs text-muted">
                              {isClosedBooking ? 'No PDF uploaded (booking closed).' : 'No PDF uploaded yet.'}
                            </div>
                          )}
                        </div>

                        <span className={`doc-ver-badge tone-${isClosedBooking && st === 'NOT_UPLOADED' ? 'neutral' : badge.tone}`}>
                          <BadgeIcon size={13} />
                          <span>{isClosedBooking && st === 'NOT_UPLOADED' ? 'Closed' : badge.label}</span>
                        </span>
                      </div>

                      {doc.reviewed_at && (
                        <div className={`puc-admin-comment ${st === 'REJECTED' ? 'is-rejected' : ''}`}>
                          <strong>{st === 'REJECTED' ? 'Rejection Reason:' : 'Admin Note:'}</strong> {doc.admin_comment || '—'}{' '}
                          <span className="puc-reviewer-meta">
                            • {doc.reviewer_name || 'Administrator'} ({new Date(doc.reviewed_at).toLocaleString()})
                          </span>
                        </div>
                      )}

                      {(hasFile || (!isClosedBooking && !isDocFinalized)) && (
                        <div className="adv-doc-actions-row">
                          {hasFile && (
                            <>
                              <button type="button" className="btn-outline btn-xs" onClick={() => handlePreview(doc)}>
                                <Eye size={13} />
                                <span>Preview</span>
                              </button>
                              <button type="button" className="btn-outline btn-xs" onClick={() => handleDownload(doc)}>
                                <Download size={13} />
                                <span>Download</span>
                              </button>
                            </>
                          )}

                          {!isClosedBooking && hasFile && !isDocFinalized && (
                            <button
                              type="button"
                              className="btn-success btn-xs"
                              disabled={isBusy}
                              onClick={() => handleReviewDecision(doc, 'APPROVE', 'Verified by administrator.')}
                            >
                              <CheckCircle2 size={13} />
                              <span>{isBusy ? 'Saving...' : 'Approve'}</span>
                            </button>
                          )}

                          {!isClosedBooking && !isDocFinalized && (
                            <button
                              type="button"
                              className="btn-danger btn-xs"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingDocId(rejectingDocId === doc.id ? null : doc.id);
                                setReviewComment('');
                              }}
                            >
                              <XCircle size={13} />
                              <span>{hasFile ? 'Reject' : 'Request Upload'}</span>
                            </button>
                          )}

                          {!isClosedBooking && !isDocFinalized && (
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              disabled={isBusy}
                              onClick={() => handleReviewDecision(doc, 'NOT_REQUIRED', 'Marked Not Required by administrator.')}
                            >
                              <Ban size={12} />
                              <span>Not Required</span>
                            </button>
                          )}
                        </div>
                      )}

                      {!isClosedBooking && !isDocFinalized && rejectingDocId === doc.id && (
                        <div className="adv-reject-composer">
                          <label htmlFor={`rej-reason-${doc.id}`} className="text-xs font-bold">
                            Mandatory Reason / Correction Instructions *
                          </label>
                          <textarea
                            id={`rej-reason-${doc.id}`}
                            rows={2}
                            className="input-field"
                            placeholder="Explain what needs to be corrected or uploaded..."
                            value={reviewComment}
                            onChange={(e) => setReviewComment(e.target.value)}
                          />
                          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              onClick={() => {
                                setRejectingDocId(null);
                                setReviewComment('');
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn-danger btn-xs"
                              disabled={isBusy || !reviewComment.trim()}
                              onClick={() => handleReviewDecision(doc, 'REJECT', reviewComment)}
                            >
                              {isBusy ? 'Submitting...' : 'Submit Rejection'}
                            </button>
                          </div>
                        </div>
                      )}

                      {versionsList.length > 1 && (
                        <div className="puc-history-section">
                          <button
                            type="button"
                            className="puc-history-toggle"
                            onClick={() =>
                              setExpandedHistoryType(
                                expandedHistoryType === doc.document_type ? null : doc.document_type
                              )
                            }
                          >
                            <History size={13} />
                            <span>
                              {expandedHistoryType === doc.document_type
                                ? 'Hide Version History'
                                : `Version History (${versionsList.length})`}
                            </span>
                          </button>
                          {expandedHistoryType === doc.document_type && (
                            <ul className="puc-history-list">
                              {versionsList.map((v) => (
                                <li key={v.id} className="puc-history-item">
                                  <div>
                                    <span className="puc-ver-pill">v{v.version}</span>{' '}
                                    <strong>{v.original_filename}</strong> ({formatFileSize(v.file_size_bytes)})
                                    <div className="text-muted text-xs">
                                      {v.admin_status}
                                      {v.admin_comment ? ` • "${v.admin_comment}"` : ''}
                                      {v.reviewer_name ? ` • By ${v.reviewer_name}` : ''}
                                    </div>
                                  </div>
                                  <button type="button" className="btn-outline btn-xs" onClick={() => handleDownload(v)}>
                                    <Download size={12} />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Inline Authenticated PDF Preview Modal */}
      {previewDoc && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 20000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewDoc(null);
          }}
        >
          <div className="modal-dialog modal-dialog-wide pdf-preview-modal" style={{ zIndex: 20001 }}>
            <div className="modal-header">
              <div className="modal-title" style={{ fontSize: '15px' }}>{previewDoc.title}</div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <a
                  href={previewDoc.blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-outline btn-xs"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ExternalLink size={12} />
                  <span>Open Tab</span>
                </a>
                <button type="button" className="modal-close-btn" onClick={() => setPreviewDoc(null)} aria-label="Close preview">
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="pdf-preview-frame-wrap">
              <iframe title={previewDoc.title} src={previewDoc.blobUrl} className="pdf-preview-iframe" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
