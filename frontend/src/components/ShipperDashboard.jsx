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
  Download,
  Bell,
  CheckCheck,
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
  fetchUserQuotations,
  fetchUserNotifications,
  markUserNotificationsRead,
} from '../services/api';
import Navbar from './Navbar';
import ShipmentTrackingModal from './ShipmentTrackingModal';
import CancelShipmentModal from './CancelShipmentModal';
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
  const [bookingFilter, setBookingFilter] = useState('all');
  const [consignmentFilter, setConsignmentFilter] = useState('all');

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
  const [cancelTargetBooking, setCancelTargetBooking] = useState(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState('');

  useEffect(() => {
    if (showBookingModal || trackingModalOpen || cancelTargetBooking) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [showBookingModal, trackingModalOpen, cancelTargetBooking]);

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
    if (tab === 'how-it-works' || tab === 'manual') {
      if (onNavClick) onNavClick('how-it-works');
      return;
    }
    if (['quotations', 'bookings', 'consignments', 'notifications'].includes(tab) && !isAuthenticated) {
      if (onOpenAuth) onOpenAuth('login');
      return;
    }
    setActiveTab(tab);
    if (tab === 'quotations') loadQuotations();
    if (tab === 'bookings' || tab === 'consignments') loadBookings();
    if (tab === 'notifications') loadNotifications();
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
      cargo_type: rawTarget.cargo_type || cargoType,
      containers: rawTarget.containers || parseInt(containers, 10) || 1,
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
      const contCount = parseInt(target.containers || containers, 10) || 1;
      const quotedTotal = target.quotation?.total_quotation_usd ?? target.total_quotation_usd;
      if (quotedTotal === undefined || quotedTotal === null) {
        setBookingError('Cannot submit booking: Commercial quotation is missing for this corridor. Unadjusted base freight cannot be booked.');
        setBookingLoading(false);
        return;
      }
      const totalFreight = Number(quotedTotal);

      const bookingPayload = {
        route_id: target.route_id,
        origin: target.origin || analysisResult?.origin || '',
        destination: target.destination || analysisResult?.destination || '',
        cargo_desc: bookingForm.cargo_desc.trim(),
        cargo_type: target.cargo_type || cargoType,
        containers: contCount,
        shipper_name: bookingForm.shipper_name.trim(),
        contact_phone: bookingForm.contact_phone.trim(),
        pickup_address: bookingForm.pickup_address.trim(),
        delivery_address: bookingForm.delivery_address.trim(),
        pickup_date: bookingForm.pickup_date,
        transit_days: target.transit_days || 0,
        distance_nm: target.distance_nm || 0,
        transshipments: target.transshipments || 0,
        freight_usd: totalFreight,
        intermediate_port: target.intermediate_port || '',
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
      setActiveTab('bookings');
      loadBookings();
      loadQuotations();
      loadNotifications();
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
                <div className="metric-label">Total Price</div>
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
                    <th>Total Price</th>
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
                                    <span className="tb-total-label">Total Price:</span>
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
                              <div className="text-muted text-xs">{q.route_id} • {q.route_type}</div>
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
                            </td>
                            <td className="text-xs">
                              <div>Base: ${Number(q.base_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                              <div className="text-muted">
                                Fuel ${Number(q.fuel_surcharge_usd || 0).toFixed(2)} • Port ${Number(q.port_charge_usd || 0).toFixed(2)} • Risk ${Number(q.risk_surcharge_usd || 0).toFixed(2)}
                              </div>
                              <div className="text-muted">
                                Commercial Service Charge: +${Number(q.commercial_service_charge_usd || 0).toFixed(2)}
                              </div>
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
                                  onClick={() => downloadQuotationPdf(q, user)}
                                  title="Download quotation as PDF"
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
            TAB 3: MY BOOKINGS (PENDING, CONFIRMED & COMPLETED BOOKINGS)
        ========================================================================= */}
        {activeTab === 'bookings' && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to View My Bookings
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to review your pending, confirmed, and completed freight bookings.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button type="button" className="btn-primary" onClick={() => onOpenAuth && onOpenAuth('login')}>Sign In</button>
                <button type="button" className="btn-secondary" onClick={() => onOpenAuth && onOpenAuth('signup')}>Register New Account</button>
              </div>
            </section>
          ) : (() => {
            const classified = userBookings.map((b) => {
              const bStatus = (b.booking_status || '').trim();
              const dStatus = (b.dispatch_status || b.current_status || '').trim();
              const isCancelled = bStatus === 'Cancelled' || dStatus.toLowerCase().includes('cancelled');
              const isRejected = bStatus === 'Rejected';
              const isDelivered = !isCancelled && !isRejected && (
                dStatus === 'Shipment Released & Delivered' ||
                dStatus === 'Shipment Delivered to Final Destination' ||
                dStatus === 'Delivered'
              );
              const isConfirmed = !isCancelled && !isRejected && !isDelivered && bStatus === 'Approved';
              const isPending = !isCancelled && !isRejected && !isDelivered && !isConfirmed;
              const category = isPending ? 'pending' : isConfirmed ? 'confirmed' : isDelivered ? 'completed' : 'closed';
              const canCancel = !isCancelled && !isRejected && !isDelivered &&
                !dStatus.toLowerCase().includes('departed') &&
                !dStatus.toLowerCase().includes('transit') &&
                !dStatus.toLowerCase().includes('arrived') &&
                !dStatus.toLowerCase().includes('released');
              return { ...b, category, isCancelled, isRejected, isDelivered, isConfirmed, isPending, canCancel };
            });

            const counts = {
              all: classified.length,
              pending: classified.filter((b) => b.category === 'pending').length,
              confirmed: classified.filter((b) => b.category === 'confirmed').length,
              completed: classified.filter((b) => b.category === 'completed').length,
              closed: classified.filter((b) => b.category === 'closed').length,
            };
            const filteredBookings = bookingFilter === 'all'
              ? classified
              : classified.filter((b) => b.category === bookingFilter);

            return (
              <section id="my-bookings-tab-section" className="card-box">
                <div className="card-box-header">
                  <div>
                    <h2 className="card-box-title">My Bookings</h2>
                    <p className="card-box-subtitle">
                      Manage your pending, confirmed, and completed commercial shipment bookings.
                    </p>
                  </div>
                  <button type="button" className="btn-secondary btn-sm" onClick={loadBookings}>
                    Refresh Bookings
                  </button>
                </div>

                <div className="dashboard-filter-pills">
                  {[
                    { key: 'all', label: `All (${counts.all})` },
                    { key: 'pending', label: `Pending (${counts.pending})` },
                    { key: 'confirmed', label: `Confirmed (${counts.confirmed})` },
                    { key: 'completed', label: `Completed (${counts.completed})` },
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
                  <div className="loading-state">Loading your bookings...</div>
                ) : filteredBookings.length === 0 ? (
                  <div className="empty-state-notice">
                    No bookings found in this category.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>Booking ID</th>
                          <th>Origin → Destination</th>
                          <th>Cargo &amp; Containers</th>
                          <th>Pickup Date</th>
                          <th>Total Price</th>
                          <th>Booking Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBookings.map((b) => (
                          <tr key={b.booking_id}>
                            <td>
                              <span className="font-mono font-bold text-navy">{b.booking_id}</span>
                              <div className="text-muted text-xs">Route {b.route_id}</div>
                            </td>
                            <td>
                              <strong>{b.origin}</strong> → <strong>{b.destination}</strong>
                              <div className="text-muted text-xs">{b.transit_days} Days</div>
                            </td>
                            <td>
                              <div>{b.containers} TEU • {b.cargo_type}</div>
                              <div className="text-muted text-xs">{b.cargo_desc}</div>
                            </td>
                            <td className="text-xs">{b.pickup_date || '-'}</td>
                            <td><strong>${Number(b.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
                            <td>
                              <span
                                className={`status-badge ${
                                  b.isPending
                                    ? 'status-pending'
                                    : b.isConfirmed || b.isDelivered
                                    ? 'status-approved'
                                    : b.isCancelled
                                    ? 'status-cancelled'
                                    : 'status-rejected'
                                }`}
                              >
                                {b.isDelivered
                                  ? 'Completed'
                                  : b.isConfirmed
                                  ? 'Confirmed'
                                  : b.isCancelled
                                  ? 'Cancelled'
                                  : b.isRejected
                                  ? 'Rejected'
                                  : 'Pending'}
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
                                  View Status
                                </button>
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })()
        )}

        {/* =========================================================================
            TAB 4: MY CONSIGNMENTS (SHIPMENT TRACKING & DELIVERY STATUS)
        ========================================================================= */}
        {activeTab === 'consignments' && (
          !isAuthenticated ? (
            <section className="card-box" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <div style={{ fontSize: '42px', marginBottom: '16px' }}>🔒</div>
              <h2 className="card-box-title" style={{ fontSize: '20px', marginBottom: '8px' }}>
                Sign In Required to View Consignments
              </h2>
              <p className="card-box-subtitle" style={{ maxWidth: '480px', margin: '0 auto 24px' }}>
                Please sign in to access your consignment tracking records, shipment milestones, and delivery status.
              </p>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
                <button type="button" className="btn-primary" onClick={() => onOpenAuth && onOpenAuth('login')}>Sign In</button>
                <button type="button" className="btn-secondary" onClick={() => onOpenAuth && onOpenAuth('signup')}>Register New Account</button>
              </div>
            </section>
          ) : (() => {
            const activeAndDone = userBookings.filter((b) => {
              const bs = (b.booking_status || '').trim();
              return bs !== 'Cancelled' && bs !== 'Rejected';
            });
            const filteredConsignments = activeAndDone.filter((b) => {
              const ds = (b.dispatch_status || b.current_status || '').trim();
              const isDeliv = ds === 'Shipment Released & Delivered' || ds === 'Shipment Delivered to Final Destination' || ds === 'Delivered';
              if (consignmentFilter === 'active') return !isDeliv;
              if (consignmentFilter === 'delivered') return isDeliv;
              return true;
            });

            return (
              <section id="my-consignments-section" className="card-box">
                <div className="card-box-header">
                  <div>
                    <h2 className="card-box-title">My Consignments — Live Shipment Tracking</h2>
                    <p className="card-box-subtitle">
                      Monitor real-time vessel milestones, transshipment updates, and final delivery status.
                    </p>
                  </div>
                  <button type="button" className="btn-secondary btn-sm" onClick={loadBookings}>
                    Refresh Tracking
                  </button>
                </div>

                <div className="dashboard-filter-pills">
                  {[
                    { key: 'all', label: `All Consignments (${activeAndDone.length})` },
                    {
                      key: 'active',
                      label: `In Progress (${activeAndDone.filter((b) => {
                        const ds = (b.dispatch_status || b.current_status || '').trim();
                        return ds !== 'Shipment Released & Delivered' && ds !== 'Shipment Delivered to Final Destination' && ds !== 'Delivered';
                      }).length})`,
                    },
                    {
                      key: 'delivered',
                      label: `Delivered (${activeAndDone.filter((b) => {
                        const ds = (b.dispatch_status || b.current_status || '').trim();
                        return ds === 'Shipment Released & Delivered' || ds === 'Shipment Delivered to Final Destination' || ds === 'Delivered';
                      }).length})`,
                    },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      className={`filter-pill-btn ${consignmentFilter === f.key ? 'active' : ''}`}
                      onClick={() => setConsignmentFilter(f.key)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {bookingsLoading ? (
                  <div className="loading-state">Loading consignment tracking...</div>
                ) : filteredConsignments.length === 0 ? (
                  <div className="empty-state-notice">
                    No consignments found matching this tracking filter.
                  </div>
                ) : (
                  <div className="table-responsive">
                    <table className="clean-table">
                      <thead>
                        <tr>
                          <th>Consignment / Route</th>
                          <th>Origin → Destination</th>
                          <th>Cargo</th>
                          <th>Milestone Progress</th>
                          <th>Current Delivery Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredConsignments.map((b) => {
                          const totalM = b.total_milestones || (b.transshipments > 0 || b.intermediate_port ? 7 : 6);
                          const doneM = b.completed_milestones ?? 1;
                          const pct = Math.min(100, Math.round((doneM / totalM) * 100));
                          const ds = (b.dispatch_status || b.current_status || 'Booking Request Submitted').trim();
                          const isDelivered = ds === 'Shipment Released & Delivered' || ds === 'Shipment Delivered to Final Destination' || ds === 'Delivered';
                          const isPendingApproval = b.booking_status === 'Pending';

                          return (
                            <tr key={b.booking_id}>
                              <td>
                                <span className="font-mono font-bold text-navy">{b.booking_id}</span>
                                <div className="text-muted text-xs">Route {b.route_id} • {b.transit_days} Days</div>
                              </td>
                              <td>
                                <strong>{b.origin}</strong> → <strong>{b.destination}</strong>
                                {b.intermediate_port && (
                                  <div className="text-muted text-xs">Via {b.intermediate_port}</div>
                                )}
                              </td>
                              <td>
                                <div>{b.containers} TEU • {b.cargo_type}</div>
                                <div className="text-muted text-xs">{b.cargo_desc}</div>
                              </td>
                              <td style={{ minWidth: '170px' }}>
                                <div className="consignment-progress-label">
                                  <span>{doneM} of {totalM} Milestones</span>
                                  <span>{pct}%</span>
                                </div>
                                <div className="consignment-progress-track">
                                  <div
                                    className={`consignment-progress-fill ${isDelivered ? 'is-complete' : ''}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </td>
                              <td>
                                <span className={`status-badge ${isDelivered ? 'status-approved' : isPendingApproval ? 'status-pending' : 'status-dispatch'}`}>
                                  {ds}
                                </span>
                              </td>
                              <td>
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
                      Real-time booking status changes and shipment milestone updates.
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
                      const ts = n.timestamp ? new Date(n.timestamp) : null;
                      const formattedTs = ts && !Number.isNaN(ts.getTime())
                        ? ts.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                        : (n.timestamp || '');

                      return (
                        <div
                          key={n.event_key}
                          className={`notification-feed-item ${!n.is_read ? 'is-unread' : ''}`}
                        >
                          <div className="notification-icon-wrap">
                            {n.category === 'booking' ? <FileCheck size={18} /> : <Bell size={18} />}
                          </div>

                          <div className="notification-body">
                            <div className="notification-top-row">
                              <div className="notification-title-group">
                                {!n.is_read && <span className="notif-unread-dot" aria-label="Unread" />}
                                <strong className="notification-title">{n.title}</strong>
                                <span className={`notif-category-pill ${n.category === 'booking' ? 'cat-booking' : 'cat-shipment'}`}>
                                  {n.category === 'booking' ? 'Booking Update' : 'Shipment Milestone'}
                                </span>
                              </div>
                              <span className="notification-time">{formattedTs}</span>
                            </div>

                            <p className="notification-message">{n.message}</p>

                            {n.remarks && (
                              <div className="notification-remark-box">
                                <strong>Admin Note:</strong> {n.remarks}
                              </div>
                            )}

                            <div className="notification-actions">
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
                  const contCount = parseInt(targetRoute?.containers || containers, 10) || 1;
                  const totalFreight = targetRoute?.quotation?.total_quotation_usd
                    ?? targetRoute?.total_quotation_usd
                    ?? targetRoute?.total_freight_usd
                    ?? ((targetRoute?.base_freight_usd || 0) * contCount);
                  return (
                    <div className="booking-summary-banner">
                      <div>
                        <strong>Selected Route:</strong> {targetRoute?.route_id} ({targetRoute?.origin || analysisResult?.origin} → {targetRoute?.destination || analysisResult?.destination})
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
    </div>
  );
}
