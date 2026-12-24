import React, { useState, useEffect, useRef } from 'react';
import {
  Ship,
  UserCheck,
  Package,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  Loader2,
  FileCheck2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { createShipmentBooking } from '../services/api';

const getTodayDateString = () => {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const DOC_DEFINITIONS = [
  { key: 'commercial_invoice', label: 'Commercial Invoice', hint: 'Required for customs valuation' },
  { key: 'packing_list', label: 'Packing List', hint: 'Itemized container manifest' },
  { key: 'certificate_of_origin', label: 'Certificate of Origin', hint: 'Trade & tariff origin proof' },
  { key: 'bill_of_lading', label: 'Bill of Lading', hint: 'Typically issued post-booking' },
];

export const DEFAULT_CUSTOMS_DOCS = {
  commercial_invoice: 'Available',
  packing_list: 'Available',
  certificate_of_origin: 'Available',
  bill_of_lading: 'Pending',
};

export function normalizeDocStatus(val, fallback = 'Available') {
  if (typeof val === 'boolean') return val ? 'Available' : 'Missing';
  const low = String(val || '').trim().toLowerCase();
  if (low === 'available' || low === 'ready') return 'Available';
  if (low === 'pending') return 'Pending';
  if (low === 'missing') return 'Missing';
  return fallback;
}

export function evaluateCustomsScreening(docs = DEFAULT_CUSTOMS_DOCS, hsCode = '', cargoType = '') {
  const normalized = {
    commercial_invoice: normalizeDocStatus(docs?.commercial_invoice, 'Available'),
    packing_list: normalizeDocStatus(docs?.packing_list, 'Available'),
    certificate_of_origin: normalizeDocStatus(docs?.certificate_of_origin, 'Available'),
    bill_of_lading: normalizeDocStatus(docs?.bill_of_lading, 'Pending'),
  };
  const values = Object.values(normalized);
  const readyCount = values.filter((v) => v === 'Available').length;
  const pendingCount = values.filter((v) => v === 'Pending').length;
  const missingCount = values.filter((v) => v === 'Missing').length;

  const hsClean = String(hsCode || '').trim();
  const hsDigits = hsClean.replace(/[^0-9]/g, '');
  const hsValid = hsDigits.length >= 4 && hsDigits.length <= 10;
  const restrictedPrefixes = ['93', '2844', '3601', '3602', '3603'];
  const isRestricted =
    restrictedPrefixes.some((p) => hsDigits.startsWith(p)) ||
    String(cargoType || '').toLowerCase().includes('hazardous');

  let tone = 'green';
  let statusText = 'Preliminary Pass — Complete';
  let backendStatus = 'VALID';

  if (isRestricted) {
    tone = 'red';
    statusText = 'Restricted — Manual Admin Review';
    backendStatus = 'RESTRICTED';
  } else if (!hsValid || missingCount > 0) {
    tone = 'red';
    statusText = !hsValid ? 'Invalid HS Code' : `${missingCount} Document${missingCount > 1 ? 's' : ''} Missing`;
    backendStatus = 'WARNING';
  } else if (pendingCount > 0) {
    tone = 'yellow';
    statusText = 'Preliminary Pass — Docs Pending';
    backendStatus = 'VALID';
  }

  return {
    normalized,
    readyCount,
    pendingCount,
    missingCount,
    totalDocs: 4,
    readinessText: `${readyCount}/4 Documents Ready`,
    hsValid,
    isRestricted,
    tone,
    statusText,
    backendStatus,
  };
}

export default function ShipmentBookingModal({
  isOpen,
  routeData,
  initialCustoms = null,
  draftData = null,
  onDraftChange,
  onCustomsSync,
  onClose,
  onBookingSuccess,
  onOpenAuth,
}) {
  const { user, isAuthenticated } = useAuth();
  const submitLockRef = useRef(false);
  const wasOpenRef = useRef(false);

  const [cargoDesc, setCargoDesc] = useState(draftData?.cargo_desc ?? '');
  const [cargoWeight, setCargoWeight] = useState(draftData?.cargo_weight_kg ?? '');
  const [shipperName, setShipperName] = useState(draftData?.shipper_name ?? user?.full_name ?? '');
  const [contactPhone, setContactPhone] = useState(draftData?.contact_phone ?? user?.phone ?? '');
  const [contactEmail, setContactEmail] = useState(draftData?.contact_email ?? user?.email ?? '');
  const [pickupAddress, setPickupAddress] = useState(draftData?.pickup_address ?? user?.address ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(draftData?.delivery_address ?? '');
  const [pickupDate, setPickupDate] = useState(draftData?.pickup_date || getTodayDateString());

  const [hsCode, setHsCode] = useState(initialCustoms?.hsCode || routeData?.hs_code || '8479.89');
  const [invoiceNumber, setInvoiceNumber] = useState(
    initialCustoms?.invoiceNumber || routeData?.invoice_number || 'INV-2026-1042'
  );
  const [incoterm, setIncoterm] = useState(initialCustoms?.incoterm || routeData?.incoterm || 'CIF');
  const [customsDocs, setCustomsDocs] = useState(
    initialCustoms?.customsDocs || routeData?.customsDocs || DEFAULT_CUSTOMS_DOCS
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = Boolean(isOpen);

    if (justOpened) {
      submitLockRef.current = false;
      setConfirmedBooking(null);
      setError('');
      setCargoDesc(draftData?.cargo_desc ?? '');
      setCargoWeight(draftData?.cargo_weight_kg ?? '');
      setDeliveryAddress(draftData?.delivery_address ?? '');
      setPickupDate(draftData?.pickup_date || getTodayDateString());
      setShipperName(draftData?.shipper_name ?? user?.full_name ?? '');
      setContactPhone(draftData?.contact_phone ?? user?.phone ?? '');
      setContactEmail(draftData?.contact_email ?? user?.email ?? '');
      setPickupAddress(draftData?.pickup_address ?? user?.address ?? '');

      if (initialCustoms) {
        setHsCode(initialCustoms.hsCode ?? '8479.89');
        setInvoiceNumber(initialCustoms.invoiceNumber ?? '');
        setIncoterm(initialCustoms.incoterm ?? 'CIF');
        if (initialCustoms.customsDocs) setCustomsDocs(initialCustoms.customsDocs);
      } else if (routeData) {
        if (routeData.hs_code) setHsCode(routeData.hs_code);
        if (routeData.invoice_number !== undefined) setInvoiceNumber(routeData.invoice_number);
        if (routeData.incoterm) setIncoterm(routeData.incoterm);
      }
    }
  }, [isOpen, user, routeData, initialCustoms, draftData]);

  const updateDraftField = (key, val) => {
    if (!onDraftChange) return;
    onDraftChange({
      cargo_desc: key === 'cargo_desc' ? val : cargoDesc,
      cargo_weight_kg: key === 'cargo_weight_kg' ? val : cargoWeight,
      shipper_name: key === 'shipper_name' ? val : shipperName,
      contact_phone: key === 'contact_phone' ? val : contactPhone,
      contact_email: key === 'contact_email' ? val : contactEmail,
      pickup_address: key === 'pickup_address' ? val : pickupAddress,
      delivery_address: key === 'delivery_address' ? val : deliveryAddress,
      pickup_date: key === 'pickup_date' ? val : pickupDate,
    });
  };

  const syncCustomsField = (nextPartial) => {
    const merged = {
      hsCode: nextPartial.hsCode !== undefined ? nextPartial.hsCode : hsCode,
      invoiceNumber: nextPartial.invoiceNumber !== undefined ? nextPartial.invoiceNumber : invoiceNumber,
      incoterm: nextPartial.incoterm !== undefined ? nextPartial.incoterm : incoterm,
      customsDocs: nextPartial.customsDocs !== undefined ? nextPartial.customsDocs : customsDocs,
    };
    if (onCustomsSync) onCustomsSync(merged);
  };

  if (!isOpen) return null;

  if (!isAuthenticated) {
    return (
      <div className="modal-backdrop">
        <div className="modal-dialog modal-dialog-compact enterprise-modal">
          <div className="modal-header">
            <div>
              <h3 className="modal-title">Sign In Required to Book</h3>
              <p className="modal-subtitle">Enterprise freight booking requires a verified shipper account.</p>
            </div>
            <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
          <div className="modal-body">
            <p className="auth-prompt-desc" style={{ margin: 0 }}>
              Please sign in to your SeaRoute account or create a new shipper account to submit a booking request for this corridor.
            </p>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                onClose();
                if (onOpenAuth) onOpenAuth('login');
              }}
            >
              Sign In Now
            </button>
          </div>
        </div>
      </div>
    );
  }

  const contCount = Math.max(1, parseInt(routeData?.containers || 1, 10));
  const cargoTypeVal = routeData?.cargo_type || 'Dry Container (General)';
  const quoteTotal =
    routeData?.quotation?.total_quotation_usd ??
    routeData?.total_quotation_usd ??
    routeData?.total_freight_usd;
  const currencyVal = routeData?.quotation?.currency || 'USD';
  const isHighWeatherRisk = String(routeData?.weather_risk || '').toUpperCase() === 'HIGH';

  const customsEval = evaluateCustomsScreening(customsDocs, hsCode, cargoTypeVal);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLockRef.current || loading) return;
    setError('');

    if (!shipperName.trim()) {
      setError('Please enter the shipper or company contact name.');
      return;
    }
    if (/\d/.test(shipperName) || !/^[a-zA-Z\s'-]+$/.test(shipperName.trim())) {
      setError('Shipper name must contain letters only (no digits allowed).');
      return;
    }
    const cleanPhone = contactPhone.replace(/\D/g, '');
    if (!contactPhone.trim() || cleanPhone.length !== 10 || /\D/.test(contactPhone.trim())) {
      setError('Contact phone number must be exactly 10 digits (numbers only).');
      return;
    }
    const emailTrim = contactEmail.trim();
    if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailTrim)) {
      setError('Please enter a valid contact email address.');
      return;
    }
    if (!cargoDesc.trim()) {
      setError('Please provide a cargo description.');
      return;
    }
    const weightNum = parseFloat(cargoWeight);
    if (!cargoWeight || Number.isNaN(weightNum) || weightNum <= 0) {
      setError('Please enter a valid gross cargo weight in kg (greater than 0).');
      return;
    }
    if (!pickupAddress.trim()) {
      setError('Please enter the cargo pickup address / port facility.');
      return;
    }
    if (!deliveryAddress.trim()) {
      setError('Please enter the cargo delivery address.');
      return;
    }
    if (!pickupDate) {
      setError('Please select an expected cargo ready / pickup date.');
      return;
    }
    if (!customsEval.hsValid) {
      setError('Mandatory HS Code must contain 4 to 10 digits (e.g. 8542.31).');
      return;
    }
    if (quoteTotal === undefined || quoteTotal === null) {
      setError('Cannot submit booking: A complete commercial quotation from the Pricing Agent is required.');
      return;
    }

    submitLockRef.current = true;
    setLoading(true);
    try {
      const payload = {
        route_id: routeData?.route_id,
        origin: routeData?.origin || '',
        destination: routeData?.destination || '',
        cargo_desc: cargoDesc.trim(),
        cargo_type: cargoTypeVal,
        containers: contCount,
        cargo_weight_kg: Number(weightNum.toFixed(2)),
        shipper_name: shipperName.trim(),
        contact_phone: contactPhone.trim(),
        contact_email: emailTrim,
        pickup_address: pickupAddress.trim(),
        delivery_address: deliveryAddress.trim(),
        pickup_date: pickupDate,
        transit_days: parseInt(routeData?.transit_days, 10) || 0,
        distance_nm: parseInt(routeData?.distance_nm, 10) || 0,
        transshipments: parseInt(routeData?.transshipments, 10) || 0,
        freight_usd: Number(quoteTotal),
        intermediate_port: routeData?.intermediate_port || '',
        hs_code: hsCode.trim(),
        invoice_number: invoiceNumber.trim(),
        incoterm,
        customs_docs_json: JSON.stringify(customsEval.normalized),
        customs_status: customsEval.backendStatus,
        weather_risk: routeData?.weather_risk || 'MEDIUM',
      };

      const res = await createShipmentBooking(payload);
      if (res?.booking) {
        if (onDraftChange) {
          onDraftChange({
            cargo_desc: '',
            cargo_weight_kg: '',
            delivery_address: '',
            pickup_date: getTodayDateString(),
            shipper_name: shipperName,
            contact_phone: contactPhone,
            contact_email: contactEmail,
            pickup_address: pickupAddress,
          });
        }
        if (onBookingSuccess) onBookingSuccess(res.booking, 'submitted');
        if (onClose) onClose();
      } else {
        throw new Error('Booking request could not be saved in database.');
      }
    } catch (err) {
      submitLockRef.current = false;
      setError(err.message || 'Failed to submit shipment booking. Please verify details and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-backdrop modal-animate-in"
      onClick={(e) => {
        if (!loading && e.target.classList.contains('modal-backdrop')) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-booking enterprise-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-booking-title"
      >
        {confirmedBooking ? (
          /* SECTION E: BOOKING SUBMISSION CONFIRMATION SCREEN */
          <>
            <div className="modal-header booking-modal-sticky-header">
              <div>
                <h3 id="modal-booking-title" className="modal-title">Booking Request Submitted</h3>
                <p className="modal-subtitle">Recorded in dispatch queue — pending admin &amp; carrier review</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close modal">
                ✕
              </button>
            </div>

            <div className="modal-body booking-confirmation-body">
              <div className="confirmation-hero-banner">
                <div className="confirmation-icon-circle">
                  <FileCheck2 size={28} />
                </div>
                <div>
                  <span className="status-badge status-pending">Submitted / Under Review</span>
                  <h4 className="confirmation-heading">Shipment Booking Request Received</h4>
                  <p className="confirmation-desc">
                    Your booking request has been logged for operational review. Confirmation will be issued once carrier space and customs screening are approved.
                  </p>
                </div>
              </div>

              <div className="confirmation-details-grid">
                <div className="conf-tile">
                  <span className="conf-label">Booking Reference Number</span>
                  <strong className="conf-val font-mono text-navy">{confirmedBooking.booking_id}</strong>
                </div>
                <div className="conf-tile">
                  <span className="conf-label">Booking Status</span>
                  <strong className="conf-val" style={{ color: '#B45309' }}>Submitted / Under Review</strong>
                </div>
                <div className="conf-tile">
                  <span className="conf-label">Selected Route</span>
                  <strong className="conf-val">
                    {confirmedBooking.origin} → {confirmedBooking.destination} ({routeData?.route_type || 'Standard'} Service)
                  </strong>
                </div>
                <div className="conf-tile">
                  <span className="conf-label">Estimated Freight</span>
                  <strong className="conf-val text-navy">
                    ${Number(confirmedBooking.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currencyVal}
                  </strong>
                </div>
                <div className="conf-tile">
                  <span className="conf-label">Cargo Information</span>
                  <strong className="conf-val">
                    {confirmedBooking.containers} TEU • {confirmedBooking.cargo_type}
                    {confirmedBooking.cargo_weight_kg ? ` • ${Number(confirmedBooking.cargo_weight_kg).toLocaleString()} kg` : ''}
                  </strong>
                  <span className="text-xs text-muted">{confirmedBooking.cargo_desc}</span>
                </div>
                <div className="conf-tile">
                  <span className="conf-label">Submission Date</span>
                  <strong className="conf-val">
                    {confirmedBooking.created_at
                      ? new Date(confirmedBooking.created_at.replace(' ', 'T') + 'Z').toLocaleString()
                      : new Date().toLocaleString()}
                  </strong>
                </div>
              </div>

              <div className="customs-preliminary-note">
                <ShieldCheck size={15} />
                <span>
                  Dispatch notifications will be sent to <strong>{confirmedBooking.contact_email || confirmedBooking.user_email}</strong>. Need assistance? Contact{' '}
                  <a href="mailto:support@adminsearoute.com" className="support-inline-link">support@adminsearoute.com</a>.
                </span>
              </div>
            </div>

            <div className="modal-footer booking-modal-sticky-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  onClose();
                  if (onBookingSuccess) onBookingSuccess(confirmedBooking, 'bookings');
                }}
              >
                Track Shipment
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose();
                  if (onBookingSuccess) onBookingSuccess(confirmedBooking, 'track');
                }}
              >
                Track Shipment Status
              </button>
            </div>
          </>
        ) : (
          /* ENTERPRISE REQUEST SHIPMENT BOOKING FORM */
          <>
            <div className="modal-header booking-modal-sticky-header">
              <div>
                <h3 id="modal-booking-title" className="modal-title">Request Shipment Booking</h3>
                <p className="modal-subtitle">
                  {routeData?.origin || 'Origin'} → {routeData?.destination || 'Destination'} • {routeData?.route_type || 'Standard'} Service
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

            <form onSubmit={handleSubmit} className="modal-form">
              <div className="modal-body booking-modal-scroll-area">
                {error && <div className="alert-banner alert-danger">{error}</div>}

                {/* SECTION A: SHIPMENT SUMMARY CARD */}
                <div className="booking-section-card is-summary">
                  <div className="booking-section-heading">
                    <Ship size={15} color="#1769AA" />
                    <span>Shipment Summary</span>
                  </div>
                  <div className="booking-summary-grid">
                    <div className="bsg-cell">
                      <span className="bsg-label">Selected Corridor</span>
                      <strong className="bsg-value">{routeData?.origin} → {routeData?.destination}</strong>
                    </div>
                    <div className="bsg-cell">
                      <span className="bsg-label">Route &amp; Service</span>
                      <strong className="bsg-value">
                        {routeData?.route_type || 'Standard'} ({routeData?.transit_days || 0} Days • {routeData?.transshipments === 0 ? 'Direct' : `${routeData?.transshipments} Stop`})
                      </strong>
                    </div>
                    <div className="bsg-cell">
                      <span className="bsg-label">Container Volume &amp; Type</span>
                      <strong className="bsg-value">{contCount} TEU • {cargoTypeVal}</strong>
                    </div>
                    <div className="bsg-cell is-price">
                      <span className="bsg-label">Calculated Freight ({currencyVal})</span>
                      <strong className="bsg-price-val">
                        {quoteTotal !== undefined && quoteTotal !== null
                          ? `$${Number(quoteTotal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyVal}`
                          : 'Quotation Required'}
                      </strong>
                    </div>
                  </div>
                </div>

                {isHighWeatherRisk && (
                  <div className="alert-banner alert-danger" style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                    <AlertTriangle size={16} />
                    <span>
                      <strong>High Weather Risk Corridor:</strong> Severe marine conditions forecast. Administration desk will review safety routing options upon submission.
                    </span>
                  </div>
                )}

                {/* SECTION B: SHIPPER INFORMATION */}
                <div className="booking-section-card">
                  <div className="booking-section-heading">
                    <UserCheck size={15} color="#1769AA" />
                    <span>Shipper Information</span>
                  </div>
                  <div className="form-row-3">
                    <div className="form-group">
                      <label htmlFor="modal-bm-shipper">Shipper Name *</label>
                      <input
                        id="modal-bm-shipper"
                        type="text"
                        className="input-field"
                        placeholder="e.g. Alexander Vance"
                        value={shipperName}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^a-zA-Z\s'-]/g, '');
                          setShipperName(v);
                          updateDraftField('shipper_name', v);
                        }}
                        pattern="[A-Za-z\s'-]+"
                        title="Letters only, no digits allowed"
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-phone">Contact Phone Number *</label>
                      <input
                        id="modal-bm-phone"
                        type="tel"
                        className="input-field"
                        placeholder="10-digit number"
                        maxLength={10}
                        value={contactPhone}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '').slice(0, 10);
                          setContactPhone(v);
                          updateDraftField('contact_phone', v);
                        }}
                        pattern="[0-9]{10}"
                        title="Exactly 10 digits, numbers only"
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-email">Email Address *</label>
                      <input
                        id="modal-bm-email"
                        type="email"
                        className="input-field"
                        placeholder="shipper@company.com"
                        value={contactEmail}
                        onChange={(e) => {
                          setContactEmail(e.target.value);
                          updateDraftField('contact_email', e.target.value);
                        }}
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION C: CARGO & DELIVERY INFORMATION */}
                <div className="booking-section-card">
                  <div className="booking-section-heading">
                    <Package size={15} color="#1769AA" />
                    <span>Cargo &amp; Delivery Information</span>
                  </div>
                  <div className="form-row-3">
                    <div className="form-group">
                      <label htmlFor="modal-bm-desc">Cargo Description *</label>
                      <input
                        id="modal-bm-desc"
                        type="text"
                        className="input-field"
                        placeholder="e.g. Precision semiconductor units"
                        value={cargoDesc}
                        onChange={(e) => {
                          setCargoDesc(e.target.value);
                          updateDraftField('cargo_desc', e.target.value);
                        }}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-weight">Cargo Weight (kg) *</label>
                      <input
                        id="modal-bm-weight"
                        type="number"
                        step="0.1"
                        min="1"
                        max="500000"
                        className="input-field font-mono"
                        placeholder="e.g. 18500"
                        value={cargoWeight}
                        onChange={(e) => {
                          setCargoWeight(e.target.value);
                          updateDraftField('cargo_weight_kg', e.target.value);
                        }}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-date">Expected Cargo Ready Date *</label>
                      <input
                        id="modal-bm-date"
                        type="date"
                        min={getTodayDateString()}
                        className="input-field"
                        value={pickupDate}
                        onChange={(e) => {
                          setPickupDate(e.target.value);
                          updateDraftField('pickup_date', e.target.value);
                        }}
                        required
                      />
                    </div>
                  </div>
                  <div className="form-row-2" style={{ marginTop: '10px' }}>
                    <div className="form-group">
                      <label htmlFor="modal-bm-pickup">Pickup Address / Port Facility *</label>
                      <input
                        id="modal-bm-pickup"
                        type="text"
                        className="input-field"
                        placeholder="e.g. Origin Port Terminal Warehouse Bay 3"
                        value={pickupAddress}
                        onChange={(e) => {
                          setPickupAddress(e.target.value);
                          updateDraftField('pickup_address', e.target.value);
                        }}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-deliv">Delivery Address *</label>
                      <input
                        id="modal-bm-deliv"
                        type="text"
                        className="input-field"
                        placeholder="e.g. Destination Inland Container Depot"
                        value={deliveryAddress}
                        onChange={(e) => {
                          setDeliveryAddress(e.target.value);
                          updateDraftField('delivery_address', e.target.value);
                        }}
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION D: CUSTOMS INFORMATION (AUTO-POPULATED FROM QUOTATION) */}
                <div className="booking-section-card">
                  <div className="booking-section-heading" style={{ justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                      <ShieldCheck size={15} color="#1769AA" />
                      <span>Customs Information</span>
                    </span>
                    <span className={`doc-readiness-pill tone-${customsEval.tone}`}>
                      {customsEval.readinessText}
                    </span>
                  </div>

                  <div className="form-row-3">
                    <div className="form-group">
                      <label htmlFor="modal-bm-hs">HS Code *</label>
                      <input
                        id="modal-bm-hs"
                        type="text"
                        className="input-field font-mono"
                        placeholder="e.g. 8542.31"
                        value={hsCode}
                        onChange={(e) => {
                          setHsCode(e.target.value);
                          syncCustomsField({ hsCode: e.target.value });
                        }}
                        required
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-inv">Commercial Invoice Reference</label>
                      <input
                        id="modal-bm-inv"
                        type="text"
                        className="input-field font-mono"
                        placeholder="e.g. INV-2026-1042"
                        value={invoiceNumber}
                        onChange={(e) => {
                          setInvoiceNumber(e.target.value);
                          syncCustomsField({ invoiceNumber: e.target.value });
                        }}
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-incoterm">Incoterm</label>
                      <select
                        id="modal-bm-incoterm"
                        className="input-field"
                        value={incoterm}
                        onChange={(e) => {
                          setIncoterm(e.target.value);
                          syncCustomsField({ incoterm: e.target.value });
                        }}
                      >
                        <option value="CIF">CIF – Cost, Insurance &amp; Freight</option>
                        <option value="FOB">FOB – Free On Board</option>
                        <option value="EXW">EXW – Ex Works</option>
                        <option value="DDP">DDP – Delivered Duty Paid</option>
                      </select>
                    </div>
                  </div>

                  <div className="modal-docs-grid">
                    {DOC_DEFINITIONS.map((doc) => {
                      const val = normalizeDocStatus(customsDocs[doc.key], 'Available');
                      return (
                        <div key={doc.key} className={`modal-doc-pill-card tone-${val === 'Available' ? 'green' : val === 'Pending' ? 'yellow' : 'red'}`}>
                          <div className="mdp-left">
                            {val === 'Available' ? (
                              <CheckCircle2 size={14} className="doc-ico-green" />
                            ) : val === 'Pending' ? (
                              <Clock size={14} className="doc-ico-yellow" />
                            ) : (
                              <XCircle size={14} className="doc-ico-red" />
                            )}
                            <span className="mdp-name">{doc.label}</span>
                          </div>
                          <select
                            aria-label={`${doc.label} status`}
                            className="mdp-select"
                            value={val}
                            onChange={(e) => {
                              const nextDocs = { ...customsDocs, [doc.key]: e.target.value };
                              setCustomsDocs(nextDocs);
                              syncCustomsField({ customsDocs: nextDocs });
                            }}
                          >
                            <option value="Available">Ready</option>
                            <option value="Pending">Pending</option>
                            <option value="Missing">Missing</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* SECTION E: STICKY BOOKING ACTIONS FOOTER */}
              <div className="modal-footer booking-modal-sticky-footer">
                <button type="button" className="btn-secondary" disabled={loading} onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary btn-with-icon" disabled={loading}>
                  {loading && <Loader2 size={15} className="icon-spin" />}
                  <span>{loading ? 'Submitting Booking Request...' : 'Submit Booking Request'}</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
