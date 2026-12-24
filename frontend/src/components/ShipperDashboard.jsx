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
  MapPin,
  ShieldCheck,
  Download,
  Bell,
  CheckCheck,
  Loader2,
  AlertTriangle,
  RotateCcw,
  Star,
  CloudSun,
  Headphones,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchPorts,
  fetchRouteOrigins,
  fetchRouteDestinations,
  analyzeRoute,
  fetchUserBookings,
  cancelUserShipment,
  fetchUserQuotations,
  fetchUserNotifications,
  markUserNotificationsRead,
  respondToBookingRevision,
} from '../services/api';
import Navbar from './Navbar';
import ShipmentTrackingModal from './ShipmentTrackingModal';
import CancelShipmentModal from './CancelShipmentModal';
import ShipmentBookingModal from './ShipmentBookingModal';
import ShipmentDocumentsModal from './ShipmentDocumentsModal';
import { downloadQuotationPdf } from '../utils/quotationPdf';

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
  unreadNotificationsCount = 0,
  setUnreadNotificationsCount,
}) {
  const { user, isAuthenticated, logout } = useAuth();

  // Route Search Form State
  const [origins, setOrigins] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [selectedOrigin, setSelectedOrigin] = useState('');
  const [selectedDestination, setSelectedDestination] = useState('');
  const [cargoType, setCargoType] = useState('Dry Container (General)');
  const [containers, setContainers] = useState(1);
  const [hsCode, setHsCode] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [incoterm, setIncoterm] = useState('CIF');
  const [docsModalBookingId, setDocsModalBookingId] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisResult, setAnalysisResult] = useState(null);
  const [expandedRouteId, setExpandedRouteId] = useState(null);

  // Booking Modal State (preserved draft across open/close)
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [selectedRouteForBooking, setSelectedRouteForBooking] = useState(null);
  const [bookingSuccess, setBookingSuccess] = useState('');
  const [bookingDraft, setBookingDraft] = useState({
    cargo_desc: '',
    cargo_weight_kg: '',
    shipper_name: user?.full_name || '',
    contact_phone: user?.phone || '',
    contact_email: user?.email || '',
    pickup_address: user?.address || '',
    delivery_address: '',
    pickup_date: getTodayDateString(),
  });
  const [revisionTargetBooking, setRevisionTargetBooking] = useState(null);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionError, setRevisionError] = useState('');

  // Tab State: 'home' | 'consignments' (supports controlled prop from App or internal state)
  const [internalActiveTab, setInternalActiveTab] = useState('home');
  const activeTab = controlledActiveTab !== undefined ? controlledActiveTab : internalActiveTab;
  const setActiveTab = controlledSetActiveTab !== undefined ? controlledSetActiveTab : setInternalActiveTab;

  // User Bookings & Tracking State
  const [userBookings, setUserBookings] = useState([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingFilter, setBookingFilter] = useState('all');

  // My Quotations State
  const [userQuotations, setUserQuotations] = useState([]);
  const [quotationsLoading, setQuotationsLoading] = useState(false);

  // Notifications State
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState('all');
  const [localUnreadCount, setLocalUnreadCount] = useState(unreadNotificationsCount);

  const effectiveUnreadCount = setUnreadNotificationsCount ? unreadNotificationsCount : localUnreadCount;
  const updateUnreadCount = (val) => {
    setLocalUnreadCount(val);
    if (setUnreadNotificationsCount) setUnreadNotificationsCount(val);
  };

  // Tracking Modal State
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [trackingBookingId, setTrackingBookingId] = useState(null);

  // Clear booking notifications on sign out or auth changes
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setBookingSuccess('');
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
  const [cancelTargetBooking, setCancelTargetBooking] = useState(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState('');

  useEffect(() => {
    if (showBookingModal || trackingModalOpen || cancelTargetBooking || revisionTargetBooking) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [showBookingModal, trackingModalOpen, cancelTargetBooking, revisionTargetBooking]);

  // Load Origins, Bookings, Quotations, and Notifications on mount or authentication change
  useEffect(() => {
    async function initData() {
      try {
        const fetchTasks = [fetchRouteOrigins()];
        if (isAuthenticated) {
          fetchTasks.push(fetchUserBookings().catch(() => []));
          fetchTasks.push(fetchUserQuotations().catch(() => []));
          fetchTasks.push(fetchUserNotifications().catch(() => ({ notifications: [], unread_count: 0 })));
        }
        const [origs, bks, qts, notifRes] = await Promise.all(fetchTasks);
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
        if (isAuthenticated) {
          setUserBookings(bks || []);
          setUserQuotations(qts || []);
          setNotifications(notifRes?.notifications || []);
          updateUnreadCount(Number(notifRes?.unread_count || 0));
        } else {
          setUserBookings([]);
          setUserQuotations([]);
          setNotifications([]);
          updateUnreadCount(0);
        }
      } catch (err) {
        console.error('Initialization error:', err);
      }
    }
    initData();
  }, [isAuthenticated]);

  // Handle Tab Switch with Authentication Guard
  const handleTabClick = (tab) => {
    if (tab === 'how-it-works' || tab === 'manual' || tab === 'contact') {
      if (onNavClick) onNavClick(tab);
      return;
    }
    if (['quotations', 'tracking', 'bookings', 'consignments', 'notifications'].includes(tab) && !isAuthenticated) {
      if (onOpenAuth) onOpenAuth('login');
      return;
    }
    const normalizedTab = tab === 'bookings' || tab === 'consignments' ? 'tracking' : tab;
    setActiveTab(normalizedTab);
    if (normalizedTab === 'quotations') loadQuotations();
    if (normalizedTab === 'tracking') loadBookings();
    if (normalizedTab === 'notifications') loadNotifications();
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

  // Keep booking draft values synced with authenticated user profile
  useEffect(() => {
    if (user) {
      setBookingDraft((prev) => ({
        ...prev,
        shipper_name: prev.shipper_name ?? user.full_name ?? '',
        contact_phone: prev.contact_phone ?? user.phone ?? '',
        contact_email: prev.contact_email ?? user.email ?? '',
        pickup_address: prev.pickup_address ?? user.address ?? '',
      }));
    }
  }, [user]);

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

  // Load User Quotations
  const loadQuotations = async () => {
    if (!isAuthenticated) return;
    setQuotationsLoading(true);
    try {
      const data = await fetchUserQuotations();
      setUserQuotations(data || []);
    } catch (err) {
      console.error('Failed to fetch user quotations:', err);
    } finally {
      setQuotationsLoading(false);
    }
  };

  // Load Notifications
  const loadNotifications = async () => {
    if (!isAuthenticated) return;
    setNotificationsLoading(true);
    try {
      const data = await fetchUserNotifications();
      setNotifications(data?.notifications || []);
      updateUnreadCount(Number(data?.unread_count || 0));
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    } finally {
      setNotificationsLoading(false);
    }
  };

  const handleMarkNotificationsRead = async (eventKeys = null) => {
    try {
      const res = await markUserNotificationsRead(eventKeys);
      updateUnreadCount(Number(res?.unread_count ?? 0));
      setNotifications((prev) =>
        prev.map((n) =>
          !eventKeys || eventKeys.includes(n.event_key) ? { ...n, is_read: true } : n
        )
      );
    } catch (err) {
      console.error('Failed to mark notifications read:', err);
    }
  };

  const handleCancelConsignment = (booking) => {
    setCancelError('');
    setCancelTargetBooking(booking);
  };

  const handleConfirmCancelConsignment = async (reason) => {
    if (!cancelTargetBooking) return;
    setCancelLoading(true);
    setCancelError('');
    try {
      await cancelUserShipment(cancelTargetBooking.booking_id, reason);
      setBookingSuccess(`Consignment ${cancelTargetBooking.booking_id} has been successfully cancelled.`);
      setCancelTargetBooking(null);
      loadBookings();
      loadNotifications();
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel consignment.');
    } finally {
      setCancelLoading(false);
    }
  };

  // Reset Search Fields (with confirmation if user modified data or generated results)
  const handleReset = () => {
    const hasCustomChanges = Boolean(
      analysisResult ||
      bookingDraft.cargo_desc ||
      bookingDraft.cargo_weight_kg ||
      bookingDraft.delivery_address ||
      Number(containers) !== 1
    );
    if (hasCustomChanges && !window.confirm('Reset all entered shipment, customs verification, and quotation details?')) {
      return;
    }
    setSelectedOrigin(origins[0] || '');
    setCargoType('Dry Container (General)');
    setContainers(1);
    setHsCode('');
    setInvoiceNumber('');
    setIncoterm('CIF');
    setAnalysisResult(null);
    setSelectedRouteForBooking(null);
    setAnalysisError('');
    setExpandedRouteId(null);
    setBookingDraft((prev) => ({
      ...prev,
      cargo_desc: '',
      cargo_weight_kg: '',
      delivery_address: '',
      pickup_date: getTodayDateString(),
    }));
  };

  // Analyze Optimal Route
  const handleAnalyze = async (e) => {
    e.preventDefault();
    setAnalysisError('');
    setBookingSuccess('');
    setExpandedRouteId(null);

    if (!selectedOrigin || !selectedDestination) {
      setAnalysisError('Please select both an Origin Port (POL) and a Destination Port (POD).');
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
        hs_code: hsCode.trim(),
        invoice_number: invoiceNumber.trim(),
        incoterm,
      });

      if (res.status === 'error') {
        setAnalysisError(res.message || 'No matching route is currently available for this port combination.');
        setAnalysisResult(null);
        setSelectedRouteForBooking(null);
      } else {
        setAnalysisResult(res);
        setSelectedRouteForBooking(res.recommended_route || null);
        if (isAuthenticated) {
          loadQuotations();
        }
      }
    } catch (err) {
      setAnalysisError(err.message || 'Failed to analyze optimal maritime route.');
      setAnalysisResult(null);
      setSelectedRouteForBooking(null);
    } finally {
      setAnalyzing(false);
    }
  };

  // Open Booking Modal for Route (preserves draft & automatically carries quotation customs fields)
  const handleOpenBooking = (routeToBook = null) => {
    if (!isAuthenticated) {
      if (onOpenAuth) onOpenAuth('login');
      return;
    }
    const rawTarget = routeToBook || selectedRouteForBooking || analysisResult?.recommended_route;
    if (!rawTarget) return;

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
      cargo_type: rawTarget.cargo_type || cargoType,
      containers: rawTarget.containers || parseInt(containers, 10) || 1,
    };
    setSelectedRouteForBooking(target);
    setShowBookingModal(true);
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
      {/* Shared Top Header (6 Navigation Sections + User Profile) */}
      <Navbar
        onOpenAuth={onOpenAuth}
        currentView={activeTab}
        onNavClick={handleTabClick}
        unreadCount={effectiveUnreadCount}
      />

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
            {/* SECTION 4.1: ENTERPRISE MARITIME FREIGHT QUOTATION & BOOKING */}
            <section id="route-quotation-card" className="card-box enterprise-quote-shell">
          <div className="enterprise-quote-header">
            <div className="eqh-title-group">
              <div className="eqh-icon-badge is-logo">
                <img src="/searoute-vessel-real.jpg" alt="SeaRoute Vessel Logo" className="eqh-ship-logo" />
              </div>
              <div>
                <div className="eqh-kicker">GLOBAL OCEAN FREIGHT • INSTANT CORRIDOR INTELLIGENCE</div>
                <h2 className="card-box-title">Maritime Freight Quotation &amp; Booking</h2>
                <p className="card-box-subtitle">
                  Chart faster ocean corridors, compare transparent container rates in seconds, and book with complete clarity.
                </p>
              </div>
            </div>
            {selectedOrigin && selectedDestination && (
              <div className="eqh-lane-preview">
                <span className="eqh-lane-code">{selectedOrigin}</span>
                <span className="eqh-lane-arrow">→</span>
                <span className="eqh-lane-code">{selectedDestination}</span>
              </div>
            )}
          </div>

          <form onSubmit={handleAnalyze} className="quotation-form" noValidate>
            {analysisError && (
              <div className="alert-banner alert-danger" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={16} />
                <span>{analysisError}</span>
              </div>
            )}

            <div className="enterprise-quote-grid">
              {/* 1. Origin Port */}
              <div className="form-group">
                <label htmlFor="quote-origin-port">Origin Port (Departure) *</label>
                <select
                  id="quote-origin-port"
                  className="input-field"
                  value={selectedOrigin}
                  onChange={(e) => {
                    setSelectedOrigin(e.target.value);
                    if (analysisError) setAnalysisError('');
                  }}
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
                <label htmlFor="quote-destination-port">Destination Port (Discharge) *</label>
                <select
                  id="quote-destination-port"
                  className="input-field"
                  value={selectedDestination}
                  onChange={(e) => {
                    setSelectedDestination(e.target.value);
                    if (analysisError) setAnalysisError('');
                  }}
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
                <label htmlFor="quote-cargo-type">Cargo Type *</label>
                <select
                  id="quote-cargo-type"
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
                <label htmlFor="quote-containers">Number of Containers (TEU) *</label>
                <input
                  id="quote-containers"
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

            <div className="form-actions-row enterprise-quote-actions">
              <button type="button" className="btn-secondary btn-with-icon" onClick={handleReset} disabled={analyzing}>
                <RotateCcw size={14} />
                <span>Reset Fields</span>
              </button>
              <button type="submit" className="btn-primary btn-with-icon btn-analyze-lg" disabled={analyzing}>
                {analyzing && <Loader2 size={16} className="icon-spin" />}
                <span>{analyzing ? 'Analyzing Optimal Corridors...' : 'Analyze Optimal Route'}</span>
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
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  <span className="badge-highlight">★ RECOMMENDED OPTIMAL CORRIDOR</span>
                  {analysisResult.recommended_route.weather_risk && (
                    <span className={`intel-badge intel-badge-${analysisResult.recommended_route.weather_risk === 'HIGH' ? 'danger' : analysisResult.recommended_route.weather_risk === 'MEDIUM' ? 'warning' : 'success'}`}>
                      Weather Risk: {analysisResult.recommended_route.weather_risk}
                    </span>
                  )}
                </div>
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

            {analysisResult.recommended_route.weather_risk === 'HIGH' && (
              <div className="alert-banner alert-danger" style={{ marginTop: '12px' }}>
                <strong>High Weather Risk Alert:</strong> Severe marine conditions are forecast on this corridor. You can compare safer alternative options below or submit for admin route review.
              </div>
            )}

            {/* Four Customer-Facing Metrics (No internal Route ID exposed) */}
            <div className="route-metrics-grid">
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
                <div className="metric-label">Total Price</div>
                <div className="metric-val font-bold text-navy">
                  ${Number(analysisResult.quotation?.total_quotation_usd || analysisResult.recommended_route.total_freight_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {/* Customer-Facing Freight Summary Card */}
            {analysisResult.pricing && analysisResult.quotation && (() => {
              const pricePerTeu = Number(
                analysisResult.quotation.price_per_container_usd
                || analysisResult.margin?.selling_price_per_container_usd
                || 0
              );
              const rawBase = Number(analysisResult.pricing.base_freight_usd || 0);
              const additionalCharges = Math.max(0, Number((pricePerTeu - rawBase).toFixed(2)));
              const displayBase = pricePerTeu < rawBase ? pricePerTeu : rawBase;
              return (
              <div className="quotation-breakdown-card">
                <div className="quotation-breakdown-header">
                  <div className="quotation-breakdown-title">
                    <span>Freight Charge Summary</span>
                  </div>
                </div>

                <div className="surcharge-breakdown-grid">
                  <div className="surcharge-item">
                    <span className="surcharge-name">Base Freight Charge</span>
                    <span className="surcharge-val">${displayBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span className="surcharge-desc">Standard ocean carriage rate per TEU.</span>
                  </div>

                  <div className="surcharge-item">
                    <span className="surcharge-name">Additional Charges</span>
                    <span className="surcharge-val">
                      +${additionalCharges.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="surcharge-desc">Applicable port, transit &amp; service fees per TEU.</span>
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
                    <span className="quotation-total-label">Total Price</span>
                    <span className="quotation-total-val">
                      ${Number(analysisResult.quotation.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Restricted Admin Economics Panel (Visible ONLY to Admin) */}
                {user?.role === 'admin' && analysisResult.margin && analysisResult.pricing?.operating_cost_usd !== undefined && (
                  <div className="admin-economics-panel">
                    <div className="admin-economics-title">
                      <span>Operating Cost &amp; Margin Economics (Admin View)</span>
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
              );
            })()}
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
                    <th>Option</th>
                    <th>Transit Days</th>
                    <th>Distance</th>
                    <th>Transshipments</th>
                    <th>Weather Risk</th>
                    <th>Base Freight</th>
                    <th>Total Price</th>
                    <th style={{ textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisonList.map((r) => {
                    const isExpanded = expandedRouteId === r.route_id;
                    const rPricing = r.raw_route?.pricing;
                    const rWeatherRisk = r.raw_route?.weather_risk || 'MEDIUM';

                    return (
                      <React.Fragment key={r.route_id}>
                        <tr>
                          <td style={{ fontWeight: 600, color: '#123456' }}>#{r.rank}</td>
                          <td>{r.transit_days} Days</td>
                          <td>{Number(r.distance_nm).toLocaleString()} NM</td>
                          <td>{r.transshipments === 0 ? '0 (Direct)' : `${r.transshipments} stop(s)`}</td>
                          <td>
                            <span className={`intel-badge intel-badge-${rWeatherRisk === 'HIGH' ? 'danger' : rWeatherRisk === 'MEDIUM' ? 'warning' : 'success'}`}>
                              {rWeatherRisk}
                            </span>
                          </td>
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
                                    title="Toggle freight charge breakdown"
                                  >
                                    {isExpanded ? '▲ Hide Breakdown' : '▼ View Breakdown'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div>
                                <span style={{ color: '#D97706', fontSize: '12px', fontStyle: 'italic', display: 'block' }}>
                                  Quotation unavailable
                                </span>
                                <div style={{ marginTop: '4px' }}>
                                  <button
                                    type="button"
                                    className="btn-toggle-breakdown"
                                    onClick={() => setExpandedRouteId(isExpanded ? null : r.route_id)}
                                    title="Toggle weather and customs breakdown"
                                  >
                                    {isExpanded ? '▲ Hide Breakdown' : '▼ View Breakdown'}
                                  </button>
                                </div>
                              </div>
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

                        {/* Unified Expandable Breakdown Row: Pricing + Weather + Customs */}
                        {isExpanded && (
                          <tr className="table-breakdown-row">
                            <td colSpan={8}>
                              <div className="table-route-breakdown-card">
                                <div className="table-breakdown-header">
                                  <span className="table-breakdown-title">
                                    Freight Charge Summary — Option #{r.rank}
                                  </span>
                                  {r.has_quotation && (
                                    <span className="table-breakdown-rate-badge">
                                      Price per TEU: ${Number(r.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  )}
                                </div>

                                {r.has_quotation && rPricing && (() => {
                                  const altPerTeu = Number(r.price_per_container_usd || 0);
                                  const rawAltBase = Number(rPricing?.base_freight_usd || r.base_freight_usd || 0);
                                  const altAdditional = Math.max(0, Number((altPerTeu - rawAltBase).toFixed(2)));
                                  const displayAltBase = altPerTeu < rawAltBase ? altPerTeu : rawAltBase;
                                  return (
                                  <>
                                    <div className="breakdown-sub-heading">Freight Charge Summary</div>
                                    <div className="table-breakdown-grid">
                                      <div className="table-breakdown-item">
                                        <span className="tb-label">Base Freight Charge</span>
                                        <span className="tb-value">
                                          ${displayAltBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                      </div>
                                      <div className="table-breakdown-item">
                                        <span className="tb-label">Additional Charges (Port &amp; Service Fees)</span>
                                        <span className="tb-value">
                                          +${altAdditional.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="table-breakdown-footer">
                                      <div className="table-breakdown-calc">
                                        <span>
                                          ${altPerTeu.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU × {parseInt(containers, 10) || 1} {parseInt(containers, 10) === 1 ? 'TEU' : 'TEUs'}
                                        </span>
                                      </div>
                                      <div className="table-breakdown-total">
                                        <span className="tb-total-label">Total Price:</span>
                                        <span className="tb-total-val">
                                          ${Number(r.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                      </div>
                                    </div>
                                  </>
                                  );
                                })()}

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
              <div className="home-section-header">
                <div>
                  <div className="home-section-kicker">THE SEAROUTE ADVANTAGE</div>
                  <h2 className="card-box-title">Why Choose SeaRoute</h2>
                  <p className="card-box-subtitle">
                    Built for commercial exporters who need predictable transit times, clear container pricing, and reliable tracking.
                  </p>
                </div>
              </div>

              <div className="why-choose-cards-grid mt-3">
                <div className="why-card">
                  <div className="why-card-top">
                    <div className="why-card-icon-box icon-teal">
                      <Compass className="why-card-icon" size={22} strokeWidth={2} />
                    </div>
                    <span className="why-card-pill">50+ Global Ports</span>
                  </div>
                  <h3 className="why-card-title">Direct &amp; Hub Routing</h3>
                  <p className="why-card-desc">
                    Smart corridor selection balances sailing speed, voyage distance, and transshipment reliability on every lane.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-top">
                    <div className="why-card-icon-box icon-blue">
                      <Fuel className="why-card-icon" size={22} strokeWidth={2} />
                    </div>
                    <span className="why-card-pill">Zero Hidden Fees</span>
                  </div>
                  <h3 className="why-card-title">Transparent Container Rates</h3>
                  <p className="why-card-desc">
                    Know your base ocean freight and additional charges upfront before requesting a booking.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-top">
                    <div className="why-card-icon-box icon-navy">
                      <CloudSun className="why-card-icon" size={22} strokeWidth={2} />
                    </div>
                    <span className="why-card-pill">Safety Screened</span>
                  </div>
                  <h3 className="why-card-title">Proactive Weather &amp; Customs</h3>
                  <p className="why-card-desc">
                    Evaluate corridor weather risks and verify HS codes and shipping documents early to avoid unexpected port delays.
                  </p>
                </div>

                <div className="why-card">
                  <div className="why-card-top">
                    <div className="why-card-icon-box icon-cyan">
                      <PackageCheck className="why-card-icon" size={22} strokeWidth={2} />
                    </div>
                    <span className="why-card-pill">Live Milestones</span>
                  </div>
                  <h3 className="why-card-title">End-to-End Visibility</h3>
                  <p className="why-card-desc">
                    Follow every stage from booking approval and terminal gate-in through vessel departure and final delivery.
                  </p>
                </div>
              </div>
            </section>

        {/* =========================================================================
            SECTION 2: SEAROUTE FEATURES & CAPABILITIES
        ========================================================================= */}
            <section className="card-box mt-4 platform-features-section-box">
              <div className="home-section-header">
                <div>
                  <div className="home-section-kicker">PLATFORM CAPABILITIES</div>
                  <h2 className="card-box-title">SeaRoute Features &amp; Capabilities</h2>
                  <p className="card-box-subtitle">
                    Everything you need to quote corridors, prepare customs compliance, book containers, and monitor ocean cargo.
                  </p>
                </div>
              </div>

              <div className="features-cards-grid mt-3">
                <div className="feature-card">
                  <div className="feature-card-icon-box icon-teal">
                    <Route className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Smart Route Optimization</h3>
                    <p className="feature-card-desc">
                      Identify the fastest direct voyages and dependable hub connections across active corridors.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-blue">
                    <Calculator className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">All-In Freight Pricing</h3>
                    <p className="feature-card-desc">
                      Instant per-TEU pricing including marine fuel adjustments, port handling, and risk factors.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-cyan">
                    <GitCompareArrows className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Side-by-Side Comparison</h3>
                    <p className="feature-card-desc">
                      Compare transit days, nautical distance, weather risk, and total price across route options.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-navy">
                    <FileText className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Official PDF Receipts</h3>
                    <p className="feature-card-desc">
                      Download verified commercial freight quotations and booking receipts anytime.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-ocean">
                    <FileCheck className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Customs Pre-Screening</h3>
                    <p className="feature-card-desc">
                      Validate HS codes, Incoterms, commercial invoices, and packing list readiness upfront.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-teal">
                    <Ship className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Seamless Shipment Booking</h3>
                    <p className="feature-card-desc">
                      Convert any analyzed route quote into a confirmed consignment request without re-typing.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-coral">
                    <MapPin className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">Real-Time Cargo Tracking</h3>
                    <p className="feature-card-desc">
                      Track container status across gate-in, departure, transshipment, and port discharge.
                    </p>
                  </div>
                </div>

                <div className="feature-card">
                  <div className="feature-card-icon-box icon-slate">
                    <Headphones className="feature-card-icon" size={20} strokeWidth={2} />
                  </div>
                  <div className="feature-card-content">
                    <h3 className="feature-card-title">24/7 Operations Support</h3>
                    <p className="feature-card-desc">
                      Message our maritime team on any quote or active booking with instant reply alerts.
                    </p>
                  </div>
                </div>
              </div>
            </section>

        {/* =========================================================================
            SECTION 3: CUSTOMER REVIEWS
        ========================================================================= */}
            {(() => {
              const customerReviews = [
                {
                  initials: 'KS',
                  name: 'Kunal Sharma',
                  role: 'Operations Head, Horizon Agro Exports',
                  date: 'Dec 2026',
                  rating: 5,
                  quote:
                    'They gave us a 28-day estimate for our shipment, and the cargo cleared customs and arrived in just 22 days. Fast delivery, clear pricing, and timely updates.',
                },
                {
                  initials: 'PN',
                  name: 'Priya Nair',
                  role: 'Supply Chain Lead, Meridian Electronics',
                  date: 'Nov 2026',
                  rating: 5,
                  quote:
                    'Easy to compare route options and freight costs in one place. Choosing the alternative sailing saved us around 18% without any delays at port.',
                },
                {
                  initials: 'RD',
                  name: 'Rohan Deshmukh',
                  role: 'Export Manager, Zenith Chemicals Pvt. Ltd.',
                  date: 'Nov 2026',
                  rating: 5,
                  quote:
                    'When rough weather was forecast on our first lane, their team moved our booking to a safer route quickly. Everything arrived safely and on schedule.',
                },
                {
                  initials: 'AV',
                  name: 'Ananya Verma',
                  role: 'Logistics Coordinator, Crestline Textiles',
                  date: 'Nov 2026',
                  rating: 4,
                  quote:
                    'Downloading PDF receipts and tracking shipment milestones kept our buyers updated easily. Had to follow up once for customs clarification, overall a very smooth service.',
                },
              ];
              const avgRating = (
                customerReviews.reduce((acc, r) => acc + r.rating, 0) / customerReviews.length
              ).toFixed(1);

              return (
                <section className="card-box mt-4 customer-reviews-section-box">
                  <div className="home-section-header reviews-header-bar">
                    <div>
                      <div className="home-section-kicker">CUSTOMER REVIEWS</div>
                      <h2 className="card-box-title">What Customers Say About SeaRoute</h2>
                      <p className="card-box-subtitle">
                        Real delivery experiences, rate transparency, and support feedback from verified SeaRoute users.
                      </p>
                    </div>
                    <div className="reviews-rating-pill">
                      <div className="reviews-stars-row" aria-label={`${avgRating} out of 5 stars`}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            size={14}
                            fill={n <= Math.round(Number(avgRating)) ? '#F59E0B' : 'none'}
                            color={n <= Math.round(Number(avgRating)) ? '#F59E0B' : '#CBD5E1'}
                          />
                        ))}
                      </div>
                      <span>
                        <strong>{avgRating} / 5</strong> • Customer Rating
                      </span>
                    </div>
                  </div>

                  <div className="customer-reviews-grid mt-3">
                    {customerReviews.map((rev) => (
                      <article key={rev.name} className="review-card">
                        <div className="review-card-top">
                          <div className="reviews-stars-row" aria-label={`${rev.rating} out of 5 stars`}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                size={14}
                                fill={n <= rev.rating ? '#F59E0B' : 'none'}
                                color={n <= rev.rating ? '#F59E0B' : '#CBD5E1'}
                              />
                            ))}
                            <span className="text-xs text-muted" style={{ marginLeft: '6px', fontWeight: 600 }}>
                              {rev.rating}.0
                            </span>
                          </div>
                          <span className="text-xs text-muted">{rev.date}</span>
                        </div>

                        <p className="review-quote-text">&ldquo;{rev.quote}&rdquo;</p>

                        <div className="review-author-row">
                          <div className="review-avatar">{rev.initials}</div>
                          <div>
                            <div className="review-author-name">{rev.name}</div>
                            <div className="review-author-role">{rev.role}</div>
                          </div>
                          <span className="review-verified-badge">
                            <ShieldCheck size={12} />
                            <span>Verified User</span>
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              );
            })()}
          </>
        )}

        {/* =========================================================================
            TAB 2: MY QUOTATIONS (PREVIOUS QUOTATIONS & PDF DOWNLOADS)
        ========================================================================= */}
        {activeTab === 'quotations' && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to View My Quotations
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to access your saved freight quotations and download official PDF estimates.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button type="button" className="btn-primary" onClick={() => onOpenAuth && onOpenAuth('login')}>Sign In</button>
                <button type="button" className="btn-secondary" onClick={() => onOpenAuth && onOpenAuth('signup')}>Register New Account</button>
              </div>
            </section>
          ) : (
            <section id="my-quotations-section" className="card-box">
              <div className="card-box-header">
                <div>
                  <h2 className="card-box-title">My Quotations</h2>
                  <p className="card-box-subtitle">
                    Review your previous commercial freight quotations and download official PDF estimates.
                  </p>
                </div>
                <div className="booking-actions-row">
                  <button type="button" className="btn-secondary btn-sm" onClick={loadQuotations}>
                    Refresh
                  </button>
                  <button type="button" className="btn-primary btn-sm" onClick={() => setActiveTab('home')}>
                    + New Quotation
                  </button>
                </div>
              </div>

              {quotationsLoading ? (
                <div className="loading-state">Loading your freight quotations...</div>
              ) : userQuotations.length === 0 ? (
                <div className="empty-state-notice">
                  No quotations recorded yet. Use the Home tab to analyze a shipping corridor and generate an itemized freight quotation.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Quotation Ref</th>
                        <th>Date</th>
                        <th>Corridor &amp; Route</th>
                        <th>Cargo &amp; Volume</th>
                        <th>Itemized Charges (per TEU)</th>
                        <th>Total Price</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {userQuotations.map((q) => {
                        const displayDateRaw = q.approved_at || q.created_at;
                        const dt = displayDateRaw ? new Date(displayDateRaw) : null;
                        const formattedDate = dt && !Number.isNaN(dt.getTime())
                          ? dt.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                          : (displayDateRaw || '-');
                        return (
                          <tr key={q.booking_id || q.id || q.quotation_ref}>
                            <td>
                              <span className="font-mono font-bold text-navy">{q.quotation_ref}</span>
                              {q.booking_id && (
                                <div className="text-muted text-xs font-mono">{q.booking_id}</div>
                              )}
                              <div className="text-muted text-xs">
                                {q.route_type || 'Standard'} Service{q.incoterm ? ` • ${q.incoterm}` : ''}
                              </div>
                            </td>
                            <td className="text-xs text-muted">
                              <div>{formattedDate}</div>
                            </td>
                            <td>
                              <strong>{q.origin}</strong> → <strong>{q.destination}</strong>
                              <div className="text-muted text-xs">
                                {q.transit_days} Days • {Number(q.distance_nm || 0).toLocaleString()} NM
                                {q.transshipments > 0 ? ` • Via ${q.intermediate_port || `${q.transshipments} stop`}` : ' • Direct'}
                              </div>
                            </td>
                            <td>
                              <div>{q.cargo_type}</div>
                              <div className="text-muted text-xs"><strong>{q.containers} {Number(q.containers) === 1 ? 'TEU' : 'TEUs'}</strong></div>
                              {(q.hs_code || q.invoice_number) && (
                                <div className="text-muted text-xs font-mono">
                                  {q.hs_code ? `HS ${q.hs_code}` : ''}{q.hs_code && q.invoice_number ? ' • ' : ''}{q.invoice_number || ''}
                                </div>
                              )}
                            </td>
                            <td className="text-xs">
                              {(() => {
                                const qTeu = Number(q.price_per_container_usd || 0);
                                const qRawBase = Number(q.base_freight_usd || 0);
                                const qAddl = Math.max(0, Number((qTeu - qRawBase).toFixed(2)));
                                const qDispBase = qTeu > 0 && qTeu < qRawBase ? qTeu : qRawBase;
                                return (
                                  <>
                                    <div>Base Freight: <strong>${qDispBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></div>
                                    <div className="text-muted">Additional Charges: +${qAddl.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                                  </>
                                );
                              })()}
                            </td>
                            <td>
                              <strong style={{ color: '#1769AA', fontSize: '15px' }}>
                                ${Number(q.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </strong>
                              <div className="text-muted text-xs">
                                (${Number(q.price_per_container_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / TEU)
                              </div>
                            </td>
                            <td>
                              <div className="booking-actions-row">
                                <button
                                  type="button"
                                  className="btn-outline btn-xs btn-download-pdf"
                                  onClick={() => {
                                    const matchedBooking = userBookings.find((b) => b.booking_id === q.booking_id) || null;
                                    downloadQuotationPdf(q, user, matchedBooking);
                                  }}
                                  title="Download official quotation & receipt PDF"
                                >
                                  <Download size={12} />
                                  <span>Download PDF</span>
                                </button>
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
          )
        )}

        {/* =========================================================================
            TAB 3: TRACK SHIPMENT (UNIFIED BOOKINGS & LIVE MILESTONE TRACKING)
        ========================================================================= */}
        {['tracking', 'bookings', 'consignments'].includes(activeTab) && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to Track Shipments
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to manage your freight bookings, review revisions, and monitor live shipment milestones.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button type="button" className="btn-primary" onClick={() => onOpenAuth && onOpenAuth('login')}>Sign In</button>
                <button type="button" className="btn-secondary" onClick={() => onOpenAuth && onOpenAuth('signup')}>Register New Account</button>
              </div>
            </section>
          ) : (() => {
            const classified = userBookings.map((b) => {
              const bStatus = (b.booking_status || '').trim();
              const dStatus = (b.dispatch_status || b.current_status || 'Booking Request Submitted').trim();
              const isCancelled = bStatus === 'Cancelled' || dStatus.toLowerCase().includes('cancelled');
              const isRejected = bStatus === 'Rejected';
              const isRevisionProposed = bStatus === 'Revision Proposed';
              const isDelivered = !isCancelled && !isRejected && !isRevisionProposed && (
                dStatus === 'Shipment Released & Delivered' ||
                dStatus === 'Shipment Delivered to Final Destination' ||
                dStatus === 'Delivered'
              );
              const isConfirmed = !isCancelled && !isRejected && !isRevisionProposed && !isDelivered && bStatus === 'Approved';
              const isPending = !isCancelled && !isRejected && !isRevisionProposed && !isDelivered && !isConfirmed;
              const category = isRevisionProposed
                ? 'revision'
                : isPending
                ? 'pending'
                : isConfirmed
                ? 'active'
                : isDelivered
                ? 'delivered'
                : 'closed';
              const canCancel = !isCancelled && !isRejected && !isDelivered &&
                !dStatus.toLowerCase().includes('departed') &&
                !dStatus.toLowerCase().includes('transit') &&
                !dStatus.toLowerCase().includes('arrived') &&
                !dStatus.toLowerCase().includes('released');
              const totalM = b.total_milestones || (b.transshipments > 0 || b.intermediate_port ? 7 : 6);
              const doneM = b.completed_milestones ?? 1;
              const pct = isCancelled || isRejected ? 0 : Math.min(100, Math.round((doneM / totalM) * 100));
              return { ...b, dStatus, totalM, doneM, pct, category, isCancelled, isRejected, isRevisionProposed, isDelivered, isConfirmed, isPending, canCancel };
            });

            const counts = {
              all: classified.length,
              revision: classified.filter((b) => b.category === 'revision').length,
              pending: classified.filter((b) => b.category === 'pending').length,
              active: classified.filter((b) => b.category === 'active').length,
              delivered: classified.filter((b) => b.category === 'delivered').length,
              closed: classified.filter((b) => b.category === 'closed').length,
            };
            const filteredBookings = bookingFilter === 'all'
              ? classified
              : classified.filter((b) => b.category === bookingFilter);

            return (
              <section id="track-shipment-section" className="card-box">
                <div className="card-box-header">
                  <div>
                    <h2 className="card-box-title">Track Shipment</h2>
                    <p className="card-box-subtitle">
                      Manage your freight bookings, review admin rate/route revisions, and monitor real-time vessel milestones.
                    </p>
                  </div>
                  <div className="booking-actions-row">
                    <button type="button" className="btn-secondary btn-sm" onClick={loadBookings}>
                      Refresh
                    </button>
                    <button type="button" className="btn-primary btn-sm" onClick={() => setActiveTab('home')}>
                      + New Shipment
                    </button>
                  </div>
                </div>

                {counts.revision > 0 && (
                  <div className="alert-banner alert-warning" style={{ marginBottom: '14px' }}>
                    <strong>Action Required:</strong> You have {counts.revision} booking{counts.revision > 1 ? 's' : ''} with an admin route/price revision awaiting your confirmation.
                  </div>
                )}

                {(() => {
                  const docAttentionBookings = classified.filter(
                    (b) => Boolean(b.uses_pdf_verification) && !b.isCancelled && !b.isRejected && (
                      (b.document_summary?.rejected_count || 0) > 0 ||
                      b.document_summary?.document_verification_status === 'ACTION_REQUIRED'
                    )
                  );
                  if (docAttentionBookings.length === 0) return null;
                  return (
                    <div className="alert-banner alert-warning" style={{ marginBottom: '14px' }}>
                      <strong>Document Action Required:</strong>{' '}
                      {docAttentionBookings.map((item, idx) => (
                        <span key={item.booking_id}>
                          {idx > 0 ? ' • ' : ''}
                          <strong className="font-mono">{item.booking_id}</strong>: {item.document_summary?.action_message}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                <div className="dashboard-filter-pills">
                  {[
                    { key: 'all', label: `All (${counts.all})` },
                    ...(counts.revision > 0 ? [{ key: 'revision', label: `Revision Proposed (${counts.revision})` }] : []),
                    { key: 'pending', label: `Pending (${counts.pending})` },
                    { key: 'active', label: `In Progress (${counts.active})` },
                    { key: 'delivered', label: `Delivered (${counts.delivered})` },
                    { key: 'closed', label: `Cancelled / Rejected (${counts.closed})` },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className={`filter-pill-btn ${bookingFilter === f.key ? 'active' : ''}`}
                      onClick={() => setBookingFilter(f.key)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {bookingsLoading ? (
                  <div className="loading-state">Loading your shipments &amp; milestones...</div>
                ) : filteredBookings.length === 0 ? (
                  <div className="empty-state-notice">
                    No shipments found in this category.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>Booking ID</th>
                          <th>Origin → Destination</th>
                          <th>Cargo &amp; Total Price</th>
                          <th>Milestone Progress</th>
                          <th>Booking Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBookings.map((b) => {
                          const hasPdfWorkflow = Boolean(b.uses_pdf_verification);
                          const docSum = (hasPdfWorkflow && b.document_summary) || {};
                          const docVerStatus = docSum.document_verification_status || b.document_verification_status || 'PENDING_UPLOAD';
                          const hasDocAlert = hasPdfWorkflow && ((docSum.rejected_count || 0) > 0 || (docVerStatus === 'ACTION_REQUIRED' && !b.isCancelled && !b.isRejected));
                          const docsBadgeTone =
                            docVerStatus === 'DOCUMENTS_APPROVED'
                              ? 'approved'
                              : hasDocAlert
                              ? 'rejected'
                              : docVerStatus === 'DOCUMENTS_UNDER_REVIEW'
                              ? 'review'
                              : 'neutral';
                          const docShortLabel =
                            docVerStatus === 'CANCELLED'
                              ? 'Cancelled'
                              : docVerStatus === 'BOOKING_REJECTED'
                              ? 'Booking Rejected'
                              : docVerStatus === 'DOCUMENTS_APPROVED'
                              ? 'Docs Approved'
                              : docVerStatus === 'ACTION_REQUIRED'
                              ? (docSum.rejected_count > 0 ? `${docSum.rejected_count} Doc Rejected` : 'Docs Action Required')
                              : docVerStatus === 'DOCUMENTS_UNDER_REVIEW'
                              ? `Docs Under Review (${docSum.uploaded_count || 0}/4)`
                              : b.isDelivered || b.isCancelled || b.isRejected
                              ? `${docSum.uploaded_count || 0} PDFs Attached`
                              : 'Docs Pending Upload';
                          return (
                          <tr key={b.booking_id}>
                            <td>
                              <span className="font-mono font-bold text-navy">{b.booking_id}</span>
                              <div className="text-muted text-xs">
                                {b.incoterm || 'CIF'}{b.hs_code ? ` • HS ${b.hs_code}` : ''}
                              </div>
                              <div className="text-muted text-xs">Pickup: {b.pickup_date || '-'}</div>
                            </td>
                            <td>
                              <strong>{b.origin}</strong> → <strong>{b.destination}</strong>
                              <div className="text-muted text-xs">
                                {b.transit_days} Days{b.intermediate_port ? ` • Via ${b.intermediate_port}` : ''}
                              </div>
                            </td>
                            <td>
                              <div>{b.containers} TEU • {b.cargo_type}</div>
                              <div className="text-muted text-xs">{b.cargo_desc}</div>
                              <div className="font-bold text-navy" style={{ marginTop: '2px' }}>
                                ${Number(b.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                            </td>
                            <td style={{ minWidth: '185px' }}>
                              {(b.isCancelled || b.isRejected) ? (
                                <div className="milestone-closed-state">
                                  <div style={{ fontWeight: 600, fontSize: '12.5px', color: '#B91C1C' }}>
                                    {b.isCancelled
                                      ? (b.cancellation_label || (b.cancelled_by_role === 'admin' ? 'Booking Cancelled by Admin' : 'Booking Cancelled by You'))
                                      : 'Booking Rejected'}
                                  </div>
                                  <div className="text-muted text-xs" style={{ marginTop: '2px' }}>
                                    Shipment closed — no further milestones
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="consignment-progress-label">
                                    <span>{b.doneM} of {b.totalM} Milestones</span>
                                    <span>{b.pct}%</span>
                                  </div>
                                  <div className="consignment-progress-track">
                                    <div
                                      className={`consignment-progress-fill ${b.isDelivered ? 'is-complete' : ''}`}
                                      style={{ width: `${b.pct}%` }}
                                    />
                                  </div>
                                  <div className="text-muted text-xs" style={{ marginTop: '4px' }}>
                                    {b.dStatus}
                                  </div>
                                  {hasPdfWorkflow && (
                                    <div style={{ marginTop: '5px' }}>
                                      <span className={`doc-ver-badge tone-${docsBadgeTone}`} style={{ fontSize: '10.5px', padding: '2px 7px' }}>
                                        {docShortLabel}
                                      </span>
                                    </div>
                                  )}
                                </>
                              )}
                            </td>
                            <td>
                              <span
                                className={`status-badge ${
                                  b.isRevisionProposed
                                    ? 'status-warning'
                                    : b.isPending
                                    ? 'status-pending'
                                    : b.isConfirmed || b.isDelivered
                                    ? 'status-approved'
                                    : b.isCancelled
                                    ? 'status-cancelled'
                                    : 'status-rejected'
                                }`}
                              >
                                {b.isRevisionProposed
                                  ? 'Revision Proposed'
                                  : b.isDelivered
                                  ? 'Completed'
                                  : b.isConfirmed
                                  ? 'Confirmed'
                                  : b.isCancelled
                                  ? 'Cancelled'
                                  : b.isRejected
                                  ? 'Rejected'
                                  : 'Pending'}
                              </span>
                              {Boolean(b.revised_by_admin) && Boolean(b.admin_review_notes) && (
                                <div className="text-muted text-xs" style={{ marginTop: '4px', maxWidth: '180px' }}>
                                  Admin updated quotation
                                </div>
                              )}
                            </td>
                            <td>
                              <div className="booking-actions-row">
                                {b.isRevisionProposed && (
                                  <button
                                    type="button"
                                    className="btn-primary btn-xs"
                                    onClick={() => {
                                      setRevisionError('');
                                      setRevisionTargetBooking(b);
                                    }}
                                  >
                                    Review Offer
                                  </button>
                                )}
                                {hasPdfWorkflow && (!(b.isCancelled || b.isRejected) || (docSum.uploaded_count || 0) > 0) && (
                                  <button
                                    type="button"
                                    className={hasDocAlert ? 'btn-danger btn-xs' : 'btn-outline btn-xs'}
                                    onClick={() => setDocsModalBookingId(b.booking_id)}
                                    title="Upload or view shipment PDF documents"
                                  >
                                    {hasDocAlert
                                      ? 'Fix Documents'
                                      : (b.isCancelled || b.isRejected)
                                      ? `View Docs (${docSum.uploaded_count})`
                                      : `Documents (${docSum.uploaded_count || 0}/4)`}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-primary btn-xs"
                                  onClick={() => {
                                    setTrackingBookingId(b.booking_id);
                                    setTrackingModalOpen(true);
                                  }}
                                >
                                  Track Shipment
                                </button>
                                {hasPdfWorkflow && b.isDelivered && (
                                  <button
                                    type="button"
                                    className={`btn-rating-pill btn-xs ${Number(b.delivery_rating || 0) > 0 ? 'is-rated' : ''}`}
                                    onClick={() => {
                                      setTrackingBookingId(b.booking_id);
                                      setTrackingModalOpen(true);
                                    }}
                                    title={Number(b.delivery_rating || 0) > 0 ? `Rated ${b.delivery_rating}/5` : 'Rate completed delivery'}
                                  >
                                    {Number(b.delivery_rating || 0) > 0 ? `★ ${b.delivery_rating}/5` : '★ Rate Delivery'}
                                  </button>
                                )}
                                {b.canCancel && (
                                  <button
                                    type="button"
                                    className="btn-cancel-consignment btn-xs"
                                    onClick={() => handleCancelConsignment(b)}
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
            );
          })()
        )}

        {/* =========================================================================
            TAB 5: NOTIFICATIONS (BOOKING & SHIPMENT UPDATES)
        ========================================================================= */}
        {activeTab === 'notifications' && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to View Notifications
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to view real-time booking approvals and shipment milestone updates.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button type="button" className="btn-primary" onClick={() => onOpenAuth && onOpenAuth('login')}>Sign In</button>
                <button type="button" className="btn-secondary" onClick={() => onOpenAuth && onOpenAuth('signup')}>Register New Account</button>
              </div>
            </section>
          ) : (() => {
            const filteredNotifications = notifications.filter((n) => {
              if (notificationFilter === 'unread') return !n.is_read;
              if (notificationFilter === 'support') return n.category === 'support';
              if (notificationFilter === 'booking') return n.category === 'booking';
              if (notificationFilter === 'shipment') return n.category === 'shipment';
              return true;
            });

            return (
              <section id="notifications-section" className="card-box">
                <div className="card-box-header">
                  <div>
                    <h2 className="card-box-title">Notifications</h2>
                    <p className="card-box-subtitle">
                      Real-time booking status changes, shipment milestones, and support team replies.
                    </p>
                  </div>
                  <div className="booking-actions-row">
                    {effectiveUnreadCount > 0 && (
                      <button
                        type="button"
                        className="btn-outline btn-sm btn-download-pdf"
                        onClick={() => handleMarkNotificationsRead(null)}
                      >
                        <CheckCheck size={14} />
                        <span>Mark All as Read</span>
                      </button>
                    )}
                    <button type="button" className="btn-secondary btn-sm" onClick={loadNotifications}>
                      Refresh
                    </button>
                  </div>
                </div>

                <div className="dashboard-filter-pills">
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'unread', label: `Unread (${effectiveUnreadCount})` },
                    { key: 'support', label: 'Support Replies' },
                    { key: 'booking', label: 'Booking Updates' },
                    { key: 'shipment', label: 'Shipment Milestones' },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className={`filter-pill-btn ${notificationFilter === f.key ? 'active' : ''}`}
                      onClick={() => setNotificationFilter(f.key)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {notificationsLoading ? (
                  <div className="loading-state">Loading notifications...</div>
                ) : filteredNotifications.length === 0 ? (
                  <div className="empty-state-notice">
                    You are all caught up — no notifications match this filter.
                  </div>
                ) : (
                  <div className="notifications-feed-list">
                    {filteredNotifications.map((n) => {
                      const rawTs = n.timestamp ? String(n.timestamp).trim() : '';
                      const isoTs = rawTs
                        ? `${rawTs.includes('T') ? rawTs : rawTs.replace(' ', 'T')}${rawTs.endsWith('Z') || rawTs.includes('+') ? '' : 'Z'}`
                        : '';
                      const ts = isoTs ? new Date(isoTs) : null;
                      const formattedTs = ts && !Number.isNaN(ts.getTime())
                        ? ts.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                        : (n.timestamp || '');
                      const isSupport = n.category === 'support';

                      return (
                        <div
                          key={n.event_key}
                          className={`notification-feed-item ${!n.is_read ? 'is-unread' : ''}`}
                        >
                          <div className="notification-icon-wrap">
                            {isSupport ? <ShieldCheck size={18} /> : n.category === 'booking' ? <FileCheck size={18} /> : <Bell size={18} />}
                          </div>

                          <div className="notification-body">
                            <div className="notification-top-row">
                              <div className="notification-title-group">
                                {!n.is_read && <span className="notif-unread-dot" aria-label="Unread" />}
                                <strong className="notification-title">{n.title}</strong>
                                <span className={`notif-category-pill ${isSupport ? 'cat-support' : n.category === 'booking' ? 'cat-booking' : 'cat-shipment'}`}>
                                  {isSupport ? 'Support Reply' : n.category === 'booking' ? 'Booking Update' : 'Shipment Milestone'}
                                </span>
                              </div>
                              <span className="notification-time">{formattedTs}</span>
                            </div>

                            {isSupport ? (
                              <>
                                {n.user_message && (
                                  <p className="notification-message text-muted" style={{ fontSize: '12.5px', marginBottom: '6px' }}>
                                    Your inquiry: &ldquo;{n.user_message}&rdquo;
                                  </p>
                                )}
                                <div className="notification-remark-box is-support-reply">
                                  <strong>{n.replied_by || 'Operations Desk'} Reply:</strong> {n.admin_reply || n.message}
                                </div>
                              </>
                            ) : (
                              <>
                                <p className="notification-message">{n.message}</p>
                                {n.remarks && (
                                  <div className="notification-remark-box">
                                    <strong>Admin Note:</strong> {n.remarks}
                                  </div>
                                )}
                              </>
                            )}

                            <div className="notification-actions">
                              {isSupport ? (
                                <button
                                  type="button"
                                  className="btn-outline btn-xs"
                                  onClick={() => {
                                    if (!n.is_read) handleMarkNotificationsRead([n.event_key]);
                                    if (onNavClick) onNavClick('contact');
                                  }}
                                >
                                  View Inquiry in Contact Us
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      if (!n.is_read) handleMarkNotificationsRead([n.event_key]);
                                      setTrackingBookingId(n.booking_id);
                                      setTrackingModalOpen(true);
                                    }}
                                  >
                                    Track {n.booking_id}
                                  </button>
                                  {n.booking_id && String(n.title || '').toLowerCase().match(/document|hs code/) && (
                                    <button
                                      type="button"
                                      className="btn-primary btn-xs"
                                      onClick={() => {
                                        if (!n.is_read) handleMarkNotificationsRead([n.event_key]);
                                        setDocsModalBookingId(n.booking_id);
                                      }}
                                    >
                                      Manage / Upload Docs
                                    </button>
                                  )}
                                </>
                              )}
                              {!n.is_read && (
                                <button
                                  type="button"
                                  className="btn-secondary btn-xs"
                                  onClick={() => handleMarkNotificationsRead([n.event_key])}
                                >
                                  Mark as Read
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()
        )}
      </div>

      {/* Enterprise Request Shipment Booking Modal */}
      <ShipmentBookingModal
        isOpen={showBookingModal && Boolean(selectedRouteForBooking || analysisResult?.recommended_route)}
        routeData={selectedRouteForBooking || analysisResult?.recommended_route}
        initialCustoms={{ hsCode, invoiceNumber, incoterm }}
        draftData={bookingDraft}
        onDraftChange={setBookingDraft}
        onCustomsSync={(synced) => {
          if (synced.hsCode !== undefined) setHsCode(synced.hsCode);
          if (synced.invoiceNumber !== undefined) setInvoiceNumber(synced.invoiceNumber);
          if (synced.incoterm !== undefined) setIncoterm(synced.incoterm);
        }}
        onOpenAuth={onOpenAuth}
        onClose={() => {
          setShowBookingModal(false);
        }}
        onBookingSuccess={(newBooking, mode, uploadMeta = {}) => {
          loadBookings();
          loadQuotations();
          loadNotifications();
          if (mode === 'submitted' && newBooking) {
            const upCnt = Number(uploadMeta?.uploadedCount || 0);
            const failList = uploadMeta?.uploadFailures || [];
            let msg = `Booking request ${newBooking.booking_id} submitted for review (Status: Submitted / Under Review).`;
            if (upCnt > 0) {
              msg += ` ${upCnt} PDF document${upCnt > 1 ? 's' : ''} uploaded for verification.`;
            }
            if (failList.length > 0) {
              msg += ` Document upload failed (${failList.join('; ')}). Please re-upload below.`;
              setDocsModalBookingId(newBooking.booking_id);
            }
            setBookingSuccess(msg);
            setBookingFilter('all');
            setActiveTab('tracking');
            setShowBookingModal(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else if (mode === 'bookings' || mode === 'tracking') {
            setBookingFilter('all');
            setActiveTab('tracking');
          } else if (mode === 'track' && newBooking) {
            setTrackingBookingId(newBooking.booking_id);
            setTrackingModalOpen(true);
          }
        }}
      />

      {/* Post-Booking Document Upload, Replacement & Progress Modal */}
      <ShipmentDocumentsModal
        isOpen={Boolean(docsModalBookingId)}
        bookingId={docsModalBookingId}
        onClose={() => setDocsModalBookingId(null)}
        onUpdated={() => {
          loadBookings();
          loadNotifications();
        }}
      />

      {/* Shipment Tracking Timeline Modal */}
      <ShipmentTrackingModal
        isOpen={trackingModalOpen}
        bookingId={trackingBookingId}
        onClose={() => {
          setTrackingModalOpen(false);
          setTrackingBookingId(null);
        }}
        onReviewSubmitted={() => loadBookings()}
      />

      {/* Mandatory Reason Cancellation Modal */}
      <CancelShipmentModal
        isOpen={Boolean(cancelTargetBooking)}
        shipment={cancelTargetBooking}
        isAdmin={false}
        loading={cancelLoading}
        error={cancelError}
        onClose={() => {
          if (!cancelLoading) {
            setCancelTargetBooking(null);
            setCancelError('');
          }
        }}
        onConfirm={handleConfirmCancelConsignment}
      />

      {/* Admin Revision Review Modal (Route / Price Change Confirmation) */}
      {revisionTargetBooking && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (!revisionLoading && e.target.classList.contains('modal-backdrop')) {
              setRevisionTargetBooking(null);
            }
          }}
        >
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="revision-modal-title">
            <div className="modal-header">
              <div>
                <h3 id="revision-modal-title" className="modal-title">Admin Quotation &amp; Route Revision</h3>
                <div className="modal-subtitle">
                  Booking <span className="font-mono font-bold text-navy">{revisionTargetBooking.booking_id}</span> • {revisionTargetBooking.origin} → {revisionTargetBooking.destination}
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                disabled={revisionLoading}
                onClick={() => setRevisionTargetBooking(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="modal-body">
              {revisionError && <div className="alert-banner alert-danger">{revisionError}</div>}

              <div className="booking-summary-banner" style={{ marginBottom: '14px' }}>
                <div>
                  <strong>Updated Corridor Transit:</strong> {revisionTargetBooking.transit_days} Days • {revisionTargetBooking.transshipments === 0 ? 'Direct' : `${revisionTargetBooking.transshipments} Transshipment`}
                </div>
                <div>
                  <strong>Weather Risk Status:</strong>{' '}
                  <span className={`intel-badge intel-badge-${revisionTargetBooking.weather_risk === 'HIGH' ? 'danger' : revisionTargetBooking.weather_risk === 'MEDIUM' ? 'warning' : 'success'}`}>
                    {revisionTargetBooking.weather_risk || 'LOW'}
                  </span>
                </div>
              </div>

              <div className="revision-compare-grid">
                <div className="revision-compare-card">
                  <span className="rc-label">Previous Quoted Freight</span>
                  <strong className="rc-old-val">
                    ${Number(revisionTargetBooking.previous_freight_usd ?? revisionTargetBooking.freight_usd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                  </strong>
                </div>
                <div className="revision-compare-card is-highlight">
                  <span className="rc-label">Revised Final Freight</span>
                  <strong className="rc-new-val">
                    ${Number(revisionTargetBooking.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                  </strong>
                </div>
              </div>

              {revisionTargetBooking.admin_review_notes && (
                <div className="notification-remark-box" style={{ marginTop: '12px' }}>
                  <strong>Admin Review Note:</strong> {revisionTargetBooking.admin_review_notes}
                </div>
              )}

              <p className="text-muted text-xs" style={{ marginTop: '12px' }}>
                Accepting this revised offer sends it directly for final administrator dispatch confirmation. Need adjustments? Contact{' '}
                <a href="mailto:support@adminsearoute.com" style={{ color: '#1769AA', fontWeight: 600 }}>
                  support@adminsearoute.com
                </a>.
              </p>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-outline-danger"
                disabled={revisionLoading}
                onClick={async () => {
                  setRevisionLoading(true);
                  setRevisionError('');
                  try {
                    await respondToBookingRevision(
                      revisionTargetBooking.booking_id,
                      'decline',
                      'Declined revised admin offer.'
                    );
                    setBookingSuccess(`Revised offer for ${revisionTargetBooking.booking_id} was declined and booking cancelled.`);
                    setRevisionTargetBooking(null);
                    loadBookings();
                    loadNotifications();
                  } catch (err) {
                    setRevisionError(err.message || 'Failed to decline revised quotation.');
                  } finally {
                    setRevisionLoading(false);
                  }
                }}
              >
                Decline &amp; Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={revisionLoading}
                onClick={async () => {
                  setRevisionLoading(true);
                  setRevisionError('');
                  try {
                    await respondToBookingRevision(
                      revisionTargetBooking.booking_id,
                      'accept',
                      'Accepted revised route and quotation price.'
                    );
                    setBookingSuccess(`✓ Revised quotation for ${revisionTargetBooking.booking_id} accepted and forwarded for final approval!`);
                    setRevisionTargetBooking(null);
                    loadBookings();
                    loadQuotations();
                    loadNotifications();
                  } catch (err) {
                    setRevisionError(err.message || 'Failed to accept revised quotation.');
                  } finally {
                    setRevisionLoading(false);
                  }
                }}
              >
                {revisionLoading ? 'Processing...' : 'Accept Revised Quotation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
