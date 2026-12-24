import React, { useState, useEffect, useRef } from 'react';
import { Star } from 'lucide-react';
import { fetchShipmentDetails, submitDeliveryReview } from '../services/api';
import { useAuth } from '../context/AuthContext';

export const MAIN_MILESTONES_DIRECT = [
  'Booking Request Submitted',
  'Booking Confirmed',
  'Cargo Received at Origin Terminal (Gate-In)',
  'Loaded & Vessel Departed from Origin Port',
  'Arrived at Destination Port & Discharged',
  'Shipment Released & Delivered'
];

export const MAIN_MILESTONES_TRANSSHIPMENT = [
  'Booking Request Submitted',
  'Booking Confirmed',
  'Cargo Received at Origin Terminal (Gate-In)',
  'Loaded & Vessel Departed from Origin Port',
  'Transshipment Completed',
  'Arrived at Destination Port & Discharged',
  'Shipment Released & Delivered'
];

export const TRANSSHIPMENT_SUB_EVENTS = [
  'Vessel Arrived at Transshipment Port',
  'Container Discharged at Transshipment Terminal',
  'Container Loaded onto Connecting Vessel',
  'Connecting Vessel Departed'
];

export const UNIFIED_MAIN_MILESTONES = [
  'Booking Request Submitted',
  'Booking Confirmed',
  'Cargo Received at Origin Terminal (Gate-In)',
  'Loaded & Vessel Departed from Origin Port',
  'Transshipment Completed',
  'Arrived at Destination Port & Discharged',
  'Shipment Released & Delivered'
];

// Backward-compatible exports
export const DIRECT_MILESTONES = MAIN_MILESTONES_DIRECT;
export const TRANSSHIPMENT_MILESTONES = MAIN_MILESTONES_TRANSSHIPMENT;

export function resolveIntermediatePort(booking) {
  const raw = (booking?.intermediate_port || '').trim();
  if (
    !raw ||
    raw.toLowerCase().includes('transshipment port') ||
    raw.toLowerCase() === 'transshipment hub' ||
    raw.toLowerCase() === 'transshipment'
  ) {
    const orig = (booking?.origin || '').toLowerCase();
    const dest = (booking?.destination || '').toLowerCase();
    if (orig.includes('auckland') || dest.includes('auckland') || orig.includes('singapore') || dest.includes('singapore')) {
      return 'Singapore';
    }
    return 'Colombo';
  }
  let base = raw;
  for (const suffix of [' Port Terminal', ' Terminal', ' Port', ' port', ' terminal']) {
    if (base.endsWith(suffix)) {
      base = base.substring(0, base.length - suffix.length).trim();
    }
  }
  return base || 'Colombo';
}

export function isSystemBoilerplate(remarks) {
  if (!remarks || !remarks.trim()) return true;
  const r = remarks.toLowerCase();
  return (
    r.includes('shipment booking request submitted') ||
    r.includes('awaiting administrator review') ||
    r.includes('awaiting port administrator') ||
    r.includes('booking approved by the port administrator') ||
    r.includes('booking approved by admin') ||
    r.includes('system update') ||
    r.includes('loaded container entered') ||
    r.includes('container safely stowed') ||
    r.includes('vessel departed from') ||
    r.includes('vessel berthed at') ||
    r.includes('container discharged at') ||
    r.includes('container loaded onto') ||
    r.includes('connecting vessel departed') ||
    r.includes('container discharged from vessel') ||
    r.includes('container exited') ||
    r.includes('cargo safely delivered') ||
    r.includes('shipment status transitioned to') ||
    r.includes('booking submitted')
  );
}

