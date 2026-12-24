import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchAdminWeather,
  addAdminWeather,
  updateAdminWeather,
  deleteAdminWeather,
  fetchAdminCustoms,
  addAdminCustoms,
  updateAdminCustoms,
  deleteAdminCustoms,
} from '../services/api';

function getRiskTagClass(level) {
  const norm = String(level || '').toUpperCase();
  if (norm === 'HIGH') return 'intel-badge intel-badge-danger';
  if (norm === 'MEDIUM') return 'intel-badge intel-badge-warning';
  return 'intel-badge intel-badge-success';
}

function getCustomsTagClass(status) {
  const norm = String(status || '').toUpperCase();
  if (norm === 'RESTRICTED') return 'intel-badge intel-badge-danger';
  if (norm === 'WARNING') return 'intel-badge intel-badge-warning';
  return 'intel-badge intel-badge-success';
}

export function AdminWeatherDatasetTab({ onCountChange }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('All');
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [form, setForm] = useState({
    weather_id: '',
    route_id: '',
    region: '',
    wind_speed_knots: '',
    wave_height_m: '',
    visibility_km: '',
    storm_probability: '',
    weather_condition: 'Moderate',
  });

  const loadRecords = useCallback(async (p = 1, q = '', rf = 'All') => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchAdminWeather({
        page: p,
        limit: 15,
        search: q,
        risk_level: rf,
      });
      setRecords(data.weather || []);
      const tot = data.total_records || 0;
      setTotal(tot);
      setTotalPages(data.total_pages || 1);
      setPage(p);
      if (onCountChange && !q && rf === 'All') onCountChange(tot);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load weather dataset.');
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadRecords(1, '', 'All');
    });
    return () => {
      active = false;
    };
  }, [loadRecords]);

  useEffect(() => {
    if (!successMsg) return undefined;
    const t = setTimeout(() => setSuccessMsg(''), 3500);
    return () => clearTimeout(t);
  }, [successMsg]);

  const handleOpenAdd = () => {
    setEditingRouteId(null);
    setForm({
      weather_id: '',
      route_id: '',
      region: '',
      wind_speed_knots: '',
      wave_height_m: '',
      visibility_km: '',
      storm_probability: '',
      weather_condition: 'Moderate',
    });
    setModalError('');
    setShowModal(true);
  };

  const handleOpenEdit = (rec) => {
    setEditingRouteId(rec.route_id);
    setForm({
      weather_id: rec.weather_id || '',
      route_id: rec.route_id || '',
      region: rec.region || '',
      wind_speed_knots: rec.wind_speed_knots ?? '',
      wave_height_m: rec.wave_height_m ?? '',
      visibility_km: rec.visibility_km ?? '',
      storm_probability: rec.storm_probability ?? '',
      weather_condition: rec.weather_condition || 'Moderate',
    });
    setModalError('');
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!form.route_id.trim() || !form.region.trim()) {
      setModalError('Route ID and Region are required.');
      return;
    }
    setModalLoading(true);
    try {
      if (editingRouteId) {
        await updateAdminWeather(editingRouteId, {
          weather_id: form.weather_id.trim() || undefined,
          region: form.region.trim(),
          wind_speed_knots: parseFloat(form.wind_speed_knots),
          wave_height_m: parseFloat(form.wave_height_m),
          visibility_km: parseFloat(form.visibility_km),
          storm_probability: parseFloat(form.storm_probability),
          weather_condition: form.weather_condition.trim(),
        });
        setSuccessMsg(`Weather record for Route ${editingRouteId} updated in weather.csv.`);
      } else {
        const rid = form.route_id.trim().toUpperCase();
        await addAdminWeather({
          weather_id: form.weather_id.trim() || undefined,
          route_id: rid,
          region: form.region.trim(),
          wind_speed_knots: parseFloat(form.wind_speed_knots),
          wave_height_m: parseFloat(form.wave_height_m),
          visibility_km: parseFloat(form.visibility_km),
          storm_probability: parseFloat(form.storm_probability),
          weather_condition: form.weather_condition.trim(),
        });
        setSuccessMsg(`Weather record for Route ${rid} added to weather.csv.`);
      }
      setShowModal(false);
      loadRecords(page, search, riskFilter);
    } catch (err) {
      setModalError(err.message || 'Failed to save weather record.');
    } finally {
      setModalLoading(false);
    }
  };

  const handleDelete = async (routeId) => {
    if (!window.confirm(`Delete weather record for route ${routeId} from weather.csv?`)) return;
    setErrorMsg('');
    try {
      await deleteAdminWeather(routeId);
      setSuccessMsg(`Weather record for route ${routeId} deleted.`);
      loadRecords(page, search, riskFilter);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to delete weather record.');
    }
  };

  return (
    <>
      {successMsg && <div className="alert-banner alert-success mb-3">{successMsg}</div>}
      {errorMsg && <div className="alert-banner alert-danger mb-3">{errorMsg}</div>}

      <div className="card-box-header mb-3">
        <div>
          <h3 className="card-box-title">Weather Conditions Dataset (weather.csv)</h3>
          <p className="card-box-subtitle">
            Marine corridor wind speed, wave height, visibility, storm probability, and computed weather risk levels.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={handleOpenAdd}>
          + Add Weather Record
        </button>
      </div>

      <div className="filter-bar-card">
        <div className="filter-search-box">
          <input
            type="text"
            className="input-field"
            placeholder="Search Route ID, Weather ID, Region..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRecords(1, search, riskFilter)}
          />
          <select
            className="input-field"
            value={riskFilter}
            onChange={(e) => {
              setRiskFilter(e.target.value);
              loadRecords(1, search, e.target.value);
            }}
          >
            <option value="All">All Risk Levels</option>
            <option value="LOW">LOW Risk</option>
            <option value="MEDIUM">MEDIUM Risk</option>
            <option value="HIGH">HIGH Risk</option>
          </select>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => loadRecords(1, search, riskFilter)}
          >
            Search
          </button>
          {(search || riskFilter !== 'All') && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setSearch('');
                setRiskFilter('All');
                loadRecords(1, '', 'All');
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="card-box mt-3">
        {loading ? (
          <div className="loading-state">Loading weather.csv dataset...</div>
        ) : records.length === 0 ? (
          <div className="empty-state-notice">No weather records found matching criteria.</div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Weather ID</th>
                    <th>Route ID</th>
                    <th>Marine Region</th>
                    <th>Wind (kn)</th>
                    <th>Wave (m)</th>
                    <th>Visibility (km)</th>
                    <th>Storm %</th>
                    <th>Condition</th>
                    <th>Risk Level</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((w) => (
                    <tr key={w.route_id}>
                      <td className="font-mono text-xs">{w.weather_id}</td>
                      <td className="font-mono font-bold text-navy">{w.route_id}</td>
                      <td>{w.region}</td>
                      <td>{Number(w.wind_speed_knots).toFixed(1)} kn</td>
                      <td>{Number(w.wave_height_m).toFixed(1)} m</td>
                      <td>{Number(w.visibility_km).toFixed(1)} km</td>
                      <td>{Number(w.storm_probability).toFixed(1)}%</td>
                      <td>{w.weather_condition}</td>
                      <td>
                        <span className={getRiskTagClass(w.risk_level)}>{w.risk_level}</span>
                      </td>
                      <td>
                        <div className="btn-group-row">
                          <button type="button" className="btn-secondary btn-xs" onClick={() => handleOpenEdit(w)}>
                            Edit
                          </button>
                          <button type="button" className="btn-danger btn-xs" onClick={() => handleDelete(w.route_id)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span className="text-muted text-sm">
                Showing page {page} of {totalPages} ({total} total weather records)
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  disabled={page <= 1}
                  onClick={() => loadRecords(Math.max(1, page - 1), search, riskFilter)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  disabled={page >= totalPages}
                  onClick={() => loadRecords(Math.min(totalPages, page + 1), search, riskFilter)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-dialog modal-dialog-md">
            <div className="modal-header">
              <h3>{editingRouteId ? `Edit Weather (${editingRouteId})` : 'Add Weather Record'}</h3>
              <button type="button" className="modal-close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave} className="modal-body">
              {modalError && <div className="alert-banner alert-danger mb-3">{modalError}</div>}
              <div className="form-row-2">
                <div className="form-group">
                  <label>Route ID *</label>
                  <input
                    type="text"
                    className="input-field font-mono"
                    placeholder="e.g. R001"
                    value={form.route_id}
                    onChange={(e) => setForm({ ...form, route_id: e.target.value })}
                    disabled={Boolean(editingRouteId)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Weather ID</label>
                  <input
                    type="text"
                    className="input-field font-mono"
                    placeholder="Auto-generated if blank (e.g. W512)"
                    value={form.weather_id}
                    onChange={(e) => setForm({ ...form, weather_id: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-row-2 mt-2">
                <div className="form-group">
                  <label>Marine Region *</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. Arabian Sea"
                    value={form.region}
                    onChange={(e) => setForm({ ...form, region: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Weather Condition *</label>
                  <select
                    className="input-field"
                    value={form.weather_condition}
                    onChange={(e) => setForm({ ...form, weather_condition: e.target.value })}
                  >
                    <option value="Clear">Clear</option>
                    <option value="Calm">Calm</option>
                    <option value="Moderate">Moderate</option>
                    <option value="Rough">Rough</option>
                    <option value="Severe">Severe</option>
                  </select>
                </div>
              </div>
              <div className="form-row-4 mt-2">
                <div className="form-group">
                  <label>Wind (knots) *</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    className="input-field"
                    value={form.wind_speed_knots}
                    onChange={(e) => setForm({ ...form, wind_speed_knots: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Wave (m) *</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    className="input-field"
                    value={form.wave_height_m}
                    onChange={(e) => setForm({ ...form, wave_height_m: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Visibility (km) *</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    className="input-field"
                    value={form.visibility_km}
                    onChange={(e) => setForm({ ...form, visibility_km: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Storm Prob (%) *</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    className="input-field"
                    value={form.storm_probability}
                    onChange={(e) => setForm({ ...form, storm_probability: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className="modal-footer mt-4">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={modalLoading}>
                  {modalLoading ? 'Saving...' : editingRouteId ? 'Update Weather' : 'Add Weather'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export function AdminCustomsDatasetTab({ onCountChange }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [form, setForm] = useState({
    route_id: '',
    cargo_type: '',
    country_of_origin: '',
    destination_country: '',
    hs_code: '',
    commercial_invoice: 'Available',
    packing_list: 'Available',
    certificate_of_origin: 'Available',
    bill_of_lading: 'Available',
    customs_status: 'VALID',
    restricted_goods: 'No',
  });

  const loadRecords = useCallback(async (p = 1, q = '', sf = 'All') => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchAdminCustoms({
        page: p,
        limit: 15,
        search: q,
        customs_status: sf,
      });
      setRecords(data.customs || []);
      const tot = data.total_records || 0;
      setTotal(tot);
      setTotalPages(data.total_pages || 1);
      setPage(p);
      if (onCountChange && !q && sf === 'All') onCountChange(tot);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load customs dataset.');
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadRecords(1, '', 'All');
    });
    return () => {
      active = false;
    };
  }, [loadRecords]);

  useEffect(() => {
    if (!successMsg) return undefined;
    const t = setTimeout(() => setSuccessMsg(''), 3500);
    return () => clearTimeout(t);
  }, [successMsg]);

  const handleOpenAdd = () => {
    setEditingRouteId(null);
    setForm({
      route_id: '',
      cargo_type: '',
      country_of_origin: '',
      destination_country: '',
      hs_code: '',
      commercial_invoice: 'Available',
      packing_list: 'Available',
      certificate_of_origin: 'Available',
      bill_of_lading: 'Available',
      customs_status: 'VALID',
      restricted_goods: 'No',
    });
    setModalError('');
    setShowModal(true);
  };

  const handleOpenEdit = (rec) => {
    setEditingRouteId(rec.route_id);
    setForm({
      route_id: rec.route_id || '',
      cargo_type: rec.cargo_type || '',
      country_of_origin: rec.country_of_origin || '',
      destination_country: rec.destination_country || '',
      hs_code: String(rec.hs_code || ''),
      commercial_invoice: rec.commercial_invoice || 'Available',
      packing_list: rec.packing_list || 'Available',
      certificate_of_origin: rec.certificate_of_origin || 'Available',
      bill_of_lading: rec.bill_of_lading || 'Available',
      customs_status: rec.customs_status || 'VALID',
      restricted_goods: rec.restricted_goods || 'No',
    });
    setModalError('');
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!form.route_id.trim() || !form.cargo_type.trim() || !form.hs_code.trim()) {
      setModalError('Route ID, Cargo Type, and HS Code are required.');
      return;
    }
    setModalLoading(true);
    try {
      if (editingRouteId) {
        await updateAdminCustoms(editingRouteId, {
          cargo_type: form.cargo_type.trim(),
          country_of_origin: form.country_of_origin.trim(),
          destination_country: form.destination_country.trim(),
          hs_code: form.hs_code.trim(),
          commercial_invoice: form.commercial_invoice,
          packing_list: form.packing_list,
          certificate_of_origin: form.certificate_of_origin,
          bill_of_lading: form.bill_of_lading,
          customs_status: form.customs_status,
          restricted_goods: form.restricted_goods,
        });
        setSuccessMsg(`Customs record for Route ${editingRouteId} updated in customs.csv.`);
      } else {
        const rid = form.route_id.trim().toUpperCase();
        await addAdminCustoms({
          route_id: rid,
          cargo_type: form.cargo_type.trim(),
          country_of_origin: form.country_of_origin.trim(),
          destination_country: form.destination_country.trim(),
          hs_code: form.hs_code.trim(),
          commercial_invoice: form.commercial_invoice,
          packing_list: form.packing_list,
          certificate_of_origin: form.certificate_of_origin,
          bill_of_lading: form.bill_of_lading,
          customs_status: form.customs_status,
          restricted_goods: form.restricted_goods,
        });
        setSuccessMsg(`Customs record for Route ${rid} added to customs.csv.`);
      }
      setShowModal(false);
      loadRecords(page, search, statusFilter);
    } catch (err) {
      setModalError(err.message || 'Failed to save customs record.');
    } finally {
      setModalLoading(false);
    }
  };

  const handleDelete = async (routeId) => {
    if (!window.confirm(`Delete customs record for route ${routeId} from customs.csv?`)) return;
    setErrorMsg('');
    try {
      await deleteAdminCustoms(routeId);
      setSuccessMsg(`Customs record for route ${routeId} deleted.`);
      loadRecords(page, search, statusFilter);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to delete customs record.');
    }
  };

  return (
    <>
      {successMsg && <div className="alert-banner alert-success mb-3">{successMsg}</div>}
      {errorMsg && <div className="alert-banner alert-danger mb-3">{errorMsg}</div>}

      <div className="card-box-header mb-3">
        <div>
          <h3 className="card-box-title">Customs &amp; Compliance Dataset (customs.csv)</h3>
          <p className="card-box-subtitle">
            HS code classification, required export/import documents, restricted cargo flags, and clearance statuses.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={handleOpenAdd}>
          + Add Customs Record
        </button>
      </div>

      <div className="filter-bar-card">
        <div className="filter-search-box">
          <input
            type="text"
            className="input-field"
            placeholder="Search Route ID, Cargo, Country, HS Code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRecords(1, search, statusFilter)}
          />
          <select
            className="input-field"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              loadRecords(1, search, e.target.value);
            }}
          >
            <option value="All">All Statuses</option>
            <option value="VALID">VALID</option>
            <option value="WARNING">WARNING</option>
            <option value="RESTRICTED">RESTRICTED</option>
          </select>
          <button
            type="button"
            className="btn-primary btn-sm"
            onClick={() => loadRecords(1, search, statusFilter)}
          >
            Search
          </button>
          {(search || statusFilter !== 'All') && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('All');
                loadRecords(1, '', 'All');
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      <div className="card-box mt-3">
        {loading ? (
          <div className="loading-state">Loading customs.csv dataset...</div>
        ) : records.length === 0 ? (
          <div className="empty-state-notice">No customs records found matching criteria.</div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Route ID</th>
                    <th>Cargo Type</th>
                    <th>Corridor Countries</th>
                    <th>HS Code</th>
                    <th>Missing Docs</th>
                    <th>Restricted</th>
                    <th>Customs Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((c) => {
                    const missingList = Array.isArray(c.missing_documents) ? c.missing_documents : [];
                    return (
                      <tr key={c.route_id}>
                        <td className="font-mono font-bold text-navy">{c.route_id}</td>
                        <td><strong>{c.cargo_type}</strong></td>
                        <td>{c.country_of_origin} → {c.destination_country}</td>
                        <td className="font-mono text-xs">{c.hs_code}</td>
                        <td>
                          {missingList.length === 0 ? (
                            <span style={{ color: '#047857', fontWeight: 600 }}>All Available</span>
                          ) : (
                            <span style={{ color: '#B45309', fontWeight: 600 }}>
                              {missingList.length} Missing
                            </span>
                          )}
                        </td>
                        <td>{c.restricted_goods}</td>
                        <td>
                          <span className={getCustomsTagClass(c.computed_status)}>
                            {c.computed_status}
                          </span>
                        </td>
                        <td>
                          <div className="btn-group-row">
                            <button type="button" className="btn-secondary btn-xs" onClick={() => handleOpenEdit(c)}>
                              Edit
                            </button>
                            <button type="button" className="btn-danger btn-xs" onClick={() => handleDelete(c.route_id)}>
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <span className="text-muted text-sm">
                Showing page {page} of {totalPages} ({total} total customs records)
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  disabled={page <= 1}
                  onClick={() => loadRecords(Math.max(1, page - 1), search, statusFilter)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  disabled={page >= totalPages}
                  onClick={() => loadRecords(Math.min(totalPages, page + 1), search, statusFilter)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal-dialog modal-dialog-md">
            <div className="modal-header">
              <h3>{editingRouteId ? `Edit Customs (${editingRouteId})` : 'Add Customs Record'}</h3>
              <button type="button" className="modal-close-btn" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave} className="modal-body">
              {modalError && <div className="alert-banner alert-danger mb-3">{modalError}</div>}
              <div className="form-row-3">
                <div className="form-group">
                  <label>Route ID *</label>
                  <input
                    type="text"
                    className="input-field font-mono"
                    placeholder="e.g. R001"
                    value={form.route_id}
                    onChange={(e) => setForm({ ...form, route_id: e.target.value })}
                    disabled={Boolean(editingRouteId)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Cargo Type *</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.cargo_type}
                    onChange={(e) => setForm({ ...form, cargo_type: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>HS Code *</label>
                  <input
                    type="text"
                    className="input-field font-mono"
                    value={form.hs_code}
                    onChange={(e) => setForm({ ...form, hs_code: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div className="form-row-3 mt-2">
                <div className="form-group">
                  <label>Origin Country *</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.country_of_origin}
                    onChange={(e) => setForm({ ...form, country_of_origin: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Destination Country *</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.destination_country}
                    onChange={(e) => setForm({ ...form, destination_country: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Restricted Goods *</label>
                  <select
                    className="input-field"
                    value={form.restricted_goods}
                    onChange={(e) => setForm({ ...form, restricted_goods: e.target.value })}
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
              </div>
              <div className="form-row-4 mt-2">
                {[
                  ['commercial_invoice', 'Commercial Invoice'],
                  ['packing_list', 'Packing List'],
                  ['certificate_of_origin', 'Certificate of Origin'],
                  ['bill_of_lading', 'Bill of Lading'],
                ].map(([fieldKey, label]) => (
                  <div key={fieldKey} className="form-group">
                    <label>{label}</label>
                    <select
                      className="input-field"
                      value={form[fieldKey]}
                      onChange={(e) => setForm({ ...form, [fieldKey]: e.target.value })}
                    >
                      <option value="Available">Available</option>
                      <option value="Missing">Missing</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="modal-footer mt-4">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={modalLoading}>
                  {modalLoading ? 'Saving...' : editingRouteId ? 'Update Customs' : 'Add Customs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
