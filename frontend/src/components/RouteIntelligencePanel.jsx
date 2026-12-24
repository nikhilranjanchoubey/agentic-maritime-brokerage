import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CloudRain,
  ShieldCheck,
  Wind,
  Waves,
  Eye,
  CloudLightning,
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Search,
  RefreshCw,
  Package,
} from 'lucide-react';
import { fetchRouteWeather, fetchRouteCustoms } from '../services/api';

const DEFAULT_ROUTE_IDS = Array.from({ length: 511 }, (_, i) => `R${String(i + 1).padStart(3, '0')}`);

const QUICK_SAMPLE_ROUTES = [
  { id: 'R001', hint: 'Standard' },
  { id: 'R004', hint: 'High Weather' },
  { id: 'R007', hint: 'Doc Warning' },
  { id: 'R097', hint: 'Restricted' },
  { id: 'R501', hint: 'Chennai–Rotterdam' },
];

function formatDocName(key) {
  return String(key || '')
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getWeatherBadgeClass(level) {
  const norm = String(level || '').trim().toUpperCase();
  if (norm === 'HIGH') return 'intel-badge intel-badge-danger';
  if (norm === 'MEDIUM') return 'intel-badge intel-badge-warning';
  return 'intel-badge intel-badge-success';
}

function getCustomsBadgeClass(status) {
  const norm = String(status || '').trim().toUpperCase();
  if (norm === 'RESTRICTED') return 'intel-badge intel-badge-danger';
  if (norm === 'NEEDS REVIEW') return 'intel-badge intel-badge-review';
  if (norm === 'WARNING') return 'intel-badge intel-badge-warning';
  return 'intel-badge intel-badge-success';
}

export function WeatherReportCard({ routeId, weatherData, weatherError, loading, compact = false, hideRouteId = false }) {
  const weatherLevel = String(weatherData?.risk_level || '').toUpperCase();

  return (
    <article className={`intel-report-panel ${compact ? 'is-compact' : ''}`}>
      <div className="intel-panel-header">
        <div className="intel-panel-title-wrap">
          <div className="intel-panel-icon is-weather">
            <CloudRain size={17} />
          </div>
          <div>
            <h4 className="intel-panel-title">Weather Report</h4>
            <p className="intel-panel-sub">
              {weatherData
                ? (hideRouteId ? weatherData.region : `${weatherData.route_id} • ${weatherData.region}`)
                : (hideRouteId ? 'Marine Corridor Conditions' : `Route ${routeId || '—'} Marine Conditions`)}
            </p>
          </div>
        </div>

        {weatherData?.risk_level && (
          <span className={getWeatherBadgeClass(weatherLevel)}>
            {weatherLevel}
          </span>
        )}
      </div>

      {loading ? (
        <div className="intel-loading-box">Loading weather risk assessment...</div>
      ) : weatherError ? (
        <div className="intel-error-box">
          <AlertTriangle size={18} />
          <div>
            <strong>Weather Data Unavailable</strong>
            <p>{weatherError}</p>
          </div>
        </div>
      ) : weatherData ? (
        <div className="intel-panel-body">
          <div className="intel-metrics-grid">
            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <Wind size={13} />
                <span>Wind Speed</span>
              </div>
              <div className="intel-metric-val">{weatherData.wind_speed_knots} knots</div>
            </div>

            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <Waves size={13} />
                <span>Wave Height</span>
              </div>
              <div className="intel-metric-val">{weatherData.wave_height_m} m</div>
            </div>

            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <Eye size={13} />
                <span>Visibility</span>
              </div>
              <div className="intel-metric-val">{weatherData.visibility_km} km</div>
            </div>

            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <CloudLightning size={13} />
                <span>Storm Probability</span>
              </div>
              <div className="intel-metric-val">{weatherData.storm_probability}%</div>
            </div>
          </div>

          <div className="intel-summary-strip">
            <div className="intel-summary-pair">
              <span className="intel-summary-key">Condition</span>
              <span className="intel-summary-val">{weatherData.weather_condition}</span>
            </div>
            <div className="intel-summary-pair">
              <span className="intel-summary-key">Weather Risk</span>
              <span className="intel-summary-val intel-summary-badge-wrap">
                <span className={getWeatherBadgeClass(weatherLevel)}>{weatherLevel}</span>
                <span className="intel-points-text">({weatherData.risk_points}/12 pts)</span>
              </span>
            </div>
          </div>

          <div className={`intel-recommendation-box tone-${weatherLevel === 'HIGH' ? 'danger' : weatherLevel === 'MEDIUM' ? 'warning' : 'success'}`}>
            <div className="intel-rec-label">Recommendation</div>
            <div className="intel-rec-text">{weatherData.recommendation}</div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function CustomsReportCard({ routeId, customsData, customsError, loading, compact = false, hideRouteId = false }) {
  const customsStatus = String(customsData?.customs_status || '').toUpperCase();
  const docEntries = customsData?.documents ? Object.entries(customsData.documents) : [];
  const docDetails = customsData?.document_readiness?.document_details || {};
  const missingDocs = Array.isArray(customsData?.missing_documents) ? customsData.missing_documents : [];
  const validationErrors = Array.isArray(customsData?.validation_errors) ? customsData.validation_errors : [];
  const riskExplanations = Array.isArray(customsData?.risk_explanations) ? customsData.risk_explanations : [];
  const nextActions = Array.isArray(customsData?.recommended_next_actions) ? customsData.recommended_next_actions : [];
  const hsAssess = customsData?.hs_code_assessment;
  const restrictedFindings = customsData?.restricted_cargo_findings;

  return (
    <article className={`intel-report-panel ${compact ? 'is-compact' : ''}`}>
      <div className="intel-panel-header">
        <div className="intel-panel-title-wrap">
          <div className="intel-panel-icon is-customs">
            <ShieldCheck size={17} />
          </div>
          <div>
            <h4 className="intel-panel-title">Customs Report</h4>
            <p className="intel-panel-sub">
              {customsData
                ? (hideRouteId
                    ? `${customsData.country_of_origin} → ${customsData.destination_country}`
                    : `${customsData.route_id} • ${customsData.country_of_origin} → ${customsData.destination_country}`)
                : (hideRouteId ? 'Preliminary Compliance Screening' : `Route ${routeId || '—'} Clearance & Compliance`)}
            </p>
          </div>
        </div>

        {customsData?.customs_status && (
          <span className={getCustomsBadgeClass(customsStatus)}>
            {customsStatus}
          </span>
        )}
      </div>

      {loading ? (
        <div className="intel-loading-box">Loading customs & document screening...</div>
      ) : customsError ? (
        <div className="intel-error-box">
          <AlertTriangle size={18} />
          <div>
            <strong>Customs Data Unavailable</strong>
            <p>{customsError}</p>
          </div>
        </div>
      ) : customsData ? (
        <div className="intel-panel-body">
          <div className="intel-customs-meta-grid">
            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <Package size={13} />
                <span>Cargo Type</span>
              </div>
              <div className="intel-metric-val">
                {customsData.cargo_type}
                {customsData.cargo_details?.cargo_description ? (
                  <div className="text-xs text-muted" style={{ fontWeight: 500, marginTop: '2px' }}>
                    {customsData.cargo_details.cargo_description}
                    {customsData.cargo_details?.cargo_weight_kg ? ` • ${Number(customsData.cargo_details.cargo_weight_kg).toLocaleString()} kg` : ''}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="intel-metric-tile">
              <div className="intel-metric-label">
                <FileCheck2 size={13} />
                <span>HS Code &amp; Terms</span>
              </div>
              <div className="intel-metric-val font-mono">
                {customsData.hs_code || '—'}
                {customsData.incoterm && <span className="text-xs text-muted" style={{ fontFamily: 'inherit', marginLeft: '6px' }}>• {customsData.incoterm}</span>}
                {hsAssess?.chapter_title && (
                  <div className="text-xs text-muted" style={{ fontFamily: 'inherit', fontWeight: 500, marginTop: '2px' }}>
                    Ch. {hsAssess.chapter}: {hsAssess.chapter_title}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="intel-docs-block">
            <div className="intel-subblock-header">
              <span>
                {customsData.document_readiness?.readiness_summary
                  ? `Documents (${customsData.document_readiness.readiness_summary})`
                  : 'Required Documents'}
              </span>
              <span className={getCustomsBadgeClass(customsStatus)}>{customsStatus}</span>
            </div>
            <div className="intel-docs-grid">
              {docEntries.map(([docKey, docStatus]) => {
                const low = String(docStatus || '').trim().toLowerCase();
                const isAvailable = low === 'available' || low === 'ready';
                const isPending = low === 'pending';
                const isNA = low === 'not applicable' || low === 'na' || low === 'n/a';
                const stateCls = isAvailable ? 'is-ok' : isPending ? 'is-pending' : isNA ? 'is-na' : 'is-missing';
                const detailMeta = docDetails[docKey];
                return (
                  <div key={docKey} className={`intel-doc-item ${stateCls}`} title={detailMeta?.verification_state || ''}>
                    <div>
                      <span className="intel-doc-name">{formatDocName(docKey)}</span>
                      {detailMeta?.verification_state && (
                        <div className="text-xs text-muted" style={{ fontSize: '10.5px', lineHeight: 1.2 }}>
                          {detailMeta.verification_state}
                        </div>
                      )}
                    </div>
                    <span className={`intel-doc-pill ${stateCls}`}>
                      {isAvailable ? <CheckCircle2 size={12} /> : isPending || isNA ? <AlertTriangle size={12} /> : <XCircle size={12} />}
                      <span>{docStatus}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="intel-summary-strip">
            <div className="intel-summary-pair">
              <span className="intel-summary-key">Missing Documents</span>
              <span className="intel-summary-val">
                {missingDocs.length === 0 ? (
                  <span className="intel-none-missing">None (Complete)</span>
                ) : (
                  <span className="intel-missing-tags">
                    {missingDocs.map((m) => (
                      <span key={m} className="intel-missing-chip">{formatDocName(m)}</span>
                    ))}
                  </span>
                )}
              </span>
            </div>
            <div className="intel-summary-pair">
              <span className="intel-summary-key">Customs Status</span>
              <span className="intel-summary-val intel-summary-badge-wrap">
                <span className={getCustomsBadgeClass(customsStatus)}>{customsStatus}</span>
                {customsData.restricted_goods && (
                  <span className="intel-restricted-note">Restricted Goods Flagged</span>
                )}
              </span>
            </div>
          </div>

          {(validationErrors.length > 0 || riskExplanations.length > 0 || restrictedFindings?.matched_rules?.length > 0) && (
            <div className="intel-findings-box">
              <div className="intel-rec-label" style={{ marginBottom: '4px' }}>Validation &amp; Risk Findings</div>
              <ul className="intel-findings-list">
                {riskExplanations.map((item, idx) => (
                  <li key={`risk-${idx}`}>{item}</li>
                ))}
                {riskExplanations.length === 0 && validationErrors.map((err, idx) => (
                  <li key={`err-${idx}`}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className={`intel-recommendation-box tone-${customsStatus === 'RESTRICTED' ? 'danger' : (customsStatus === 'WARNING' || customsStatus === 'NEEDS REVIEW') ? 'warning' : 'success'}`}>
            <div className="intel-rec-label">
              {customsData.screening_stage || 'Preliminary Recommendation'}
            </div>
            <div className="intel-rec-text">{customsData.recommendation}</div>
            {nextActions.length > 0 && (
              <div className="text-xs" style={{ marginTop: '6px', opacity: 0.92 }}>
                <strong>Next Action:</strong> {nextActions[0]}
              </div>
            )}
            {(customsData.disclaimer || customsData.data_note) && (
              <div className="text-xs text-muted" style={{ marginTop: '5px', fontSize: '10.5px' }}>
                {customsData.disclaimer || customsData.data_note}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Self-fetching side-by-side Weather & Customs cards for inline Route Breakdown rows
 */
export function RouteWeatherCustomsInline({ routeId, hideRouteId = false, customsOverride = null }) {
  const [state, setState] = useState({
    loading: true,
    weatherData: null,
    customsData: null,
    weatherError: '',
    customsError: '',
  });

  useEffect(() => {
    let active = true;
    const cleanId = String(routeId || '').trim().toUpperCase();
    if (!cleanId) return undefined;

    Promise.allSettled([fetchRouteWeather(cleanId), fetchRouteCustoms(cleanId)]).then(
      ([weatherRes, customsRes]) => {
        if (!active) return;
        const baseCustoms = customsRes.status === 'fulfilled' ? customsRes.value : null;
        setState({
          loading: false,
          weatherData: weatherRes.status === 'fulfilled' ? weatherRes.value : null,
          weatherError:
            weatherRes.status === 'rejected'
              ? weatherRes.reason?.message || 'Weather data unavailable.'
              : '',
          customsData: customsOverride || baseCustoms,
          customsError:
            customsOverride
              ? ''
              : customsRes.status === 'rejected'
                ? customsRes.reason?.message || 'Customs data unavailable.'
                : '',
        });
      }
    );

    return () => {
      active = false;
    };
  }, [routeId, customsOverride]);

  return (
    <div className="intel-reports-grid mt-3">
      <WeatherReportCard
        routeId={routeId}
        weatherData={state.weatherData}
        weatherError={state.weatherError}
        loading={state.loading}
        compact={true}
        hideRouteId={hideRouteId}
      />
      <CustomsReportCard
        routeId={routeId}
        customsData={customsOverride || state.customsData}
        customsError={state.customsError}
        loading={state.loading}
        compact={true}
        hideRouteId={hideRouteId}
      />
    </div>
  );
}

export default function RouteIntelligencePanel({
  routeOptions = [],
  externalRouteId = '',
  title = 'Route Weather & Customs Intelligence',
  subtitle = 'Inspect maritime weather risks, HS classification, and customs compliance before dispatch.',
}) {
  const initialId = (externalRouteId || '').trim().toUpperCase();
  const [selectedRoute, setSelectedRoute] = useState(initialId);
  const [routeInput, setRouteInput] = useState(initialId);

  const [weatherData, setWeatherData] = useState(null);
  const [customsData, setCustomsData] = useState(null);
  const [weatherError, setWeatherError] = useState('');
  const [customsError, setCustomsError] = useState('');
  const [inputError, setInputError] = useState('');
  const [loading, setLoading] = useState(Boolean(initialId));

  const normalizedOptions = useMemo(() => {
    const map = new Map();
    if (Array.isArray(routeOptions) && routeOptions.length > 0) {
      routeOptions.forEach((item) => {
        if (typeof item === 'string') {
          const rid = item.trim().toUpperCase();
          if (rid) map.set(rid, { route_id: rid, label: rid });
        } else if (item && item.route_id) {
          const rid = String(item.route_id).trim().toUpperCase();
          const lane = item.origin && item.destination ? ` — ${item.origin} → ${item.destination}` : '';
          map.set(rid, { route_id: rid, label: `${rid}${lane}` });
        }
      });
    }
    DEFAULT_ROUTE_IDS.forEach((rid) => {
      if (!map.has(rid)) {
        map.set(rid, { route_id: rid, label: rid });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.route_id.localeCompare(b.route_id));
  }, [routeOptions]);

  const loadIntelligence = useCallback(async (targetRouteId) => {
    const cleanId = String(targetRouteId || '').trim().toUpperCase();
    if (!cleanId) {
      setInputError('Please enter or select a valid Route ID (e.g. R001).');
      return;
    }
    setInputError('');
    setLoading(true);
    setWeatherError('');
    setCustomsError('');

    const [weatherRes, customsRes] = await Promise.allSettled([
      fetchRouteWeather(cleanId),
      fetchRouteCustoms(cleanId),
    ]);

    if (weatherRes.status === 'fulfilled') {
      setWeatherData(weatherRes.value);
      setWeatherError('');
    } else {
      setWeatherData(null);
      setWeatherError(weatherRes.reason?.message || `No weather information found for route ${cleanId}.`);
    }

    if (customsRes.status === 'fulfilled') {
      setCustomsData(customsRes.value);
      setCustomsError('');
    } else {
      setCustomsData(null);
      setCustomsError(customsRes.reason?.message || `No customs information found for route ${cleanId}.`);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    const target = (externalRouteId || '').trim().toUpperCase();
    Promise.resolve().then(() => {
      if (!active) return;
      setSelectedRoute(target);
      setRouteInput(target);
      if (target) {
        loadIntelligence(target);
      } else {
        setWeatherData(null);
        setCustomsData(null);
        setWeatherError('');
        setCustomsError('');
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [externalRouteId, loadIntelligence]);

  const handleSelectChange = (e) => {
    const nextId = e.target.value;
    setSelectedRoute(nextId);
    setRouteInput(nextId);
    if (!nextId) {
      setWeatherData(null);
      setCustomsData(null);
      setWeatherError('');
      setCustomsError('');
      setInputError('');
      setLoading(false);
      return;
    }
    loadIntelligence(nextId);
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    const cleanId = routeInput.trim().toUpperCase();
    if (!cleanId) {
      setInputError('Please enter a Route ID (for example: R001).');
      return;
    }
    setSelectedRoute(cleanId);
    setRouteInput(cleanId);
    loadIntelligence(cleanId);
  };

  const handleQuickPick = (rid) => {
    setSelectedRoute(rid);
    setRouteInput(rid);
    loadIntelligence(rid);
  };

  return (
    <section className="card-box intel-section-card" aria-label="Weather and Customs Route Intelligence">
      <div className="card-box-header intel-section-header">
        <div>
          <div className="intel-kicker-row">
            <span className="intel-kicker-pill">Agentic Corridor Risk & Compliance</span>
          </div>
          <h3 className="card-box-title">{title}</h3>
          <p className="card-box-subtitle">{subtitle}</p>
        </div>

        <button
          type="button"
          className="btn-secondary btn-sm btn-with-icon"
          onClick={() => loadIntelligence(selectedRoute || routeInput)}
          disabled={loading || (!selectedRoute && !routeInput.trim())}
          title="Refresh Weather & Customs assessment"
        >
          <RefreshCw size={14} className={loading ? 'icon-spin' : ''} />
          <span>{loading ? 'Assessing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Route Selection Controls */}
      <form onSubmit={handleFormSubmit} className="intel-selector-bar">
        <div className="intel-selector-group">
          <label htmlFor={`intel-select-${title.replace(/\s+/g, '-')}`} className="intel-field-label">
            Select Shipping Route
          </label>
          <select
            id={`intel-select-${title.replace(/\s+/g, '-')}`}
            className="input-field intel-route-select"
            value={
              !selectedRoute
                ? ''
                : normalizedOptions.some((o) => o.route_id === selectedRoute)
                  ? selectedRoute
                  : '__custom__'
            }
            onChange={handleSelectChange}
            disabled={loading}
          >
            <option value="">-- Select a Shipping Route --</option>
            {selectedRoute && !normalizedOptions.some((o) => o.route_id === selectedRoute) && (
              <option value="__custom__">Custom ({selectedRoute})</option>
            )}
            {normalizedOptions.map((opt) => (
              <option key={opt.route_id} value={opt.route_id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="intel-selector-group intel-input-group">
          <label htmlFor={`intel-input-${title.replace(/\s+/g, '-')}`} className="intel-field-label">
            Or Enter Route ID
          </label>
          <div className="intel-input-row">
            <input
              id={`intel-input-${title.replace(/\s+/g, '-')}`}
              type="text"
              className="input-field font-mono"
              placeholder="e.g. R001"
              value={routeInput}
              onChange={(e) => {
                setRouteInput(e.target.value.toUpperCase());
                if (inputError) setInputError('');
              }}
            />
            <button type="submit" className="btn-primary btn-sm btn-with-icon" disabled={loading}>
              <Search size={14} />
              <span>Assess Route</span>
            </button>
          </div>
        </div>

        <div className="intel-quick-picks">
          <span className="intel-quick-label">Quick Check:</span>
          {QUICK_SAMPLE_ROUTES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`intel-quick-chip ${selectedRoute === item.id ? 'active' : ''}`}
              onClick={() => handleQuickPick(item.id)}
              disabled={loading}
              title={`Load ${item.id} (${item.hint})`}
            >
              <span className="font-mono">{item.id}</span>
              <span className="intel-chip-hint">{item.hint}</span>
            </button>
          ))}
        </div>
      </form>

      {inputError && (
        <div className="alert-banner alert-danger mt-2">{inputError}</div>
      )}

      {/* Dual Side-by-Side Intelligence Reports (Only shown after a Route ID is selected) */}
      {!selectedRoute ? (
        <div className="intel-placeholder-box mt-3">
          Select a shipping route from the dropdown, enter a Route ID (e.g., <span className="font-mono">R001</span>), or pick a Quick Check option above to load Weather &amp; Customs reports.
        </div>
      ) : (
        <div className="intel-reports-grid mt-3">
          <WeatherReportCard
            routeId={selectedRoute}
            weatherData={weatherData}
            weatherError={weatherError}
            loading={loading}
          />
          <CustomsReportCard
            routeId={selectedRoute}
            customsData={customsData}
            customsError={customsError}
            loading={loading}
          />
        </div>
      )}
    </section>
  );
}