export function formatMilestoneTimestamp(dateStr) {
  if (!dateStr || dateStr === '—') return null;
  try {
    const raw = String(dateStr).trim();
    if (!raw) return null;

    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
    const cleanStr = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const utcStr = cleanStr.endsWith('Z') || cleanStr.includes('+') ? cleanStr : `${cleanStr}Z`;
    const d = new Date(utcStr);

    if (isNaN(d.getTime())) {
      return raw;
    }

    const optionsDate = {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata'
    };
    const formattedDate = new Intl.DateTimeFormat('en-GB', optionsDate).format(d);

    if (isDateOnly) {
      return `${formattedDate} · Time unavailable`;
    }

    const optionsTime = {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    };
    const formattedTime = new Intl.DateTimeFormat('en-US', optionsTime).format(d);

    return `${formattedDate} · ${formattedTime} IST`;
  } catch {
    return dateStr;
  }
}

export function normalizeStatusName(status, remarks = '', bookingStatus = '') {
  const s = (status || '').trim();
  const sl = s.toLowerCase();

  if (sl === 'order placed' || sl === 'order submitted' || sl === 'pending approval' || sl === 'booking request submitted') {
    if (remarks && remarks.toLowerCase().includes('approved') && !remarks.toLowerCase().includes('awaiting')) {
      return 'Booking Confirmed';
    }
    return 'Booking Request Submitted';
  }
  if (sl === 'booking approved' || sl === 'approved' || sl === 'approved - ready for dispatch' || sl === 'booking confirmed') {
    return 'Booking Confirmed';
  }
  if (
    sl === 'cargo received at origin terminal (gate-in)' ||
    sl === 'container received at origin terminal (gate-in)' ||
    sl === 'cargo received at port' ||
    sl === 'cargo received at origin port' ||
    sl === 'cargo received' ||
    sl === 'gate-in'
  ) {
    return 'Cargo Received at Origin Terminal (Gate-In)';
  }

  // Transshipment sub-events
  if (sl === 'vessel arrived at transshipment port' || sl === 'arrived at transshipment port') {
    return 'Vessel Arrived at Transshipment Port';
  }
  if (sl === 'container discharged at transshipment terminal' || sl === 'discharged at transshipment terminal') {
    return 'Container Discharged at Transshipment Terminal';
  }
  if (sl === 'container loaded onto connecting vessel' || sl === 'loaded onto connecting vessel') {
    return 'Container Loaded onto Connecting Vessel';
  }
  if (sl === 'connecting vessel departed') {
    return 'Connecting Vessel Departed';
  }
  if (sl === 'transshipment completed' || sl === 'transshipment in progress' || sl === 'transshipment') {
    return 'Transshipment Completed';
  }

  if (
    sl === 'loaded & vessel departed from origin port' ||
    sl === 'container loaded onto vessel' ||
    sl === 'loaded onto vessel' ||
    sl === 'container loaded' ||
    sl === 'vessel departed from origin port' ||
    sl === 'in transit' ||
    sl === 'in ocean transit' ||
    sl === 'departed origin'
  ) {
    return 'Loaded & Vessel Departed from Origin Port';
  }

  if (
    sl === 'arrived at destination port & discharged' ||
    sl === 'vessel arrived at destination port' ||
    sl === 'arrived at destination port' ||
    sl === 'vessel arrived' ||
    sl === 'container discharged at destination terminal' ||
    sl === 'container discharged' ||
    sl === 'discharged at terminal'
  ) {
    return 'Arrived at Destination Port & Discharged';
  }

  if (
    sl === 'shipment released & delivered' ||
    sl === 'container released from destination terminal (gate-out)' ||
    sl === 'released from destination terminal' ||
    sl === 'gate-out' ||
    sl === 'released from terminal' ||
    sl === 'shipment delivered to final destination' ||
    sl === 'delivered' ||
    sl === 'delivered to consignee'
  ) {
    return 'Shipment Released & Delivered';
  }

  if (sl.includes('cancel')) {
    return 'Booking Cancelled';
  }
  if (sl.includes('reject')) {
    return 'Booking Rejected';
  }
  return s;
}

