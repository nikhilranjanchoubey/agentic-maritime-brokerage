import React, { useState, useEffect } from 'react';
import {
  Compass,
  Fuel,
  FileCheck,
  PackageCheck,
  Route,
  Calculator,
  GitCompareArrows,
  FileText,
  Ship,
  Container,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchPorts,
  fetchRouteOrigins,
  fetchRouteDestinations,
  analyzeRoute,
  createShipmentBooking,
  fetchUserBookings,
  cancelUserShipment,
} from '../services/api';
import ShipmentTrackingModal from './ShipmentTrackingModal';
import AccountProfileModal from './AccountProfileModal';

const CARGO_TYPES = [
  'Dry Container (General)',
  'Refrigerated (Reefer)',
  'Electronics',
  'Hazardous Cargo',
  'Bulk Liquid (Tank)',
  'Flat Rack / Oversized',
];

// Helper to get today's local date string formatted as YYYY-MM-DD
const getTodayDateString = () => {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export default function ShipperDashboard({
  onBackToHome,
  onOpenAuth,
  activeTab: controlledActiveTab,
  setActiveTab: controlledSetActiveTab,
  onNavClick,
}) {
  const { user, isAuthenticated, logout } = useAuth();

  // Route Search Form State
  const [origins, setOrigins] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [selectedOrigin, setSelectedOrigin] = useState('');
  const [selectedDestination, setSelectedDestination] = useState('');
  const [cargoType, setCargoType] = useState('Dry Container (General)');
  const [containers, setContainers] = useState(1);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisResult, setAnalysisResult] = useState(null);
  const [expandedRouteId, setExpandedRouteId] = useState(null);

  // Booking Modal State
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [selectedRouteForBooking, setSelectedRouteForBooking] = useState(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingSuccess, setBookingSuccess] = useState('');
  const [bookingForm, setBookingForm] = useState({
    cargo_desc: '',
    shipper_name: user?.full_name || '',
    contact_phone: user?.phone || '',
    pickup_address: user?.address || '',
    delivery_address: '',
    pickup_date: getTodayDateString(),
  });

  // Tab State: 'home' | 'consignments' (supports controlled prop from App or internal state)
  const [internalActiveTab, setInternalActiveTab] = useState('home');
  const activeTab = controlledActiveTab !== undefined ? controlledActiveTab : internalActiveTab;
  const setActiveTab = controlledSetActiveTab !== undefined ? controlledSetActiveTab : setInternalActiveTab;

  // User Bookings State
  const [userBookings, setUserBookings] = useState([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  // Tracking Modal State
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [trackingBookingId, setTrackingBookingId] = useState(null);

  // Clear booking notifications on sign out or auth changes
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setBookingSuccess('');
      setBookingError('');
    }
  }, [isAuthenticated, user]);

  // Automatically dismiss booking success banner after 4 seconds (visible for 2-5 sec)
  useEffect(() => {
    if (bookingSuccess) {
      const timer = setTimeout(() => {
        setBookingSuccess('');
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [bookingSuccess]);

  // Prevent background scrolling while any modal is open
  useEffect(() => {
    if (showBookingModal || trackingModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [showBookingModal, trackingModalOpen]);

  // Load Origins and User Bookings on mount or authentication change
  useEffect(() => {
    async function initData() {
      try {
        const fetchTasks = [fetchRouteOrigins()];
        if (isAuthenticated) {
          fetchTasks.push(fetchUserBookings().catch(() => []));
        }
        const [origs, bks] = await Promise.all(fetchTasks);
        if (origs && origs.length > 0) {
          setOrigins(origs);
          if (origs.includes('Chennai')) {
            setSelectedOrigin('Chennai');
          } else {
            setSelectedOrigin(origs[0]);
          }
        } else {
          const portList = await fetchPorts();
          const pNames = portList.map((p) => p.name);
          setOrigins(pNames);
          if (pNames.length > 0) setSelectedOrigin(pNames[0]);
        }
        if (isAuthenticated && bks) {
          setUserBookings(bks || []);
        } else {
          setUserBookings([]);
        }
      } catch (err) {
        console.error('Initialization error:', err);
      }
    }
    initData();
  }, [isAuthenticated]);

  // Keep booking form values synced with authenticated user profile
  useEffect(() => {
    if (user) {
      setBookingForm((prev) => ({
        ...prev,
        shipper_name: user.full_name || prev.shipper_name,
        contact_phone: user.phone || prev.contact_phone,
        pickup_address: user.address || prev.pickup_address,
      }));
    }
  }, [user]);

  // Handle Tab Switch with Authentication Guard
  const handleTabClick = (tab) => {
    if (tab === 'how-it-works' || tab === 'manual') {
      if (onNavClick) onNavClick('how-it-works');
      return;
    }
    if (tab === 'consignments' && !isAuthenticated) {
      if (onOpenAuth) onOpenAuth('login');
      return;
    }
    setActiveTab(tab);
  };

  // Whenever origin changes, load valid destinations for that origin
  useEffect(() => {
    async function loadDestinationsForOrigin() {
      if (!selectedOrigin) {
        setDestinations([]);
        setSelectedDestination('');
        return;
      }
      try {
        const dests = await fetchRouteDestinations(selectedOrigin);
        if (dests && dests.length > 0) {
          setDestinations(dests);
          if (dests.includes('Rotterdam')) {
            setSelectedDestination('Rotterdam');
          } else {
            setSelectedDestination(dests[0]);
          }
        } else {
          const portList = await fetchPorts();
          const filtered = portList.map((p) => p.name).filter((p) => p !== selectedOrigin);
          setDestinations(filtered);
          setSelectedDestination(filtered[0] || '');
        }
      } catch (err) {
        console.error('Failed to load destinations:', err);
      }
    }
    loadDestinationsForOrigin();
  }, [selectedOrigin]);

  // Load User Bookings
  const loadBookings = async () => {
    setBookingsLoading(true);
    try {
      const data = await fetchUserBookings();
      setUserBookings(data || []);
    } catch (err) {
      console.error('Failed to fetch user bookings:', err);
    } finally {
      setBookingsLoading(false);
    }
  };

  const handleCancelConsignment = async (bookingId) => {
    if (!window.confirm(`Are you sure you want to cancel consignment ${bookingId}?`)) {
      return;
    }
    try {
      await cancelUserShipment(bookingId);
      setBookingSuccess(`Consignment ${bookingId} has been successfully cancelled.`);
      loadBookings();
    } catch (err) {
      alert(err.message || 'Failed to cancel consignment.');
    }
  };

  // Reset Search Fields
  const handleReset = () => {
    setSelectedOrigin(origins[0] || '');
    setCargoType('Dry Container (General)');
    setContainers(1);
    setAnalysisResult(null);
    setSelectedRouteForBooking(null);
    setAnalysisError('');
    setExpandedRouteId(null);
  };

  // Analyze Optimal Route
  const handleAnalyze = async (e) => {
    e.preventDefault();
    setAnalysisError('');
    setBookingSuccess('');
    setExpandedRouteId(null);

    if (!selectedOrigin || !selectedDestination) {
      setAnalysisError('Please select both an Origin Port and a Destination Port.');
      return;
    }

    if (selectedOrigin.trim().toLowerCase() === selectedDestination.trim().toLowerCase()) {
      setAnalysisError('Origin Port and Destination Port cannot be identical.');
      return;
    }

    setAnalyzing(true);
    try {
      const res = await analyzeRoute({
        origin: selectedOrigin,
        destination: selectedDestination,
        cargo_type: cargoType,
        containers: parseInt(containers, 10) || 1,
      });

      if (res.status === 'error') {
        setAnalysisError(res.message || 'No matching route is currently available for this port combination.');
        setAnalysisResult(null);
        setSelectedRouteForBooking(null);
      } else {
        setAnalysisResult(res);
        setSelectedRouteForBooking(res.recommended_route || null);
      }
    } catch (err) {
      setAnalysisError(err.message || 'Failed to analyze optimal maritime route.');
      setAnalysisResult(null);
      setSelectedRouteForBooking(null);
    } finally {
      setAnalyzing(false);
    }
  };

  // Open Booking Modal for Route (defaults to recommended route, or specified route from table)
  const handleOpenBooking = (routeToBook = null) => {
    if (!isAuthenticated) {
      if (onOpenAuth) onOpenAuth('login');
      return;
    }
    const rawTarget = routeToBook || selectedRouteForBooking || analysisResult?.recommended_route;
    if (!rawTarget) return;

    // Strict validation: NEVER allow booking an unadjusted base freight route without complete quotation
    const quoteTotal = rawTarget.quotation?.total_quotation_usd ?? rawTarget.total_quotation_usd;
    if (quoteTotal === undefined || quoteTotal === null) {
      alert('A complete commercial quotation is required before booking this corridor. Please select a quoted route.');
      return;
    }

    const target = {
      ...rawTarget,
      quotation: rawTarget.quotation || analysisResult?.quotation,
      pricing: rawTarget.pricing || analysisResult?.pricing,
      margin: rawTarget.margin || analysisResult?.margin,
      origin: rawTarget.origin || analysisResult?.origin,
      destination: rawTarget.destination || analysisResult?.destination,
    };
    setSelectedRouteForBooking(target);
    setBookingError('');
    setBookingForm({
      cargo_desc: '',
      shipper_name: user?.full_name || '',
      contact_phone: user?.phone || '',
      pickup_address: user?.address || '',
      delivery_address: '',
      pickup_date: getTodayDateString(),
    });
    setShowBookingModal(true);
  };

  // Submit Shipment Booking Request
  const handleSubmitBooking = async (e) => {
    e.preventDefault();
    const target = selectedRouteForBooking || analysisResult?.recommended_route;
    if (!target) return;

    setBookingError('');

    if (!bookingForm.cargo_desc.trim()) {
      setBookingError('Please enter a description for your cargo.');
      return;
    }
    if (!bookingForm.shipper_name.trim()) {
      setBookingError('Shipper name is required.');
      return;
    }
    if (/\d/.test(bookingForm.shipper_name) || !/^[a-zA-Z\s'-]+$/.test(bookingForm.shipper_name.trim())) {
      setBookingError('Shipper name must contain letters only (no numbers allowed).');
      return;
    }
    const cleanPhone = bookingForm.contact_phone.replace(/\D/g, '');
    if (!bookingForm.contact_phone.trim()) {
      setBookingError('Contact phone number is required.');
      return;
    }
    if (cleanPhone.length !== 10 || /\D/.test(bookingForm.contact_phone.trim())) {
      setBookingError('Contact phone number must be of 10 digits only (numbers only).');
      return;
    }
    if (!bookingForm.pickup_address.trim()) {
      setBookingError('Pickup address is required.');
      return;
    }
    if (!bookingForm.delivery_address.trim()) {
      setBookingError('Delivery address is required.');
      return;
    }

    setBookingLoading(true);
    try {
      const contCount = parseInt(containers, 10) || 1;
      const quotedTotal = target.quotation?.total_quotation_usd ?? target.total_quotation_usd;
      if (quotedTotal === undefined || quotedTotal === null) {
        setBookingError('Cannot submit booking: Commercial quotation is missing for this corridor. Unadjusted base freight cannot be booked.');
        setBookingLoading(false);
        return;
      }
      const totalFreight = Number(quotedTotal);

      const bookingPayload = {
        route_id: target.route_id,
        origin: analysisResult.origin,
        destination: analysisResult.destination,
        cargo_desc: bookingForm.cargo_desc.trim(),
        cargo_type: cargoType,
        containers: contCount,
        shipper_name: bookingForm.shipper_name.trim(),
        contact_phone: bookingForm.contact_phone.trim(),
        pickup_address: bookingForm.pickup_address.trim(),
        delivery_address: bookingForm.delivery_address.trim(),
        pickup_date: bookingForm.pickup_date,
        transit_days: target.transit_days,
        distance_nm: target.distance_nm,
        transshipments: target.transshipments,
        freight_usd: totalFreight,
      };

      const res = await createShipmentBooking(bookingPayload);
      const newBooking = res.booking;

      setBookingSuccess(
        `✓ Shipment booking request submitted successfully! Booking ID: ${newBooking.booking_id}. Your request is currently Pending administrator approval.`
      );
      setBookingForm({
        cargo_desc: '',
        shipper_name: user?.full_name || '',
        contact_phone: user?.phone || '',
        pickup_address: user?.address || '',
        delivery_address: '',
        pickup_date: getTodayDateString(),
      });
      setShowBookingModal(false);
      setSelectedRouteForBooking(null);
      setActiveTab('consignments');
      loadBookings();
    } catch (err) {
      setBookingError(err.message || 'Failed to submit shipment booking request.');
    } finally {
      setBookingLoading(false);
    }
  };

  // Prepare full comparison list (Rank 1 recommended + alternatives)
  // All score metrics (Transit Score, Distance Score, Transshipment Score, Overall Score) removed per user instruction.
  const comparisonList = [];
  if (analysisResult?.recommended_route) {
    const rec = analysisResult.recommended_route;
    const contCount = parseInt(containers, 10) || 1;
    const recQuotation = rec.quotation || analysisResult.quotation;
    comparisonList.push({
      rank: 1,
      route_id: rec.route_id,
      route_type: rec.route_type,
      transit_days: rec.transit_days,
      distance_nm: rec.distance_nm,
      transshipments: rec.transshipments,
      base_freight_usd: rec.base_freight_usd,
      price_per_container_usd: recQuotation?.price_per_container_usd,
      total_quotation_usd: recQuotation?.total_quotation_usd,
      has_quotation: Boolean(recQuotation?.total_quotation_usd),
      raw_route: {
        ...rec,
        quotation: recQuotation,
        pricing: rec.pricing || analysisResult.pricing,
        margin: rec.margin || analysisResult.margin,
        origin: analysisResult.origin,
        destination: analysisResult.destination,
      },
    });

    if (analysisResult.alternative_routes && analysisResult.alternative_routes.length > 0) {
      analysisResult.alternative_routes.forEach((alt, idx) => {
        const altQuotation = alt.quotation;
        comparisonList.push({
          rank: idx + 2,
          route_id: alt.route_id,
          route_type: alt.route_type,
          transit_days: alt.transit_days,
          distance_nm: alt.distance_nm,
          transshipments: alt.transshipments,
          base_freight_usd: alt.base_freight_usd,
          price_per_container_usd: altQuotation?.price_per_container_usd,
          total_quotation_usd: altQuotation?.total_quotation_usd,
          has_quotation: Boolean(altQuotation?.total_quotation_usd),
          raw_route: {
            ...alt,
            quotation: altQuotation,
            pricing: alt.pricing,
            margin: alt.margin,
            origin: analysisResult.origin,
            destination: analysisResult.destination,
          },
        });
      });
    }
  }

  return (
    <div className="shipper-container">
      {/* Top Header */}
      <header className="shipper-header-nav">
        <div className="shipper-header-brand" onClick={() => handleTabClick('home')} style={{ cursor: 'pointer' }}>
          <img src="/searoute-logo.jpg" alt="SeaRoute Logo" className="brand-logo-img" />
          <h1 className="shipper-brand-title">SeaRoute</h1>
        </div>

        {/* Shipper Navigation Tabs */}
        <nav className="shipper-nav-tabs">
          <button
            type="button"
            className={`shipper-nav-btn ${activeTab === 'home' ? 'active' : ''}`}
            onClick={() => handleTabClick('home')}
          >
            Home
          </button>
          <button
            type="button"
            className={`shipper-nav-btn ${activeTab === 'consignments' ? 'active' : ''}`}
            onClick={() => handleTabClick('consignments')}
          >
            My Consignment
          </button>
          <button
            type="button"
            className={`shipper-nav-btn ${activeTab === 'how-it-works' ? 'active' : ''}`}
            onClick={() => handleTabClick('how-it-works')}
          >
            How It Works
          </button>
        </nav>

        <div className="shipper-header-actions">
          {isAuthenticated ? (
            <>
              <button
                type="button"
                className="shipper-badge profile-trigger-btn"
                onClick={() => setProfileModalOpen(true)}
                title="View & edit account profile"
              >
                <span className="user-avatar-circle">
                  {(user?.first_name || user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
                </span>
                <span className="user-name-text">
                  {user?.full_name || user?.email?.split('@')[0] || 'Shipper'}
                </span>
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={logout}>
                Sign Out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => onOpenAuth && onOpenAuth('login')}
              >
                Sign In
              </button>
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => onOpenAuth && onOpenAuth('signup')}
              >
                Register
              </button>
            </>
          )}
        </div>
      </header>

      <div className="shipper-body">
        {bookingSuccess && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{bookingSuccess}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setBookingSuccess('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        {/* =========================================================================
            TAB 1: HOME (QUOTATION & BOOKING, WHY CHOOSE US, PLATFORM FEATURES)
        ========================================================================= */}
        {activeTab === 'home' && (
          <>
            {/* SECTION 4.1: MARITIME FREIGHT QUOTATION & BOOKING */}
            <section id="route-quotation-card" className="card-box">
          <div className="card-box-header">
            <div>
              <h2 className="card-box-title">Maritime Freight Quotation & Booking</h2>
              <p className="card-box-subtitle">
                Find suitable shipping routes and compare freight options for your cargo.
              </p>
            </div>
          </div>

          <form onSubmit={handleAnalyze} className="quotation-form">
            {analysisError && <div className="alert-banner alert-danger">{analysisError}</div>}

            <div className="form-row-4">
              {/* 1. Origin Port */}
              <div className="form-group">
                <label>Origin Port (Departure) *</label>
                <select
                  className="input-field"
                  value={selectedOrigin}
                  onChange={(e) => setSelectedOrigin(e.target.value)}
                  required
                >
                  {origins.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Destination Port (filtered for origin) */}
              <div className="form-group">
                <label>Destination Port (Discharge) *</label>
                <select
                  className="input-field"
                  value={selectedDestination}
                  onChange={(e) => setSelectedDestination(e.target.value)}
                  required
                >
                  {destinations.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Cargo Type */}
              <div className="form-group">
                <label>Cargo Type *</label>
                <select
                  className="input-field"
                  value={cargoType}
                  onChange={(e) => setCargoType(e.target.value)}
                >
                  {CARGO_TYPES.map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4. Number of Containers */}
              <div className="form-group">
                <label>Number of Containers (TEU) *</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  className="input-field"
                  value={containers}
                  onChange={(e) => setContainers(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-actions-row">
              <button type="button" className="btn-secondary" onClick={handleReset}>
                Reset Fields
              </button>
              <button type="submit" className="btn-primary" disabled={analyzing}>
                {analyzing ? 'Analyzing Corridor...' : 'Analyze Optimal Route'}
              </button>
            </div>
          </form>
        </section>

        {/* =========================================================================
            SECTION 4.2: RECOMMENDED ROUTE RESULT (CLEAN 5 CARDS, NO FORMULA BOX)
        ========================================================================= */}
        {analysisResult?.recommended_route && (
          <section className="card-box mt-4">
            <div className="card-box-header">
              <div>
                <span className="badge-highlight">★ RECOMMENDED OPTIMAL CORRIDOR</span>
                <h2 className="card-box-title mt-1">
                  Recommended Route: {analysisResult.origin} → {analysisResult.destination}
                </h2>
                <p className="card-box-subtitle">
                  Optimized for transit speed, voyage distance, and minimal transshipments across active trade lanes.
                </p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  handleOpenBooking({
                    ...analysisResult.recommended_route,
                    quotation: analysisResult.quotation,
                    pricing: analysisResult.pricing,
                    margin: analysisResult.margin,
                    origin: analysisResult.origin,
                    destination: analysisResult.destination,
                  })
                }
              >
                Request Shipment Booking on this Route
              </button>
            </div>

            {/* Exactly Five Information Cards: Route ID, Transit Time, Voyage Distance (in nm), Transshipments, Total Freight Cost */}
            <div className="route-metrics-grid">
              <div className="metric-cell">
                <div className="metric-label">Route ID</div>
                <div className="metric-val font-mono">{analysisResult.recommended_route.route_id}</div>
              </div>

              <div className="metric-cell">
                <div className="metric-label">Transit Time</div>
                <div className="metric-val">{analysisResult.recommended_route.transit_days} Days</div>
              </div>

              <div className="metric-cell">
                <div className="metric-label">Voyage Distance (in nm)</div>
                <div className="metric-val">
                  {Number(analysisResult.recommended_route.distance_nm).toLocaleString()}
                </div>
              </div>

              <div className="metric-cell">
                <div className="metric-label">Transshipments</div>
                <div className="metric-val">{analysisResult.recommended_route.transshipments}</div>
              </div>

              <div className="metric-cell metric-cell-highlight">
                <div className="metric-label">Total Estimated Price</div>
                <div className="metric-val font-bold text-navy">
                  ${Number(analysisResult.quotation?.total_quotation_usd || analysisResult.recommended_route.total_freight_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {/* Multi-Agent Quotation Breakdown Card */}
            {analysisResult.pricing && analysisResult.quotation && (
              <div className="quotation-breakdown-card">
                <div className="quotation-breakdown-header">
                  <div className="quotation-breakdown-title">
                    <span>Itemized Surcharge Breakdown</span>
                  </div>
                </div>

                <div className="surcharge-breakdown-grid">
                  <div className="surcharge-item">
                    <span className="surcharge-name">Base Ocean Freight</span>
                    <span className="surcharge-val">${Number(analysisResult.pricing.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="surcharge-desc">Standard shipping cost per TEU.</span>
                  </div>

                  <div className="surcharge-item">
                    <span className="surcharge-name">Fuel Surcharge</span>
                    <span className="surcharge-val">${Number(analysisResult.pricing.fuel_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="surcharge-desc">Additional cost reflecting marine fuel expenses.</span>
                  </div>

                  <div className="surcharge-item">
                    <span className="surcharge-name">Port Handling Charges</span>
                    <span className="surcharge-val">${Number(analysisResult.pricing.port_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="surcharge-desc">Fees for port handling and terminal operations.</span>
                  </div>

                  <div className="surcharge-item">
                    <span className="surcharge-name">Route Risk Surcharge</span>
                    <span className="surcharge-val">${Number(analysisResult.pricing.risk_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="surcharge-desc">Additional cost associated with route-related risks.</span>
                  </div>

                  <div className="surcharge-item">
                    <span className="surcharge-name">Commercial Service Charge</span>
                    <span className="surcharge-val">
                      +${Number(analysisResult.pricing?.commercial_service_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="surcharge-desc">Platform service fee for seamless booking and freight coordination.</span>
                  </div>
                </div>

                {/* Customer-Facing Price Hierarchy */}
                <div className="quotation-pricing-summary">
                  <div className="quotation-summary-breakdown">
                    <div className="quotation-summary-item">
                      <span className="quotation-summary-label">Price per TEU</span>
                      <span className="quotation-summary-val font-bold text-navy">
                        ${Number(analysisResult.quotation.price_per_container_usd || analysisResult.margin?.selling_price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div className="quotation-summary-divider">×</div>

                    <div className="quotation-summary-item">
                      <span className="quotation-summary-label">Number of TEUs</span>
                      <span className="quotation-summary-val">
                        {analysisResult.containers || containers} {parseInt(analysisResult.containers || containers, 10) === 1 ? 'TEU' : 'TEUs'}
                      </span>
                    </div>
                  </div>

                  <div className="quotation-summary-total">
                    <span className="quotation-total-label">Total Estimated Price</span>
                    <span className="quotation-total-val">
                      ${Number(analysisResult.quotation.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Restricted Admin Economics Panel (Visible ONLY to Admin) */}
                {user?.role === 'admin' && analysisResult.margin && analysisResult.pricing?.operating_cost_usd !== undefined && (
                  <div className="admin-economics-panel">
                    <div className="admin-economics-title">
                      <span>🔒 Confidential Brokerage Economics (Admin View)</span>
                    </div>
                    <div className="admin-economics-grid">
                      <div>
                        <strong>Operating Cost (per TEU):</strong> ${Number(analysisResult.pricing.operating_cost_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Total Operating Cost:</strong> ${Number(analysisResult.pricing.total_operating_cost_usd ?? analysisResult.pricing.operating_cost_usd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Demand-Adjusted Cost (per TEU):</strong> ${Number(analysisResult.pricing.demand_adjusted_cost_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Market Demand Surcharge:</strong> {Number(analysisResult.pricing.demand_adjustment_usd || 0) >= 0 ? '+' : ''}${Number(analysisResult.pricing.demand_adjustment_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Target Margin Percentage:</strong> {Number(analysisResult.margin.target_margin_percent).toFixed(1)}%
                      </div>
                      <div>
                        <strong>Actual Margin Percentage:</strong> {Number(analysisResult.margin.actual_margin_percent).toFixed(1)}%
                      </div>
                      <div>
                        <strong>Profit per Container (Margin):</strong> ${Number(analysisResult.margin.profit_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Total Estimated Profit:</strong> ${Number(analysisResult.margin.total_profit_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div>
                        <strong>Commercial Service Charge (Combined):</strong> ${Number(analysisResult.pricing.commercial_service_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* =========================================================================
            SECTION 4.3: AVAILABLE ROUTE COMPARISON (NO SCORE COLUMNS, WITH BOOK ACTION)
        ========================================================================= */}
        {comparisonList.length > 0 && (
          <section className="card-box mt-4">
            <div className="card-box-header">
              <div>
                <h3 className="card-box-title">Available Route Comparison</h3>
                <p className="card-box-subtitle">
                  Comparison table of all available routes for {analysisResult?.origin} → {analysisResult?.destination}. You can choose and book any route below.
                </p>
              </div>
            </div>

            <div className="table-responsive">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Route ID</th>
                    <th>Route Type</th>
                    <th>Transit Days</th>
                    <th>Distance</th>
                    <th>Transshipments</th>
                    <th>Base Freight</th>
                    <th>Total Estimated Price</th>
                    <th style={{ textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonList.map((r) => {
                    const isExpanded = expandedRouteId === r.route_id;
                    const rPricing = r.raw_route?.pricing;

                    return (
                      <React.Fragment key={r.route_id}>
                        <tr>
                          <td style={{ fontWeight: 600, color: '#123456' }}>{r.rank}</td>
                          <td className="font-mono font-bold">{r.route_id}</td>
                          <td>{r.route_type}</td>
                          <td>{r.transit_days} Days</td>
                          <td>{Number(r.distance_nm).toLocaleString()} NM</td>
                          <td>{r.transshipments === 0 ? '0 (Direct)' : `${r.transshipments} stop(s)`}</td>
                          <td style={{ color: '#5A6A80' }}>
                            ${Number(r.base_freight_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td>
                            {r.has_quotation ? (
                              <div>
                                <span style={{ fontWeight: 700, color: '#1769AA', fontSize: '15px' }}>
                                  ${Number(r.total_quotation_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                                {parseInt(containers, 10) > 1 && (
                                  <div style={{ fontSize: '11px', color: '#627D98' }}>
                                    (${Number(r.price_per_container_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU)
                                  </div>
                                )}
                                <div style={{ marginTop: '4px' }}>
                                  <button
                                    type="button"
                                    className="btn-toggle-breakdown"
                                    onClick={() => setExpandedRouteId(isExpanded ? null : r.route_id)}
                                    title="Toggle detailed commercial surcharge breakdown"
                                  >
                                    {isExpanded ? '▲ Hide Breakdown' : '▼ View Price Breakdown'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: '#D97706', fontSize: '12px', fontStyle: 'italic' }}>
                                Quotation unavailable
                              </span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {r.has_quotation ? (
                              <button
                                type="button"
                                className="btn-primary btn-sm"
                                onClick={() => handleOpenBooking(r.raw_route || r)}
                              >
                                Book Route
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                disabled
                                title="Quotation unavailable for this corridor"
                              >
                                Quotation unavailable
                              </button>
                            )}
                          </td>
                        </tr>

                        {/* Expandable Price Breakdown Row for Each Alternative Route */}
                        {isExpanded && r.has_quotation && (
                          <tr className="table-breakdown-row">
                            <td colSpan={9}>
                              <div className="table-route-breakdown-card">
                                <div className="table-breakdown-header">
                                  <span className="table-breakdown-title">
                                    Itemized Price Breakdown — Route {r.route_id} ({r.route_type})
                                  </span>
                                  <span className="table-breakdown-rate-badge">
                                    Price per TEU: ${Number(r.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </div>

                                <div className="table-breakdown-grid">
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Base Ocean Freight</span>
                                    <span className="tb-value">
                                      ${Number(rPricing?.base_freight_usd || r.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Fuel Surcharge</span>
                                    <span className="tb-value">
                                      ${Number(rPricing?.fuel_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Port Handling Charges</span>
                                    <span className="tb-value">
                                      ${Number(rPricing?.port_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Route Risk Surcharge</span>
                                    <span className="tb-value">
                                      ${Number(rPricing?.risk_surcharge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-item">
                                    <span className="tb-label">Commercial Service Charge</span>
                                    <span className="tb-value">
                                      +${Number(rPricing?.commercial_service_charge_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                </div>

                                <div className="table-breakdown-footer">
                                  <div className="table-breakdown-calc">
                                    <span>
                                      ${Number(r.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU × {parseInt(containers, 10) || 1} {parseInt(containers, 10) === 1 ? 'TEU' : 'TEUs'}
                                    </span>
                                  </div>
                                  <div className="table-breakdown-total">
                                    <span className="tb-total-label">Total Estimated Price:</span>
                                    <span className="tb-total-val">
                                      ${Number(r.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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
          </section>
        )}

        {/* =========================================================================
            SECTION 1: WHY CHOOSE SEAROUTE
        ========================================================================= */}
            <section className="card-box mt-4 why-choose-section-box">
              <div className="card-box-header">
                <div>
                  <h2 className="card-box-title">Why Choose SeaRoute</h2>
                  <p className="card-box-subtitle">
                    Reliable route planning, transparent freight pricing, and end-to-end shipment tracking.
                  </p>
                </div>
              </div>

              <div className="why-choose-cards-grid mt-3">
                <div className="why-card">
                  <div className="why-card-icon-box icon-teal">
                    <Compass className="why-card-icon" size={24} strokeWidth={2} />
                  </div>
                  <h3 className="why-card-title">Optimized Shipping Routes</h3>
                  <p className="why-card-desc">
                    Intelligent route selection balancing transit time, sailing distance and transshipments.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-icon-box icon-blue">
                    <Fuel className="why-card-icon" size={24} strokeWidth={2} />
                  </div>
                  <h3 className="why-card-title">Transparent Freight Pricing</h3>
                  <p className="why-card-desc">
                    Clear freight costs with itemized surcharges and predictable calculations.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-icon-box icon-navy">
                    <FileCheck className="why-card-icon" size={24} strokeWidth={2} />
                  </div>
                  <h3 className="why-card-title">Reliable Commercial Quotations</h3>
                  <p className="why-card-desc">
                    Structured and consistent commercial quotations generated through multi-agent pricing.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-icon-box icon-cyan">
                    <PackageCheck className="why-card-icon" size={24} strokeWidth={2} />
                  </div>
                  <h3 className="why-card-title">Shipment Visibility</h3>
                  <p className="why-card-desc">
                    Monitor shipment progress through defined milestones.
                  </p>
                </div>
              </div>
            </section>

        {/* =========================================================================
            SECTION 2: SEAROUTE FEATURES & CAPABILITIES
        ========================================================================= */}
            <section className="card-box mt-4 platform-features-section-box">
              <div className="card-box-header">
                <div>
                  <h2 className="card-box-title">SeaRoute Features & Capabilities</h2>
                  <p className="card-box-subtitle">
                    Tools to analyze corridors, calculate commercial quotations, and manage cargo shipments.
                  </p>
                </div>
              </div>

              <div className="features-cards-grid mt-3">
                <div className="feature-card">
                  <div className="feature-card-icon-box icon-teal">
                    <Route className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Route Optimization</h3>
                    <p className="feature-card-desc">
                      Analyze and recommend optimal shipping routes.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-blue">
                    <Calculator className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Multi-Agent Pricing</h3>
                    <p className="feature-card-desc">
                      Calculate freight costs using pricing and margin agents.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-cyan">
                    <GitCompareArrows className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Alternative Route Comparison</h3>
                    <p className="feature-card-desc">
                      Compare route costs, distance and transit time.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-navy">
                    <FileText className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Instant Freight Quotations</h3>
                    <p className="feature-card-desc">
                      Generate itemized commercial quotations.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-ocean">
                    <Ship className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Shipment Booking</h3>
                    <p className="feature-card-desc">
                      Submit booking requests using quoted prices.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-teal">
                    <Container className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">My Consignment</h3>
                    <p className="feature-card-desc">
                      View booking records and consignment history.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-coral">
                    <MapPin className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Shipment Tracking</h3>
                    <p className="feature-card-desc">
                      Monitor defined shipment milestones.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-slate">
                    <ShieldCheck className="feature-card-icon" size={22} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Admin Dashboard</h3>
                    <p className="feature-card-desc">
                      Manage routes, pricing and shipment requests.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {/* =========================================================================
            TAB 2: MY CONSIGNMENT (MY CONSIGNMENT BOOKINGS & STATUS)
        ========================================================================= */}
        {activeTab === 'consignments' && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to View Consignments
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to access your consignment tracking records, shipment milestones, and order history.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onOpenAuth && onOpenAuth('login')}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onOpenAuth && onOpenAuth('signup')}
                >
                  Register New Account
                </button>
              </div>
            </section>
          ) : (
          <section id="my-bookings-section" className="card-box">
            <div className="card-box-header">
              <div>
                <h2 className="card-box-title">My Consignment Bookings & Status</h2>
                <p className="card-box-subtitle">
                  Track and manage your submitted shipment orders and review approval progress.
                </p>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={loadBookings}>
                Refresh Status
              </button>
            </div>

            {bookingsLoading ? (
              <div className="loading-state">Loading your shipments...</div>
            ) : userBookings.length === 0 ? (
              <div className="empty-state-notice">
                You do not have any active shipment bookings yet. Switch to the Home tab to analyze routes and request a booking.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="clean-table">
                  <thead>
                    <tr>
                      <th>Booking ID</th>
                      <th>Origin → Destination</th>
                      <th>Cargo Type</th>
                      <th>Container Quantity</th>
                      <th>Transit Days</th>
                      <th>Estimated Total Freight</th>
                      <th>Booking Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {userBookings.map((b) => {
                      const isPending = b.booking_status === 'Pending' || b.current_status === 'Pending' || b.current_status === 'Order Placed';
                      const isApproved = b.booking_status === 'Approved' || b.current_status === 'Approved';
                      const isRejected = b.booking_status === 'Rejected' || b.current_status === 'Rejected';
                      const isCancelled = b.booking_status === 'Cancelled' || b.current_status === 'Cancelled' || (b.dispatch_status && b.dispatch_status.toLowerCase().includes('cancelled'));

                      return (
                        <tr key={b.booking_id}>
                          <td className="font-mono font-bold text-navy">{b.booking_id}</td>
                          <td>
                            <strong>{b.origin}</strong> → <strong>{b.destination}</strong>
                          </td>
                          <td>
                            <div>{b.cargo_type}</div>
                            <div className="text-muted text-xs">{b.cargo_desc}</div>
                          </td>
                          <td><strong>{b.containers} TEU</strong></td>
                          <td>{b.transit_days} Days</td>
                          <td><strong>${Number(b.freight_usd || 0).toLocaleString()}</strong></td>
                          <td>
                            <span
                              className={`status-badge ${
                                isPending
                                  ? 'status-pending'
                                  : isApproved
                                  ? 'status-approved'
                                  : isCancelled
                                  ? 'status-cancelled'
                                  : isRejected
                                  ? 'status-rejected'
                                  : 'status-info'
                              }`}
                            >
                              {isCancelled ? 'Cancelled' : isRejected ? 'Rejected' : b.booking_status || b.current_status || 'Pending'}
                            </span>
                          </td>
                          <td>
                            <div className="booking-actions-row">
                              <button
                                type="button"
                                className="btn-outline btn-xs"
                                onClick={() => {
                                  setTrackingBookingId(b.booking_id);
                                  setTrackingModalOpen(true);
                                }}
                              >
                                Track Shipment
                              </button>
                              {!isCancelled && !isRejected && !b.dispatch_status?.toLowerCase().includes('departed') && !b.dispatch_status?.toLowerCase().includes('transit') && !b.dispatch_status?.toLowerCase().includes('arrived') && !b.dispatch_status?.toLowerCase().includes('delivered') && !b.dispatch_status?.toLowerCase().includes('released') && (
                                <button
                                  type="button"
                                  className="btn-cancel-consignment btn-xs"
                                  onClick={() => handleCancelConsignment(b.booking_id)}
                                  title="Cancel consignment booking"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) )}
      </div>

      {/* =========================================================================
          MODAL: REQUEST SHIPMENT BOOKING FORM (FIXED CENTERED & PROPERLY ALIGNED)
      ========================================================================= */}
      {showBookingModal && (selectedRouteForBooking || analysisResult?.recommended_route) && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target.classList.contains('modal-backdrop')) {
              setShowBookingModal(false);
              setSelectedRouteForBooking(null);
            }
          }}
        >
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div className="modal-header">
              <h3 id="modal-title">Request Shipment Booking</h3>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => {
                  setShowBookingModal(false);
                  setSelectedRouteForBooking(null);
                }}
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitBooking} className="modal-form">
              <div className="modal-body">
                {bookingError && <div className="alert-banner alert-danger">{bookingError}</div>}

                {/* Selected Route Summary Banner */}
                {(() => {
                  const targetRoute = selectedRouteForBooking || analysisResult?.recommended_route;
                  const contCount = parseInt(containers, 10) || 1;
                  const totalFreight = targetRoute?.quotation?.total_quotation_usd
                    ?? targetRoute?.total_quotation_usd
                    ?? targetRoute?.total_freight_usd
                    ?? ((targetRoute?.base_freight_usd || 0) * contCount);
                  return (
                    <div className="booking-summary-banner">
                      <div>
                        <strong>Selected Route:</strong> {targetRoute?.route_id} ({analysisResult?.origin} → {analysisResult?.destination})
                      </div>
                      <div>
                        <strong>Cargo & Freight:</strong> {contCount} TEU • ${Number(totalFreight).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                      </div>
                    </div>
                  );
                })()}

                {/* Row 1: Cargo Description */}
                <div className="form-group">
                  <label htmlFor="modal-cargo-desc">Cargo Description *</label>
                  <input
                    id="modal-cargo-desc"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Industrial machinery parts / Textiles / Electronics"
                    value={bookingForm.cargo_desc}
                    onChange={(e) => setBookingForm({ ...bookingForm, cargo_desc: e.target.value })}
                    required
                  />
                </div>

                {/* Row 2: Shipper Name & Contact Phone Number */}
                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="modal-shipper-name">Shipper Name *</label>
                    <input
                      id="modal-shipper-name"
                      type="text"
                      className="input-field"
                      placeholder="Letters only (e.g. Alexander Vance)"
                      value={bookingForm.shipper_name}
                      onChange={(e) => setBookingForm({ ...bookingForm, shipper_name: e.target.value.replace(/[^a-zA-Z\s'-]/g, '') })}
                      pattern="[A-Za-z\s'-]+"
                      title="Letters only, no numbers allowed"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="modal-contact-phone">Contact Phone Number *</label>
                    <input
                      id="modal-contact-phone"
                      type="tel"
                      className="input-field"
                      placeholder="10-digit number (e.g. 9876543210)"
                      maxLength={10}
                      value={bookingForm.contact_phone}
                      onChange={(e) => setBookingForm({ ...bookingForm, contact_phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                      pattern="[0-9]{10}"
                      title="Exactly 10 digits, numbers only"
                      required
                    />
                  </div>
                </div>

                {/* Row 3: Pickup Address / Port Facility & Delivery Address */}
                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="modal-pickup-address">Pickup Address / Port Facility *</label>
                    <input
                      id="modal-pickup-address"
                      type="text"
                      className="input-field"
                      placeholder="e.g. Origin Port Terminal Warehouse Bay 3"
                      value={bookingForm.pickup_address}
                      onChange={(e) => setBookingForm({ ...bookingForm, pickup_address: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="modal-delivery-address">Delivery Address *</label>
                    <input
                      id="modal-delivery-address"
                      type="text"
                      className="input-field"
                      placeholder="e.g. Inland Container Depot / Receiving Warehouse"
                      value={bookingForm.delivery_address}
                      onChange={(e) => setBookingForm({ ...bookingForm, delivery_address: e.target.value })}
                      required
                    />
                  </div>
                </div>

                {/* Row 4: Expected Cargo Ready / Pickup Date */}
                <div className="form-group">
                  <label htmlFor="modal-pickup-date">Expected Cargo Ready / Pickup Date *</label>
                  <input
                    id="modal-pickup-date"
                    type="date"
                    min={getTodayDateString()}
                    className="input-field"
                    value={bookingForm.pickup_date}
                    onChange={(e) => setBookingForm({ ...bookingForm, pickup_date: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowBookingModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={bookingLoading}>
                  {bookingLoading ? 'Submitting Request...' : 'Submit Booking Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shipment Tracking Timeline Modal */}
      <ShipmentTrackingModal
        isOpen={trackingModalOpen}
        bookingId={trackingBookingId}
        onClose={() => {
          setTrackingModalOpen(false);
          setTrackingBookingId(null);
        }}
      />

      {/* Account Profile & Settings Modal */}
      <AccountProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
      />
    </div>
  );
}
