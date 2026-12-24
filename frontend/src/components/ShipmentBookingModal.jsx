import React, { useState, useEffect, useRef } from 'react';
import {
  Ship,
  UserCheck,
  Package,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  FileCheck2,
  FileUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createShipmentBooking,
  fetchDocumentRequirements,
  uploadShipmentDocument,
} from '../services/api';
import PdfUploadCard from './PdfUploadCard';

const getTodayDateString = () => {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const FALLBACK_DOC_REQUIREMENTS = {
  commercial_invoice: {
    document_type: 'commercial_invoice',
    label: 'Commercial Invoice',
    short_desc: 'Sale invoice stating goods value and currency.',
    later_stage: false,
  },
  packing_list: {
    document_type: 'packing_list',
    label: 'Packing List',
    short_desc: 'Itemized list of packages, quantities, and weights.',
    later_stage: false,
  },
  certificate_of_origin: {
    document_type: 'certificate_of_origin',
    label: 'Certificate of Origin',
    short_desc: 'Origin certificate, if required for your cargo or route.',
    later_stage: false,
  },
  bill_of_lading: {
    document_type: 'bill_of_lading',
    label: 'Bill of Lading',
    short_desc: 'Carrier transport document, usually issued after booking.',
    later_stage: true,
  },
};

const DOC_ORDER = [
  'commercial_invoice',
  'packing_list',
  'certificate_of_origin',
  'bill_of_lading',
];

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

  const [hsCode, setHsCode] = useState(initialCustoms?.hsCode || routeData?.hs_code || '');
  const [invoiceNumber, setInvoiceNumber] = useState(
    initialCustoms?.invoiceNumber || routeData?.invoice_number || ''
  );
  const [incoterm, setIncoterm] = useState(initialCustoms?.incoterm || routeData?.incoterm || 'CIF');

  // Configurable document requirements & staged PDF files per document type
  const [docRequirements, setDocRequirements] = useState(FALLBACK_DOC_REQUIREMENTS);
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(10);
  const [stagedFiles, setStagedFiles] = useState({});
  const [uploadProgressMap, setUploadProgressMap] = useState({});
  const [uploadStateMap, setUploadStateMap] = useState({});
  const [uploadErrorMap, setUploadErrorMap] = useState({});

  const [loading, setLoading] = useState(false);
  const [submitPhase, setSubmitPhase] = useState('');
  const [error, setError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = Boolean(isOpen);

    if (justOpened) {
      submitLockRef.current = false;
      setConfirmedBooking(null);
      setError('');
      setSubmitPhase('');
      setCargoDesc(draftData?.cargo_desc ?? '');
      setCargoWeight(draftData?.cargo_weight_kg ?? '');
      setDeliveryAddress(draftData?.delivery_address ?? '');
      setPickupDate(draftData?.pickup_date || getTodayDateString());
      setShipperName(draftData?.shipper_name ?? user?.full_name ?? '');
      setContactPhone(draftData?.contact_phone ?? user?.phone ?? '');
      setContactEmail(draftData?.contact_email ?? user?.email ?? '');
      setPickupAddress(draftData?.pickup_address ?? user?.address ?? '');
      setStagedFiles({});
      setUploadProgressMap({});
      setUploadStateMap({});
      setUploadErrorMap({});

      if (initialCustoms) {
        setHsCode(initialCustoms.hsCode ?? '');
        setInvoiceNumber(initialCustoms.invoiceNumber ?? '');
        setIncoterm(initialCustoms.incoterm ?? 'CIF');
      } else if (routeData) {
        setHsCode(routeData.hs_code || '');
        setInvoiceNumber(routeData.invoice_number || '');
        setIncoterm(routeData.incoterm || 'CIF');
      }
    }
  }, [isOpen, user, routeData, initialCustoms, draftData]);

  // Fetch configurable requirements for cargo type, route & Incoterm
  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    fetchDocumentRequirements({
      cargo_type: routeData?.cargo_type || 'Dry Container (General)',
      origin: routeData?.origin || '',
      destination: routeData?.destination || '',
      incoterm: incoterm || 'CIF',
    })
      .then((res) => {
        if (!active) return;
        if (res?.requirements) setDocRequirements(res.requirements);
        if (res?.max_file_size_mb) setMaxFileSizeMb(Number(res.max_file_size_mb));
      })
      .catch(() => {
        // Fallback requirements stay cleanly intact
      });
    return () => {
      active = false;
    };
  }, [isOpen, routeData?.cargo_type, routeData?.origin, routeData?.destination, incoterm]);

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
    if (!onCustomsSync) return;
    onCustomsSync({
      hsCode: nextPartial.hsCode !== undefined ? nextPartial.hsCode : hsCode,
      invoiceNumber: nextPartial.invoiceNumber !== undefined ? nextPartial.invoiceNumber : invoiceNumber,
      incoterm: nextPartial.incoterm !== undefined ? nextPartial.incoterm : incoterm,
    });
  };

  const handleSelectPdf = (docType, file) => {
    setStagedFiles((prev) => ({ ...prev, [docType]: file }));
    setUploadStateMap((prev) => ({ ...prev, [docType]: 'READY_TO_UPLOAD' }));
    setUploadErrorMap((prev) => ({ ...prev, [docType]: '' }));
    setUploadProgressMap((prev) => ({ ...prev, [docType]: null }));
  };

  const handleRemovePdf = (docType) => {
    setStagedFiles((prev) => {
      const copy = { ...prev };
      delete copy[docType];
      return copy;
    });
    setUploadStateMap((prev) => {
      const copy = { ...prev };
      delete copy[docType];
      return copy;
    });
    setUploadErrorMap((prev) => ({ ...prev, [docType]: '' }));
    setUploadProgressMap((prev) => ({ ...prev, [docType]: null }));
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
              Please sign in to your SeaRoute account or create a new account to submit a booking request for this corridor.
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
  const stagedCount = Object.keys(stagedFiles).length;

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
    if (!incoterm || !['CIF', 'FOB', 'EXW', 'DDP'].includes(incoterm)) {
      setError('Please select a valid Incoterm.');
      return;
    }

    // Validate optional HS code ONLY if provided
    const cleanHs = hsCode.trim();
    if (cleanHs) {
      const digits = cleanHs.replace(/[^0-9]/g, '');
      if (!/^[0-9.\-\s]+$/.test(cleanHs) || digits.length < 4 || digits.length > 10) {
        setError('Optional HS Code, if entered, must contain 4 to 10 digits (e.g. 8542.31).');
        return;
      }
    }

    if (quoteTotal === undefined || quoteTotal === null) {
      setError('Cannot submit booking: A complete commercial quotation from the Pricing Agent is required.');
      return;
    }

    submitLockRef.current = true;
    setLoading(true);
    setSubmitPhase('Creating booking request...');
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
        hs_code: cleanHs,
        invoice_number: invoiceNumber.trim(),
        incoterm,
        customs_docs_json: '{}',
        customs_status: 'NEEDS REVIEW',
        weather_risk: routeData?.weather_risk || 'MEDIUM',
      };

      const res = await createShipmentBooking(payload);
      if (!res?.booking) {
        throw new Error('Booking request could not be saved in database.');
      }

      const createdBooking = res.booking;
      const uploadFailures = [];

      // Upload staged PDF documents sequentially with live progress tracking
      const docEntries = DOC_ORDER.filter((dt) => Boolean(stagedFiles[dt]));
      for (let idx = 0; idx < docEntries.length; idx += 1) {
        const dt = docEntries[idx];
        const file = stagedFiles[dt];
        const label = docRequirements[dt]?.label || dt;
        setSubmitPhase(`Uploading ${label} (${idx + 1}/${docEntries.length})...`);
        setUploadStateMap((prev) => ({ ...prev, [dt]: 'UPLOADING' }));
        setUploadProgressMap((prev) => ({ ...prev, [dt]: 0 }));

        try {
          await uploadShipmentDocument(createdBooking.booking_id, dt, file, (pct) => {
            setUploadProgressMap((prev) => ({ ...prev, [dt]: pct }));
          });
          setUploadStateMap((prev) => ({ ...prev, [dt]: 'UPLOADED' }));
        } catch (upErr) {
          setUploadStateMap((prev) => ({ ...prev, [dt]: 'ERROR' }));
          setUploadErrorMap((prev) => ({ ...prev, [dt]: upErr.message || 'Upload failed' }));
          uploadFailures.push(`${label}: ${upErr.message}`);
        }
      }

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

      if (onBookingSuccess) {
        onBookingSuccess(createdBooking, 'submitted', {
          uploadedCount: docEntries.length - uploadFailures.length,
          uploadFailures,
        });
      }
      if (onClose) onClose();
    } catch (err) {
      submitLockRef.current = false;
      setError(err.message || 'Failed to submit shipment booking. Please verify details and try again.');
    } finally {
      setLoading(false);
      setSubmitPhase('');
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
          <>
            <div className="modal-header booking-modal-sticky-header">
              <div>
                <h3 id="modal-booking-title" className="modal-title">Booking Request Submitted</h3>
                <p className="modal-subtitle">Recorded in dispatch queue — pending document verification &amp; admin review</p>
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
                </div>
              </div>
            </div>
          </>
        ) : (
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
                      <strong>Weather Advisory:</strong> High marine weather risk forecast on this route. Our team will review safe routing options with you.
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

                {/* SECTION D: TRADE TERMS */}
                <div className="booking-section-card">
                  <div className="booking-section-heading">
                    <ShieldCheck size={15} color="#1769AA" />
                    <span>Trade Terms</span>
                  </div>

                  <div className="form-row-3">
                    <div className="form-group">
                      <label htmlFor="modal-bm-hs">HS Code (Optional)</label>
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
                      />
                      <span className="field-helper-note">
                        Optional — leave blank if unsure.
                      </span>
                    </div>
                    <div className="form-group">
                      <label htmlFor="modal-bm-inv">Invoice Reference (Optional)</label>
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
                      <label htmlFor="modal-bm-incoterm">Incoterm *</label>
                      <select
                        id="modal-bm-incoterm"
                        className="input-field"
                        value={incoterm}
                        onChange={(e) => {
                          setIncoterm(e.target.value);
                          syncCustomsField({ incoterm: e.target.value });
                        }}
                        required
                      >
                        <option value="CIF">CIF – Cost, Insurance &amp; Freight</option>
                        <option value="FOB">FOB – Free On Board</option>
                        <option value="EXW">EXW – Ex Works</option>
                        <option value="DDP">DDP – Delivered Duty Paid</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* SECTION E: SHIPMENT DOCUMENTS (PDF UPLOAD CARDS) */}
                <div className="booking-section-card">
                  <div className="booking-section-heading" style={{ justifyContent: 'space-between', width: '100%' }}>
                    <div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                        <FileUp size={15} color="#1769AA" />
                        <span>Shipment Documents</span>
                      </div>
                      <p className="shipment-docs-subtitle">
                        Upload any available PDFs below (max {maxFileSizeMb} MB each), or add them later after booking.
                      </p>
                    </div>
                    {stagedCount > 0 && (
                      <span className="doc-count-chip">
                        {stagedCount} PDF{stagedCount > 1 ? 's' : ''} Attached
                      </span>
                    )}
                  </div>

                  <div className="pdf-upload-cards-grid">
                    {DOC_ORDER.map((docType) => {
                      const req = docRequirements[docType] || FALLBACK_DOC_REQUIREMENTS[docType];
                      return (
                        <PdfUploadCard
                          key={docType}
                          documentType={docType}
                          label={req.label}
                          shortDesc={req.short_desc}
                          laterStage={Boolean(req.later_stage)}
                          stagedFile={stagedFiles[docType] || null}
                          uploadProgress={uploadProgressMap[docType]}
                          uploadState={uploadStateMap[docType] || ''}
                          uploadError={uploadErrorMap[docType] || ''}
                          onSelectFile={handleSelectPdf}
                          onRemoveFile={handleRemovePdf}
                          disabled={loading}
                          maxMb={maxFileSizeMb}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* STICKY BOOKING ACTIONS FOOTER */}
              <div className="modal-footer booking-modal-sticky-footer">
                <button type="button" className="btn-secondary" disabled={loading} onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary btn-with-icon" disabled={loading}>
                  {loading && <Loader2 size={15} className="icon-spin" />}
                  <span>
                    {loading ? (submitPhase || 'Submitting Booking Request...') : 'Submit Booking Request'}
                  </span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