export function getMilestoneLocation(stageName, booking) {
  const origin = (booking?.origin || 'Origin Port').trim();
  const dest = (booking?.destination || 'Destination Port').trim();
  const baseInter = resolveIntermediatePort(booking);
  const deliv = (booking?.delivery_address || `${dest} Consignee Facility`).trim();

  const locMap = {
    'Booking Request Submitted': 'Online Booking System',
    'Booking Confirmed': 'SeaRoute Booking System',
    'Cargo Received at Origin Terminal (Gate-In)': `${origin} Port Terminal`,
    'Container Received at Origin Terminal (Gate-In)': `${origin} Port Terminal`,
    'Loaded & Vessel Departed from Origin Port': `${origin} Port`,
    'Container Loaded onto Vessel': `${origin} Port`,
    'Vessel Departed from Origin Port': `${origin} Port`,
    'Transshipment Completed': `${baseInter} Port`,
    'Vessel Arrived at Transshipment Port': `${baseInter} Port`,
    'Container Discharged at Transshipment Terminal': `${baseInter} Terminal`,
    'Container Loaded onto Connecting Vessel': `${baseInter} Port`,
    'Connecting Vessel Departed': `${baseInter} Port`,
    'Arrived at Destination Port & Discharged': `${dest} Port Terminal`,
    'Vessel Arrived at Destination Port': `${dest} Port`,
    'Container Discharged at Destination Terminal': `${dest} Port Terminal`,
    'Shipment Released & Delivered': deliv,
    'Container Released from Destination Terminal (Gate-Out)': `${dest} Port Gate-Out`,
    'Shipment Delivered to Final Destination': deliv
  };

  return locMap[stageName] || `${origin} → ${dest}`;
}

