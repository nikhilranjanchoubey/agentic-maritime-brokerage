import React, { useState, useEffect } from 'react';
import { Layers } from 'lucide-react';
import { fetchAdminShipmentBreakdown } from '../services/api';
import { WeatherReportCard, CustomsReportCard } from './RouteIntelligencePanel';

function fmtUsd(val) {
  return Number(val || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function AdminShipmentBreakdownModalContent({ bookingId, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminShipmentBreakdown(bookingId)
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load full route breakdown.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId]);

  const booking = data?.booking;
  const route = data?.route;
  const pricing = data?.pricing;
  const margin = data?.margin;
  const quotation = data?.quotation;
  const weather = data?.weather;
  const customs = data?.customs;

  const weatherError = weather?.status === 'error' ? weather.message : '';
  const customsError = customs?.status === 'error' ? customs.message : '';
  const containers = Math.max(1, Number(booking?.containers || 1));

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target.classList.contains('modal-backdrop')) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-breakdown-title"
      >
        <div className="modal-header">
          <div>
            <h3 id="admin-breakdown-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Layers size={18} color="#1769AA" />
              <span>Full Route &amp; Quotation Breakdown</span>
            </h3>
            <div className="modal-subtitle">
              Booking ID: <span className="font-mono font-bold text-navy">{bookingId}</span>
              {booking && (
                <span>
                  {' '}
                  • {booking.origin} → {booking.destination} • Route{' '}
                  <span className="font-mono font-bold">{booking.route_id}</span>
                </span>
              )}
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-body admin-breakdown-body">
          {loading ? (
            <div className="loading-state">Loading pricing, profit economics, weather &amp; customs reports...</div>
          ) : error ? (
            <div className="alert-banner alert-danger">{error}</div>
          ) : (
            <>
              {/* Booking Summary Strip */}
              {booking && (
                <div className="admin-breakdown-summary-strip">
                  <div>
                    <span className="abs-label">Shipper</span>
                    <strong>{booking.shipper_name || 'Shipper'}</strong>
                    {(booking.contact_email || booking.user_email) && (
                      <span className="text-muted text-xs">{booking.contact_email || booking.user_email}</span>
                    )}
                  </div>
                  <div>
                    <span className="abs-label">Route Type</span>
                    <strong>{route?.route_type || 'Standard'} ({booking.transit_days} Days)</strong>
                  </div>
                  <div>
                    <span className="abs-label">Cargo &amp; Volume</span>
                    <strong>
                      {booking.cargo_type} • {containers} TEU
                      {booking.cargo_weight_kg ? ` • ${Number(booking.cargo_weight_kg).toLocaleString()} kg` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="abs-label">Booking Status</span>
                    <strong>{booking.booking_status}</strong>
                  </div>
                  <div>
                    <span className="abs-label">Total Freight</span>
                    <strong className="text-navy">${fmtUsd(booking.freight_usd)}</strong>
                  </div>
                  {(booking.hs_code || booking.invoice_number) && (
                    <div>
                      <span className="abs-label">Customs / Invoice</span>
                      <strong className="font-mono">
                        {booking.hs_code || '—'}{booking.invoice_number ? ` • ${booking.invoice_number}` : ''}
                      </strong>
                    </div>
                  )}
                </div>
              )}

              {booking?.admin_review_notes && (
                <div className="notification-remark-box">
                  <strong>Admin Review &amp; Price Note:</strong> {booking.admin_review_notes}
                </div>
              )}

              {/* Commercial Pricing Breakdown */}
              {pricing && quotation ? (
                <div className="quotation-breakdown-card" style={{ marginTop: 0 }}>
                  <div className="quotation-breakdown-header">
                    <div className="quotation-breakdown-title">
                      <span>Commercial Pricing Breakdown</span>
                    </div>
                    <div className="quotation-per-teu">
                      Price per TEU: <strong>${fmtUsd(quotation.price_per_container_usd)}</strong>
                    </div>
                  </div>

                  <div className="surcharge-breakdown-grid admin-pricing-grid-5">
                    <div className="surcharge-item">
                      <span className="surcharge-name">Base Ocean Freight</span>
                      <span className="surcharge-val">${fmtUsd(pricing.base_freight_usd)}</span>
                      <span className="surcharge-desc">Standard shipping cost per TEU.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Fuel Surcharge</span>
                      <span className="surcharge-val">${fmtUsd(pricing.fuel_surcharge_usd)}</span>
                      <span className="surcharge-desc">Marine fuel expense component.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Port Handling</span>
                      <span className="surcharge-val">${fmtUsd(pricing.port_charge_usd)}</span>
                      <span className="surcharge-desc">Terminal &amp; port operations fees.</span>
                    </div>
                    <div className="surcharge-item">
                      <span className="surcharge-name">Route Risk</span>
                      <span className="surcharge-val">${fmtUsd(pricing.risk_surcharge_usd)}</span>
                      <span className="surcharge-desc">Corridor risk adjustment.</span>
                    </div>
                    <div className="surcharge-item surcharge-item-accent">
                      <span className="surcharge-name">Service Charge</span>
                      <span className="surcharge-val">+${fmtUsd(pricing.commercial_service_charge_usd)}</span>
                      <span className="surcharge-desc">Demand &amp; brokerage fee.</span>
                    </div>
                  </div>

                  {margin && (
                    <div className="admin-economics-panel">
                      <div className="admin-economics-title">
                        <span>Operating Cost &amp; Margin Economics</span>
                      </div>
                      <div className="surcharge-breakdown-grid admin-econ-grid-3">
                        <div className="surcharge-item">
                          <span className="surcharge-name">Operating Cost / TEU</span>
                          <span className="surcharge-val">${fmtUsd(pricing.operating_cost_usd)}</span>
                          <span className="surcharge-desc">Base carrier &amp; port cost per TEU.</span>
                        </div>
                        <div className="surcharge-item">
                          <span className="surcharge-name">Total Operating Cost</span>
                          <span className="surcharge-val">${fmtUsd(pricing.total_operating_cost_usd)}</span>
                          <span className="surcharge-desc">Aggregate cost for {containers} {containers === 1 ? 'TEU' : 'TEUs'}.</span>
                        </div>
                        <div className="surcharge-item">
                          <span className="surcharge-name">Demand Factor</span>
                          <span className="surcharge-val">{pricing.demand_factor}x</span>
                          <span className="surcharge-desc">Corridor capacity multiplier.</span>
                        </div>
                        <div className="surcharge-item">
                          <span className="surcharge-name">Target Margin %</span>
                          <span className="surcharge-val">{Number(margin.target_margin_percent).toFixed(1)}%</span>
                          <span className="surcharge-desc">Configured target commercial margin.</span>
                        </div>
                        <div className="surcharge-item surcharge-item-profit">
                          <span className="surcharge-name">Profit / TEU</span>
                          <span className="surcharge-val profit-text">${fmtUsd(margin.profit_per_container_usd)}</span>
                          <span className="surcharge-desc">Net margin earned per TEU.</span>
                        </div>
                        <div className="surcharge-item surcharge-item-profit">
                          <span className="surcharge-name">Total Estimated Profit</span>
                          <span className="surcharge-val profit-text">${fmtUsd(margin.total_profit_usd)}</span>
                          <span className="surcharge-desc">Total net profit for booking.</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="quotation-pricing-summary">
                    <div className="quotation-summary-breakdown">
                      <div className="quotation-summary-item">
                        <span className="quotation-summary-label">Price per TEU</span>
                        <span className="quotation-summary-val font-bold text-navy">
                          ${fmtUsd(quotation.price_per_container_usd)}
                        </span>
                      </div>
                      <div className="quotation-summary-divider">×</div>
                      <div className="quotation-summary-item">
                        <span className="quotation-summary-label">Number of TEUs</span>
                        <span className="quotation-summary-val">
                          {containers} {containers === 1 ? 'TEU' : 'TEUs'}
                        </span>
                      </div>
                    </div>
                    <div className="quotation-summary-total">
                      <span className="quotation-total-label">Total Price</span>
                      <span className="quotation-total-val">${fmtUsd(quotation.total_quotation_usd)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="analytics-empty-box" style={{ marginTop: 0 }}>
                  Itemized pricing breakdown unavailable for custom route {booking?.route_id}. Billed Total: ${fmtUsd(booking?.freight_usd)}
                </div>
              )}

              {/* Weather & Customs Intelligence Reports */}
              <div>
                <div className="breakdown-sub-heading breakdown-intel-heading" style={{ marginTop: '4px', paddingTop: '12px' }}>
                  Weather &amp; Customs Intelligence ({booking?.route_id})
                </div>
                <div className="intel-reports-grid mt-2">
                  <WeatherReportCard
                    routeId={booking?.route_id}
                    weatherData={weatherError ? null : weather}
                    weatherError={weatherError}
                    loading={false}
                    compact={true}
                  />
                  <CustomsReportCard
                    routeId={booking?.route_id}
                    customsData={customsError ? null : customs}
                    customsError={customsError}
                    loading={false}
                    compact={true}
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close Breakdown
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminShipmentBreakdownModal({ isOpen, bookingId, onClose }) {
  if (!isOpen || !bookingId) return null;

  return (
    <AdminShipmentBreakdownModalContent
      key={bookingId}
      bookingId={bookingId}
      onClose={onClose}
    />
  );
}
