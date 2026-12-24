import React, { useState, useEffect } from 'react';
import { SlidersHorizontal, AlertTriangle, ShieldCheck, CloudRain } from 'lucide-react';
import { fetchAdminShipmentReviewOptions, reviseAdminShipment } from '../services/api';

function fmtUsd(val) {
  return Number(val || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function AdminShipmentReviewModalContent({ bookingId, onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [booking, setBooking] = useState(null);
  const [routeOptions, setRouteOptions] = useState([]);

  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [finalPrice, setFinalPrice] = useState('');
  const [marginPercent, setMarginPercent] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminShipmentReviewOptions(bookingId)
      .then((res) => {
        if (!active) return;
        const b = res.booking;
        const opts = res.route_options || [];
        setBooking(b);
        setRouteOptions(opts);

        const currRid = String(b?.route_id || '').trim().toUpperCase();
        setSelectedRouteId(currRid);

        const matchedOpt = opts.find((o) => o.route_id === currRid) || opts[0];
        const opCost = Number(b?.operating_cost_usd ?? matchedOpt?.total_operating_cost_usd ?? 0);
        const currPrice = Number(b?.freight_usd || matchedOpt?.default_total_quotation_usd || 0);
        const effMargin =
          currPrice > 0 && opCost > 0
            ? (((currPrice - opCost) / currPrice) * 100).toFixed(2)
            : Number(b?.margin_percent ?? matchedOpt?.default_margin_percent ?? 16).toFixed(2);

        setFinalPrice(currPrice.toFixed(2));
        setMarginPercent(effMargin);
        setRemarks(b?.admin_review_notes || '');
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load review options.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookingId]);

  const activeRouteOpt =
    routeOptions.find((o) => o.route_id === selectedRouteId) || routeOptions[0] || null;
  const activePricing = activeRouteOpt?.pricing || null;
  const activeMargin = activeRouteOpt?.margin || null;
  const activeQuote = activeRouteOpt?.quotation || null;

  const operatingCost = Number(activeRouteOpt?.total_operating_cost_usd || 0);
  const parsedPrice = parseFloat(finalPrice);
  const validPrice = !Number.isNaN(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;
  const computedProfit = validPrice - operatingCost;
  const computedMarginPct = validPrice > 0 ? (computedProfit / validPrice) * 100 : 0;
  const containers = Math.max(1, Number(booking?.containers || 1));

  const handleSelectRoute = (opt) => {
    setSelectedRouteId(opt.route_id);
    const nextPrice = Number(opt.default_total_quotation_usd || 0);
    const nextCost = Number(opt.total_operating_cost_usd || 0);
    const nextMargin =
      nextPrice > 0 && nextCost > 0
        ? (((nextPrice - nextCost) / nextPrice) * 100).toFixed(2)
        : Number(opt.default_margin_percent || 16).toFixed(2);
    setFinalPrice(nextPrice.toFixed(2));
    setMarginPercent(nextMargin);

    if (
      booking &&
      opt.route_id !== String(booking.route_id || '').trim().toUpperCase() &&
      String(booking.weather_risk || '').toUpperCase() === 'HIGH' &&
      !remarks.trim()
    ) {
      setRemarks(
        `Re-routed from high weather risk lane (${booking.route_id}) to safer ${opt.route_type} service (${opt.route_id}, ${opt.weather_risk} weather risk).`
      );
    }
  };

  const handlePriceInput = (rawVal) => {
    setFinalPrice(rawVal);
    const p = parseFloat(rawVal);
    if (!Number.isNaN(p) && p > 0 && operatingCost > 0) {
      setMarginPercent((((p - operatingCost) / p) * 100).toFixed(2));
    }
  };

  const handleMarginInput = (rawVal) => {
    setMarginPercent(rawVal);
    const m = parseFloat(rawVal);
    if (!Number.isNaN(m) && m >= 0 && m < 95 && operatingCost > 0) {
      const nextPrice = operatingCost / (1 - m / 100);
      setFinalPrice(nextPrice.toFixed(2));
    }
  };

  const handleSubmit = async (actionType) => {
    setError('');
    if (!validPrice || validPrice <= 0) {
      setError('Final freight price must be greater than $0.00.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await reviseAdminShipment(bookingId, {
        route_id: selectedRouteId,
        final_freight_usd: Number(validPrice.toFixed(2)),
        remarks: remarks.trim(),
        action: actionType,
      });
      if (onSaved) onSaved(res);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save booking revision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (!submitting && e.target.classList.contains('modal-backdrop')) onClose();
      }}
    >
      <div className="modal-dialog modal-dialog-wide" role="dialog" aria-modal="true" aria-labelledby="admin-revise-title">
        <div className="modal-header">
          <div>
            <h3 id="admin-revise-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <SlidersHorizontal size={18} color="#1769AA" />
              <span>Review, Re-Route &amp; Adjust Commercial Price</span>
            </h3>
            <div className="modal-subtitle">
              Booking <span className="font-mono font-bold text-navy">{bookingId}</span>
              {booking ? ` • ${booking.origin} → ${booking.destination} • ${containers} TEU` : ''}
            </div>
          </div>
          <button type="button" className="modal-close-btn" disabled={submitting} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body admin-breakdown-body">
          {loading ? (
            <div className="loading-state">Loading corridor route alternatives, weather risk &amp; cost economics...</div>
          ) : (
            <>
              {error && <div className="alert-banner alert-danger">{error}</div>}

              {booking && (
                <div className="admin-breakdown-summary-strip">
                  <div>
                    <span className="abs-label">Shipper</span>
                    <strong>{booking.shipper_name || 'Shipper'}</strong>
                  </div>
                  <div>
                    <span className="abs-label">Cargo &amp; Volume</span>
                    <strong>{booking.cargo_type} ({containers} TEU)</strong>
                  </div>
                  <div>
                    <span className="abs-label">Trade Terms &amp; Ref</span>
                    <strong>
                      {booking.incoterm || 'CIF'}
                      {booking.hs_code ? ` • HS ${booking.hs_code}` : ''}
                      {booking.invoice_number ? ` • ${booking.invoice_number}` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="abs-label">Current Weather Risk</span>
                    <span className={`intel-badge intel-badge-${booking.weather_risk === 'HIGH' ? 'danger' : booking.weather_risk === 'MEDIUM' ? 'warning' : 'success'}`}>
                      {booking.weather_risk || 'MEDIUM'}
                    </span>
                  </div>
                </div>
              )}

              {String(booking?.weather_risk || '').toUpperCase() === 'HIGH' && (
                <div className="alert-banner alert-danger" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertTriangle size={18} />
                  <span>
                    <strong>High Weather Risk Route Detected ({booking?.route_id}):</strong> Select a lower-risk alternative route below, adjust price/margin, and send to customer review or approve immediately.
                  </span>
                </div>
              )}

              {/* Step 1: Select Corridor Route */}
              <div>
                <div className="breakdown-sub-heading" style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CloudRain size={15} color="#1769AA" />
                  <span>1. Select Shipping Route ({routeOptions.length} Trade Lane Options)</span>
                </div>

                <div className="admin-route-options-grid">
                  {routeOptions.map((opt) => {
                    const isSelected = selectedRouteId === opt.route_id;
                    const wTone = opt.weather_risk === 'HIGH' ? 'danger' : opt.weather_risk === 'MEDIUM' ? 'warning' : 'success';
                    return (
                      <button
                        key={opt.route_id}
                        type="button"
                        className={`admin-route-option-card ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => handleSelectRoute(opt)}
                      >
                        <div className="aro-top">
                          <span className="font-mono font-bold text-navy">{opt.route_id}</span>
                          <div className="aro-badges">
                            {opt.is_current_booking_route && <span className="aro-tag-current">Booked</span>}
                            {opt.is_recommended && <span className="aro-tag-rec">Optimal</span>}
                          </div>
                        </div>
                        <div className="aro-type">{opt.route_type} Service</div>
                        <div className="aro-meta">
                          {opt.transit_days} Days • {Number(opt.distance_nm).toLocaleString()} NM • {opt.transshipments === 0 ? 'Direct' : `${opt.transshipments} Stop`}
                        </div>
                        <div className="aro-risks">
                          <span className={`intel-badge intel-badge-${wTone}`}>Weather: {opt.weather_risk}</span>
                        </div>
                        <div className="aro-pricing-row">
                          <span>Op. Cost: <strong>${fmtUsd(opt.total_operating_cost_usd)}</strong></span>
                          <span>Quote: <strong className="text-navy">${fmtUsd(opt.default_total_quotation_usd)}</strong></span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Route Itemized Commercial Price Breakdown */}
              {activePricing && (
                <div className="quotation-breakdown-card" style={{ marginTop: 0 }}>
                  <div className="quotation-breakdown-header">
                    <div className="quotation-breakdown-title">
                      <span>Route Price Breakdown ({activeRouteOpt?.route_id})</span>
                    </div>
                    <div className="quotation-per-teu">
                      Quote / TEU: <strong>${fmtUsd(activeQuote?.price_per_container_usd)}</strong>
                      {' • '}Op. Cost / TEU: <strong>${fmtUsd(activePricing.operating_cost_usd)}</strong>
                      {' • '}Demand: <strong>{activePricing.demand_factor}x</strong>
                    </div>
                  </div>
                  <div className="surcharge-breakdown-grid admin-pricing-grid-5">
                    <div className="surcharge-item">
                      <span className="surcharge-name">Base Ocean Freight</span>
                      <span className="surcharge-val">${fmtUsd(activePricing.base_freight_usd)}</span>
                      <span className="surcharge-desc">Standard shipping cost per TEU.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Fuel Surcharge</span>
                      <span className="surcharge-val">${fmtUsd(activePricing.fuel_surcharge_usd)}</span>
                      <span className="surcharge-desc">Marine fuel expense component.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Port Handling</span>
                      <span className="surcharge-val">${fmtUsd(activePricing.port_charge_usd)}</span>
                      <span className="surcharge-desc">Terminal &amp; port operations fees.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Route Risk</span>
                      <span className="surcharge-val">${fmtUsd(activePricing.risk_surcharge_usd)}</span>
                      <span className="surcharge-desc">Corridor risk adjustment.</span>
                    </div>
                    <div className="surcharge-item surcharge-item-accent">
                      <span className="surcharge-name">Service Charge</span>
                      <span className="surcharge-val">+${fmtUsd(activePricing.commercial_service_charge_usd)}</span>
                      <span className="surcharge-desc">
                        Demand &amp; target margin ({Number(activeMargin?.target_margin_percent ?? activeRouteOpt?.default_margin_percent ?? 15).toFixed(1)}%).
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 2: Modify Final Selling Price & Profit */}
              <div className="admin-price-editor-box">
                <div className="breakdown-sub-heading" style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={15} color="#1769AA" />
                  <span>2. Commercial Final Price &amp; Profit Adjustment</span>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="admin-revise-price">Final Total Freight Price (USD) *</label>
                    <input
                      id="admin-revise-price"
                      type="number"
                      step="0.01"
                      min="1"
                      className="input-field font-mono"
                      value={finalPrice}
                      onChange={(e) => handlePriceInput(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="admin-revise-margin">Target Profit Margin (%)</label>
                    <input
                      id="admin-revise-margin"
                      type="number"
                      step="0.1"
                      min="0"
                      max="90"
                      className="input-field font-mono"
                      value={marginPercent}
                      onChange={(e) => handleMarginInput(e.target.value)}
                    />
                  </div>
                </div>

                <div className="admin-profit-preview-strip">
                  <div className="app-metric">
                    <span>Operating Cost</span>
                    <strong>${fmtUsd(operatingCost)}</strong>
                  </div>
                  <div className="app-metric">
                    <span>Final Selling Price</span>
                    <strong className="text-navy">${fmtUsd(validPrice)}</strong>
                  </div>
                  <div className="app-metric">
                    <span>Net Profit ({containers} TEU)</span>
                    <strong style={{ color: computedProfit >= 0 ? '#15803D' : '#DC2626' }}>
                      ${fmtUsd(computedProfit)}
                    </strong>
                  </div>
                  <div className="app-metric">
                    <span>Actual Margin</span>
                    <strong style={{ color: computedMarginPct >= 0 ? '#15803D' : '#DC2626' }}>
                      {computedMarginPct.toFixed(2)}%
                    </strong>
                  </div>
                </div>

                <div className="form-group" style={{ marginTop: '12px', marginBottom: 0 }}>
                  <label htmlFor="admin-revise-notes">Admin Revision / Justification Note</label>
                  <textarea
                    id="admin-revise-notes"
                    rows={2}
                    className="input-field"
                    placeholder="Explain route switch, weather safety adjustment, or negotiated commercial pricing..."
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <button type="button" className="btn-secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={loading || submitting}
            onClick={() => handleSubmit('send_for_review')}
            title="Send updated route & price to customer for confirmation before final approval"
          >
            {submitting ? 'Sending...' : 'Send Revised Quote for Customer Review'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminShipmentReviewModal({ isOpen, bookingId, onClose, onSaved }) {
  if (!isOpen || !bookingId) return null;
  return (
    <AdminShipmentReviewModalContent
      key={bookingId}
      bookingId={bookingId}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