export default function ShipmentTrackingModal({
  isOpen,
  bookingId,
  onClose,
  onReviewSubmitted,
}) {
  const { user } = useAuth();
  const isAdminUser = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedTransshipment, setExpandedTransshipment] = useState(true);
  const [selectedRating, setSelectedRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const modalScrollRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !bookingId) return;

    let mounted = true;
    async function loadShipment() {
      setLoading(true);
      setError('');
      setSelectedRating(0);
      setHoverRating(0);
      setReviewText('');
      setReviewError('');
      try {
        const res = await fetchShipmentDetails(bookingId);
        if (mounted) {
          setData(res);
        }
      } catch (err) {
        if (mounted) {
          setError(err.message || 'Failed to retrieve shipment tracking records.');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }
    loadShipment();
    return () => {
      mounted = false;
    };
  }, [isOpen, bookingId]);

  useEffect(() => {
    if (isOpen) {
      if (modalScrollRef.current) {
        modalScrollRef.current.scrollTop = 0;
      }
      requestAnimationFrame(() => {
        if (modalScrollRef.current) {
          modalScrollRef.current.scrollTop = 0;
        }
      });
    }
  }, [isOpen, bookingId, data]);

  if (!isOpen) return null;

  const booking = data?.booking;
  const timeline = data?.timeline || [];

  const bStatus = (booking?.booking_status || '').trim();
  const dStatus = (booking?.dispatch_status || '').trim();
  const isPending = bStatus === 'Pending';
  const isApproved = bStatus === 'Approved';
  const isRejected = bStatus === 'Rejected' || timeline.some((e) => e.status.toLowerCase().includes('reject'));
  const isCancelled =
    bStatus === 'Cancelled' ||
    dStatus.toLowerCase().includes('cancelled') ||
    timeline.some((e) => e.status.toLowerCase().includes('cancel'));
  const isDelivered = dStatus === 'Shipment Released & Delivered' || dStatus === 'Shipment Delivered to Final Destination' || dStatus === 'Delivered';

  const cancelEvent = timeline.find((e) => e.status.toLowerCase().includes('cancel'));
  const rejectEvent = timeline.find((e) => e.status.toLowerCase().includes('reject'));
  const cancelledByAdmin = Boolean(
    booking?.cancelled_by_role === 'admin' ||
    dStatus.toLowerCase().includes('administrator') ||
    (cancelEvent?.remark_type || '').toLowerCase() === 'admin' ||
    ['admin', 'administrator'].includes((cancelEvent?.updated_by || '').trim().toLowerCase())
  );
  const cancelledByLabel = cancelledByAdmin
    ? (isAdminUser ? 'Booking Cancelled by You (Admin)' : 'Booking Cancelled by Admin')
    : (isAdminUser ? 'Booking Cancelled by Customer' : 'Booking Cancelled by You');

  const formatCancellationReason = (rawRemarks) => {
    const raw = (rawRemarks || '').trim();
    if (!raw) return 'This shipment booking has been cancelled.';
    const match = raw.match(/Reason:\s*(.+)$/i);
    let clean = match ? match[1].trim() : raw;
    clean = clean.replace(/^(Booking cancelled by [^.]+\.|Revised quotation declined by [^.]+\.)\s*/i, '').trim();
    if (!isAdminUser) {
      clean = clean.replace(/^Shipper declined revised admin offer\.?$/i, 'You declined revised admin offer.');
      clean = clean.replace(/^Cancelled by user request\.?$/i, 'Cancelled at your request.');
    }
    return clean || 'This shipment booking has been cancelled.';
  };
  const cleanCancelReason = isCancelled ? formatCancellationReason(cancelEvent?.remarks) : '';

  // Route characteristics
  const isTransshipment = Boolean(
    (booking?.transshipments && Number(booking.transshipments) > 0) ||
    (booking?.intermediate_port && booking.intermediate_port.trim() !== '')
  );
  const activeStageList = isTransshipment ? MAIN_MILESTONES_TRANSSHIPMENT : MAIN_MILESTONES_DIRECT;

  // Use structured milestones from backend
  let structuredMilestones = [];

  if (Array.isArray(data?.milestones) && data.milestones.length > 0) {
    structuredMilestones = data.milestones;
  } else if (booking) {
    // Client-side fallback builder matching backend logic
    const timelineByStage = {};
    timeline.forEach((evt) => {
      const normName = normalizeStatusName(evt.status, evt.remarks, bStatus);
      if (!timelineByStage[normName] || new Date(evt.timestamp || evt.created_at) > new Date(timelineByStage[normName].timestamp || timelineByStage[normName].created_at)) {
        timelineByStage[normName] = evt;
      }
    });

    const normDispatch = normalizeStatusName(dStatus, '', bStatus);
    let currentIdx = -1;
    if (isCancelled || isRejected) {
      currentIdx = -1;
    } else if (isPending) {
      currentIdx = 0;
    } else if (isApproved && (!normDispatch || normDispatch === 'Booking Confirmed' || normDispatch === 'Pending Approval')) {
      currentIdx = 1;
    } else {
      currentIdx = activeStageList.indexOf(normDispatch);
      if (currentIdx === -1) {
        currentIdx = isApproved ? 1 : 0;
      }
    }

    structuredMilestones = activeStageList.map((stageName, idx) => {
      let isCompleted = false;
      let isCurrent = false;
      let timestamp = null;
      let remarks = null;
      let updatedBy = null;

      if (!isCancelled && !isRejected && idx <= currentIdx) {
        isCompleted = true;
        isCurrent = (idx === currentIdx);
        const evt = timelineByStage[stageName];
        if (evt) {
          timestamp = evt.timestamp || evt.created_at;
          remarks = evt.remarks || null;
          updatedBy = evt.updated_by || 'System';
        } else if (idx === 0) {
          timestamp = booking.created_at;
          remarks = null;
          updatedBy = 'System';
        } else if (idx === 1 && isApproved) {
          timestamp = booking.updated_at || booking.created_at;
          remarks = null;
          updatedBy = 'Administrator';
        }
      }

      return {
        stage_number: idx + 1,
        name: stageName,
        status: isCompleted ? 'Completed' : 'Pending',
        is_completed: isCompleted,
        is_current: isCurrent,
        timestamp: timestamp,
        location: getMilestoneLocation(stageName, booking),
        remarks: remarks,
        updated_by: updatedBy
      };
    });
  }

  const completedCount = structuredMilestones.filter((m) => m.is_completed).length;
  const totalCount = structuredMilestones.length || (isTransshipment ? 7 : 6);
  const isEligibleNewCargo = Boolean(booking?.uses_pdf_verification);
  const allMilestonesCompleted = totalCount > 0 && completedCount === totalCount;
  const isFullyDelivered = isApproved && isDelivered && allMilestonesCompleted;
  const existingRating = Number(booking?.delivery_rating || 0);
  const activeStars = hoverRating || selectedRating;
  const ratingLabels = { 1: 'Poor', 2: 'Fair', 3: 'Good', 4: 'Very Good', 5: 'Excellent' };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!selectedRating || reviewSubmitting) return;
    setReviewSubmitting(true);
    setReviewError('');
    try {
      const res = await submitDeliveryReview(booking.booking_id, selectedRating, reviewText.trim());
      if (res?.booking) {
        setData((prev) => (prev ? { ...prev, booking: { ...prev.booking, ...res.booking } } : prev));
      }
      if (onReviewSubmitted) onReviewSubmitted(res?.booking);
    } catch (err) {
      setReviewError(err.message || 'Failed to submit delivery feedback.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target.classList.contains('modal-backdrop')) onClose(); }}>
      <div className="modal-card tracking-modal-card">
        {/* Fixed Header */}
        <div className="modal-header">
          <div>
            <h3 className="modal-title">Shipment Tracking & Timeline</h3>
            <span className="tracking-booking-code">{bookingId}</span>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Scrollable Container */}
        <div className="tracking-modal-scroll-body" ref={modalScrollRef}>
          {loading ? (
            <div className="loading-state">Retrieving live tracking records from database...</div>
          ) : error ? (
            <div className="alert-banner alert-danger">{error}</div>
          ) : !booking ? (
            <div className="empty-state-notice">Shipment records could not be found.</div>
          ) : (
            <div className="tracking-modal-body">
              {/* Shipment Overview Header */}
              <div className="tracking-summary-card">
                <div className="tracking-corridor-row">
                  <div className="t-port">
                    <span className="t-label">Origin Port</span>
                    <span className="t-val">{booking.origin}</span>
                  </div>
                  <div className="t-arrow">➔</div>
                  <div className="t-port">
                    <span className="t-label">Destination Port</span>
                    <span className="t-val">{booking.destination}</span>
                  </div>
                </div>

                <div className="tracking-meta-grid">
                  <div className="t-meta-item">
                    <span className="t-meta-label">Shipper</span>
                    <span className="t-meta-val">
                      {booking.shipper_name || 'Shipper'}
                      <div className="text-muted text-xs font-normal">{booking.user_email}</div>
                    </span>
                  </div>

                  <div className="t-meta-item">
                    <span className="t-meta-label">Cargo Details</span>
                    <span className="t-meta-val">
                      {booking.containers} TEU • {booking.cargo_type}
                      {booking.cargo_desc ? <div className="text-muted text-xs font-normal">{booking.cargo_desc}</div> : null}
                    </span>
                  </div>

                  <div className="t-meta-item">
                    <span className="t-meta-label">Booking Status</span>
                    <span className={`tracking-status-text ${
                      isPending ? 'status-color-pending' :
                      isApproved ? 'status-color-approved' :
                      isCancelled ? 'status-color-cancelled' :
                      isRejected ? 'status-color-rejected' : 'status-color-info'
                    }`}>
                      {isCancelled ? 'Cancelled' : isRejected ? 'Rejected' : isApproved ? 'Approved' : bStatus || 'Pending'}
                    </span>
                  </div>

                  <div className="t-meta-item">
                    <span className="t-meta-label">Current Dispatch Status</span>
                    <span className={`tracking-status-text ${
                      isCancelled ? 'status-color-cancelled' :
                      isDelivered ? 'status-color-approved' :
                      'status-color-dispatch'
                    }`}>
                      {isCancelled ? cancelledByLabel : isRejected ? 'Rejected' : normalizeStatusName(dStatus) || (isApproved ? 'Booking Confirmed' : 'Booking Request Submitted')}
                    </span>
                  </div>

                  <div className="t-meta-item">
                    <span className="t-meta-label">{isAdminUser ? 'Route Reference' : 'Transit & Customs'}</span>
                    <span className="t-meta-val">
                      {isAdminUser ? (
                        <span className="font-mono">{booking.route_id || 'R-DIR'} ({booking.transit_days} Days)</span>
                      ) : (
                        <span>
                          {booking.transit_days} Days • {booking.incoterm || 'CIF'}
                          {booking.hs_code ? <div className="text-muted text-xs font-mono">HS {booking.hs_code}{booking.invoice_number ? ` • ${booking.invoice_number}` : ''}</div> : null}
                        </span>
                      )}
                    </span>
                  </div>

                  <div className="t-meta-item">
                    <span className="t-meta-label">Total Price</span>
                    <span className="t-meta-val font-bold text-navy">${Number(booking.freight_usd || 0).toLocaleString()}</span>
                  </div>

                  {booking.intermediate_port && (
                    <div className="t-meta-item full-span">
                      <span className="t-meta-label">Intermediate Transshipment Hub</span>
                      <span className="t-meta-val highlight-port">{resolveIntermediatePort(booking)} Port</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Cancellation or Rejection Notice */}
              {isCancelled && (
                <div className="alert-banner alert-danger" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div><strong>{cancelledByLabel}</strong></div>
                  <div><strong>Reason:</strong> {cleanCancelReason}</div>
                  <div className="text-xs text-muted">Recorded: {formatMilestoneTimestamp(cancelEvent?.timestamp || booking.updated_at)}</div>
                </div>
              )}
              {isRejected && (
                <div className="alert-banner alert-danger">
                  <strong>Booking Rejected:</strong>{' '}
                  {(rejectEvent?.remarks || 'This shipment request was rejected by Admin.').replace(/by\s+(the\s+)?Port Administrator/gi, 'by Admin')}
                  <div className="text-xs text-muted mt-1">Recorded: {formatMilestoneTimestamp(rejectEvent?.timestamp || booking.updated_at)}</div>
                </div>
              )}

              {/* Post-Delivery Rating & Feedback (New bookings only, after all milestones delivered) */}
              {isEligibleNewCargo && isFullyDelivered && (!isAdminUser || existingRating > 0) && (
                <div className="delivery-review-card">
                  {existingRating > 0 ? (
                    <div>
                      <div className="drc-header">
                        <div>
                          <div className="drc-title">
                            {isAdminUser ? 'Customer Delivery Rating' : 'Your Delivery Rating'}
                          </div>
                          {booking.delivery_reviewed_at && (
                            <div className="text-xs text-muted">
                              Submitted {formatMilestoneTimestamp(booking.delivery_reviewed_at)}
                            </div>
                          )}
                        </div>
                        <div className="drc-stars-display" aria-label={`Rated ${existingRating} out of 5 stars`}>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              size={16}
                              fill={n <= existingRating ? '#F59E0B' : 'none'}
                              color={n <= existingRating ? '#D97706' : '#CBD5E1'}
                            />
                          ))}
                          <span className="drc-score-badge">{existingRating}/5</span>
                        </div>
                      </div>
                      {booking.delivery_review && (
                        <div className="drc-quote">“{booking.delivery_review}”</div>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitReview}>
                      <div className="drc-header">
                        <div>
                          <div className="drc-title">Rate Your Delivery</div>
                          <div className="text-xs text-muted">
                            All {totalCount} milestones are complete. Share your feedback for {booking.origin} → {booking.destination}.
                          </div>
                        </div>
                        {activeStars > 0 && (
                          <span className="drc-score-badge">{activeStars}/5 • {ratingLabels[activeStars]}</span>
                        )}
                      </div>

                      {reviewError && <div className="alert-banner alert-danger mt-2">{reviewError}</div>}

                      <div className="review-stars-row" role="radiogroup" aria-label="Delivery star rating">
                        {[1, 2, 3, 4, 5].map((n) => {
                          const lit = n <= activeStars;
                          return (
                            <button
                              key={n}
                              type="button"
                              className={`review-star-btn ${lit ? 'is-lit' : ''}`}
                              onMouseEnter={() => setHoverRating(n)}
                              onMouseLeave={() => setHoverRating(0)}
                              onClick={() => setSelectedRating(n)}
                              aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                            >
                              <Star size={22} fill={lit ? '#F59E0B' : 'none'} color={lit ? '#D97706' : '#94A3B8'} />
                            </button>
                          );
                        })}
                      </div>

                      <textarea
                        rows={2}
                        maxLength={600}
                        className="input-field"
                        placeholder="Optional comment about transit timing, cargo condition, or service..."
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                      />

                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
                        <button
                          type="submit"
                          className="btn-primary btn-sm"
                          disabled={!selectedRating || reviewSubmitting}
                        >
                          {reviewSubmitting ? 'Submitting...' : 'Submit Rating'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Shipment Tracking Timeline - Professional Unified 7/6 Milestone Sequence */}
              <div className="timeline-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <h4 className="timeline-section-title" style={{ margin: 0 }}>
                    Commercial Shipment Milestones
                  </h4>
                  {isCancelled ? (
                    <span className="milestone-terminal-badge is-cancelled">Cancelled</span>
                  ) : isRejected ? (
                    <span className="milestone-terminal-badge is-rejected">Rejected</span>
                  ) : (
                    <span style={{ fontSize: '12px', fontWeight: 600, color: '#1769AA', backgroundColor: '#EAF3FB', padding: '3px 8px', borderRadius: '4px' }}>
                      {completedCount} of {totalCount} Milestones Completed
                    </span>
                  )}
                </div>

                <div className="timeline-stepper">
                  {structuredMilestones.map((stage, idx) => {
                    const formattedTime = formatMilestoneTimestamp(stage.timestamp);
                    const isLast = idx === structuredMilestones.length - 1;
                    const isTerminalError = Boolean(stage.is_terminal_error || stage.status === 'Cancelled' || stage.status === 'Rejected');
                    const nextStage = !isLast ? structuredMilestones[idx + 1] : null;
                    const nextIsTerminalError = Boolean(nextStage && (nextStage.is_terminal_error || nextStage.status === 'Cancelled' || nextStage.status === 'Rejected'));

                    return (
                      <div
                        key={`${stage.name}-${stage.stage_number || idx}`}
                        className={`timeline-step ${isTerminalError ? 'terminal-error' : stage.is_completed ? 'completed' : 'pending'} ${stage.is_current ? 'is-current-stage' : ''}`}
                      >
                        <div className="step-marker">
                          {isTerminalError ? (
                            <span className="marker-icon-error">✕</span>
                          ) : stage.is_completed ? (
                            <span className="marker-icon">✓</span>
                          ) : (
                            <span className="marker-number">{stage.stage_number || idx + 1}</span>
                          )}
                          {!isLast && (
                            <span
                              className={`step-connector ${
                                nextIsTerminalError
                                  ? 'error-connector'
                                  : stage.is_completed && !stage.is_current
                                  ? 'completed'
                                  : 'pending'
                              }`}
                            ></span>
                          )}
                        </div>

                        <div className="step-content">
                          <div className="step-header">
                            <span className={`step-name ${isTerminalError ? 'error-step' : stage.is_completed ? '' : 'pending'}`}>
                              {stage.name}
                            </span>
                            {isTerminalError && (
                              <span className="terminal-error-pill">{stage.status || stage.name}</span>
                            )}
                            {stage.is_current && !isCancelled && !isRejected && (
                              <span className="current-pulse-badge">Current Status</span>
                            )}
                            {!stage.is_completed && !isTerminalError && !isCancelled && !isRejected && (
                              <span className="pending-pill">Pending</span>
                            )}
                          </div>

                          {/* Timestamp - Rendered for completed milestones and terminal cancellation/rejection */}
                          {(stage.is_completed || isTerminalError) && formattedTime && (
                            <div className="step-timestamp">
                              {formattedTime}
                            </div>
                          )}

                          {isTerminalError && stage.remarks && (
                            <div className="step-remarks terminal-error-note">
                              <span className="remark-text">
                                {stage.remarks.replace(/by\s+(the\s+)?Port Administrator/gi, 'by Admin').replace(/Port Administrator/gi, 'Admin')}
                              </span>
                            </div>
                          )}

                          {/* Expandable Transshipment Details (only under Milestone 5 on transshipment routes) */}
                          {stage.is_transshipment && Array.isArray(stage.sub_events) && stage.sub_events.length > 0 && (
                            <div className="transshipment-expandable-container">
                              <button
                                type="button"
                                className="btn-transshipment-toggle"
                                onClick={() => setExpandedTransshipment((prev) => !prev)}
                                aria-expanded={expandedTransshipment}
                              >
                                <span>{expandedTransshipment ? 'Hide Transshipment Details' : 'View Transshipment Details'}</span>
                                <span className="toggle-chevron">{expandedTransshipment ? '▲' : '▼'}</span>
                              </button>

                              {expandedTransshipment && (
                                <div className="transshipment-sub-timeline">
                                  {stage.sub_events.map((sub, sIdx) => {
                                    const subTime = formatMilestoneTimestamp(sub.timestamp);
                                    return (
                                      <div key={sub.name} className={`sub-timeline-step ${sub.is_completed ? 'completed' : 'pending'}`}>
                                        <div className="sub-marker">
                                          {sub.is_completed ? (
                                            <span className="sub-check">✓</span>
                                          ) : (
                                            <span className="sub-circle">•</span>
                                          )}
                                          {sIdx < stage.sub_events.length - 1 && (
                                            <span className={`sub-connector ${sub.is_completed ? 'completed' : 'pending'}`} />
                                          )}
                                        </div>
                                        <div className="sub-content">
                                          <div className="sub-title-row">
                                            <span className={`sub-name ${sub.is_completed ? 'completed' : 'pending'}`}>
                                              {sub.name}
                                            </span>
                                            {sub.is_completed && <span className="sub-done-tag">Completed</span>}
                                          </div>
                                          {sub.is_completed && subTime && (
                                            <div className="sub-timestamp">{subTime}</div>
                                          )}
                                          {sub.is_completed && sub.remarks && !isSystemBoilerplate(sub.remarks) && sub.updated_by !== 'System' && (
                                            <div className="step-remarks admin-note mt-1">
                                              <span className="remark-tag admin-tag">Admin Note</span>
                                              <span className="remark-text">{sub.remarks}</span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Manual Administrator Note only (automated system updates completely removed) */}
                          {stage.is_completed && stage.remarks && !isSystemBoilerplate(stage.remarks) && stage.updated_by !== 'System' && (
                            <div className="step-remarks admin-note">
                              <span className="remark-tag admin-tag">Admin Note</span>
                              <span className="remark-text">
                                {stage.remarks.replace(' (Admin)', '').replace(/Reason: /g, '')}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
