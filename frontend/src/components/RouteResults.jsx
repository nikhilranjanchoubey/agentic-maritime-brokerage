import React, { useState } from 'react';

export default function RouteResults({ resultState, onReset, onBookRoute }) {
  const [expandedAltId, setExpandedAltId] = useState(null);

  if (!resultState) return null;

  const { success, data, error, query } = resultState;

  if (!success || !data || data.status === 'error' || !data.recommended_route) {
    return (
      <section className="results-section" id="route-results">
        <div className="results-container">
          <div className="results-card empty-results">
            <h2 className="results-heading">Available Shipping Routes</h2>
            <p className="no-routes-message">
              No matching routes found for the selected ports.
            </p>
            {onReset && (
              <button type="button" className="btn-secondary" onClick={onReset}>
                Clear Search
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const rec = data.recommended_route;
  const alternatives = data.alternative_routes || [];
  const origin = query?.origin || data.origin;
  const destination = query?.destination || data.destination;

  return (
    <section className="results-section" id="route-results">
      <div className="results-container">
        <div className="results-header">
          <div>
            <h2 className="results-heading">Available Shipping Routes</h2>
            <p className="results-corridor">
              Showing routes for: <strong>{origin}</strong> → <strong>{destination}</strong>
            </p>
          </div>
          {onReset && (
            <button type="button" className="btn-reset-search" onClick={onReset}>
              Close Results
            </button>
          )}
        </div>

        {/* Recommended Route Card First */}
        <div className="recommended-card">
          <div className="rec-card-header">
            <div className="rec-badge-group">
              <span className="rec-badge">Recommended Route</span>
              <span className="rec-route-id">Route ID: {rec.route_id}</span>
            </div>
            {onBookRoute && (
              <button
                type="button"
                className="btn-book-route"
                onClick={() =>
                  onBookRoute({
                    ...rec,
                    origin,
                    destination,
                    quotation: data.quotation,
                    pricing: data.pricing,
                    margin: data.margin,
                  })
                }
              >
                Book This Route
              </button>
            )}
          </div>

          <div className="rec-corridor-row">
            <div className="rec-port-col">
              <span className="rec-port-label">Origin</span>
              <span className="rec-port-name">{origin}</span>
            </div>
            <div className="rec-arrow">➔</div>
            <div className="rec-port-col">
              <span className="rec-port-label">Destination</span>
              <span className="rec-port-name">{destination}</span>
            </div>
          </div>

          <div className="rec-metrics-grid">
            <div className="rec-metric-item">
              <span className="metric-label">Transit Time</span>
              <span className="metric-value">{rec.transit_days} Days</span>
            </div>

            <div className="rec-metric-item">
              <span className="metric-label">Distance</span>
              <span className="metric-value">{rec.distance_nm?.toLocaleString()} NM</span>
            </div>

            <div className="rec-metric-item">
              <span className="metric-label">Transshipments</span>
              <span className="metric-value">
                {rec.transshipments === 0 ? '0 (Direct)' : `${rec.transshipments} stop(s)`}
              </span>
            </div>

            <div className="rec-metric-item">
              <span className="metric-label">Route Score</span>
              <span className="metric-value score-highlight">
                {typeof rec.route_score === 'number' ? rec.route_score.toFixed(1) : rec.route_score} / 100
              </span>
            </div>

            <div className="rec-metric-item">
              <span className="metric-label">Total Estimated Price</span>
              <span className="metric-value price-highlight">
                ${Number(data.quotation?.total_quotation_usd || rec.total_freight_usd || rec.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
              </span>
            </div>
          </div>

          {/* Multi-Agent Commercial Quotation Breakdown */}
          {data.pricing && data.quotation && (
            <div className="quotation-breakdown-card" style={{ marginTop: '16px' }}>
              <div className="quotation-breakdown-header">
                <div className="quotation-breakdown-title">
                  <span>Itemized Surcharge Breakdown</span>
                </div>
              </div>

              <div className="surcharge-breakdown-grid">
                <div className="surcharge-item">
                  <span className="surcharge-name">Base Ocean Freight</span>
                  <span className="surcharge-val">${Number(data.pricing.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className="surcharge-desc">Standard shipping cost per TEU.</span>
                </div>
                <div className="surcharge-item">
                  <span className="surcharge-name">Fuel Surcharge</span>
                  <span className="surcharge-val">${Number(data.pricing.fuel_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className="surcharge-desc">Additional cost reflecting marine fuel expenses.</span>
                </div>
                <div className="surcharge-item">
                  <span className="surcharge-name">Port Handling Charges</span>
                  <span className="surcharge-val">${Number(data.pricing.port_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className="surcharge-desc">Fees for port handling and terminal operations.</span>
                </div>
                <div className="surcharge-item">
                  <span className="surcharge-name">Route Risk Surcharge</span>
                  <span className="surcharge-val">${Number(data.pricing.risk_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className="surcharge-desc">Additional cost associated with route-related risks.</span>
                </div>
                <div className="surcharge-item surcharge-item-demand">
                  <span className="surcharge-name">Market Demand Surcharge</span>
                  <span className="surcharge-val">
                    {(() => {
                      const demandAdj = Number(data.pricing?.demand_adjustment_usd ?? 0);
                      if (demandAdj === 0) {
                        return '$0.00';
                      }
                      if (demandAdj > 0) {
                        return `+$${demandAdj.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                      }
                      return `-$${Math.abs(demandAdj).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                    })()}
                  </span>
                  <span className="surcharge-desc">
                    Price adjustment based on current corridor demand.
                  </span>
                </div>

                <div className="surcharge-item">
                  <span className="surcharge-name">Commercial Service Charge</span>
                  <span className="surcharge-val">
                    +${Number(data.pricing?.commercial_service_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className="surcharge-desc">
                    Brokerage booking & administrative fee
                  </span>
                </div>
              </div>

              {/* Customer-Facing Price Hierarchy */}
              <div className="quotation-pricing-summary">
                <div className="quotation-summary-breakdown">
                  <div className="quotation-summary-item">
                    <span className="quotation-summary-label">Price per TEU</span>
                    <span className="quotation-summary-val font-bold text-navy">
                      ${Number(data.quotation.price_per_container_usd || data.margin?.selling_price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="quotation-summary-divider">×</div>

                  <div className="quotation-summary-item">
                    <span className="quotation-summary-label">Number of TEUs</span>
                    <span className="quotation-summary-val">
                      {data.containers || 1} {parseInt(data.containers || 1, 10) === 1 ? 'TEU' : 'TEUs'}
                    </span>
                  </div>
                </div>

                <div className="quotation-summary-total">
                  <span className="quotation-total-label">Total Estimated Price</span>
                  <span className="quotation-total-val">
                    ${Number(data.quotation.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Alternative Routes Table Below */}
        {alternatives.length > 0 && (
          <div className="alternatives-wrapper">
            <h3 className="alternatives-title">Alternative Routes ({alternatives.length})</h3>
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Route ID</th>
                    <th>Origin</th>
                    <th>Destination</th>
                    <th>Transit Days</th>
                    <th>Distance</th>
                    <th>Transshipments</th>
                    <th>Route Type</th>
                    <th>Base Freight</th>
                    <th>Total Estimated Price</th>
                    <th>Score</th>
                    {onBookRoute && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {alternatives.map((alt) => {
                    const isExpanded = expandedAltId === alt.route_id;
                    const altPricing = alt.pricing;
                    const altDemandAdj = Number(altPricing?.demand_adjustment_usd ?? 0);
                    const formattedAltDemandAdj = altDemandAdj === 0
                      ? '$0.00'
                      : (altDemandAdj > 0
                          ? `+$${altDemandAdj.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : `-$${Math.abs(altDemandAdj).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

                    return (
                      <React.Fragment key={alt.route_id}>
                        <tr>
                          <td><strong>{alt.route_id}</strong></td>
                          <td>{origin}</td>
                          <td>{destination}</td>
                          <td>{alt.transit_days} Days</td>
                          <td>{alt.distance_nm?.toLocaleString()} NM</td>
                          <td>{alt.transshipments === 0 ? '0 (Direct)' : alt.transshipments}</td>
                          <td>{alt.route_type}</td>
                          <td>${Number(alt.base_freight_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td>
                            {alt.quotation?.total_quotation_usd ? (
                              <div>
                                <strong style={{ color: '#1769AA', fontSize: '15px' }}>
                                  ${Number(alt.quotation.total_quotation_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </strong>
                                {parseInt(data.containers || 1, 10) > 1 && (
                                  <div style={{ fontSize: '11px', color: '#627D98' }}>
                                    (${Number(alt.quotation.price_per_container_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU)
                                  </div>
                                )}
                                <div style={{ marginTop: '4px' }}>
                                  <button
                                    type="button"
                                    className="btn-toggle-breakdown"
                                    onClick={() => setExpandedAltId(isExpanded ? null : alt.route_id)}
                                    title="Toggle detailed commercial surcharge breakdown"
                                  >
                                    {isExpanded ? '▲ Hide Breakdown' : '▼ View Price Breakdown'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: '#D97706', fontSize: '12px', fontStyle: 'italic' }}>Quotation unavailable</span>
                            )}
                          </td>
                          <td>
                            <span className="score-pill">
                              {typeof alt.route_score === 'number' ? alt.route_score.toFixed(1) : alt.route_score}
                            </span>
                          </td>
                          {onBookRoute && (
                            <td>
                              {alt.quotation?.total_quotation_usd ? (
                                <button
                                  type="button"
                                  className="btn-book-sm"
                                  onClick={() =>
                                    onBookRoute({
                                      ...alt,
                                      origin,
                                      destination,
                                      quotation: alt.quotation,
                                      pricing: alt.pricing,
                                      margin: alt.margin,
                                    })
                                  }
                                >
                                  Book
                                </button>
                              ) : (
                                <button type="button" className="btn-secondary btn-sm" disabled title="Quotation unavailable">
                                  Quotation unavailable
                                </button>
                              )}
                            </td>
                          )}
                        </tr>

                        {isExpanded && alt.quotation?.total_quotation_usd && (
                          <tr className="table-breakdown-row">
                            <td colSpan={onBookRoute ? 11 : 10}>
                              <div className="table-route-breakdown-card">
                                <div className="table-breakdown-header">
                                  <span className="table-breakdown-title">
                                    Itemized Price Breakdown — Route {alt.route_id} ({alt.route_type})
                                  </span>
                                  <span className="table-breakdown-rate-badge">
                                    Price per TEU: ${Number(alt.quotation.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </div>

                                <div className="table-breakdown-grid">
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Base Ocean Freight</span>
                                    <span className="tb-value">
                                      ${Number(altPricing?.base_freight_usd || alt.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Fuel Surcharge</span>
                                    <span className="tb-value">
                                      ${Number(altPricing?.fuel_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Port Handling Charges</span>
                                    <span className="tb-value">
                                      ${Number(altPricing?.port_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Route Risk Surcharge</span>
                                    <span className="tb-value">
                                      ${Number(altPricing?.risk_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Market Demand Surcharge</span>
                                    <span className="tb-value">{formattedAltDemandAdj}</span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Commercial Service Charge</span>
                                    <span className="tb-value">
                                      +${Number(altPricing?.commercial_service_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                </div>

                                <div className="table-breakdown-footer">
                                  <div className="table-breakdown-calc">
                                    <span>
                                      ${Number(alt.quotation.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU × {parseInt(data.containers || 1, 10)} {parseInt(data.containers || 1, 10) === 1 ? 'TEU' : 'TEUs'}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-total">
                                    <span className="tb-total-label">Total Estimated Price:</span>
                                    <span className="tb-total-val">
                                      ${Number(alt.quotation.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
