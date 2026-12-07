import React, { useState, useEffect } from 'react';
import {
  Route,
  Calculator,
  Search,
  RefreshCw,
  RotateCcw,
  PackageOpen,
  Filter,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminStats,
  fetchAdminAnalytics,
  fetchAdminUsers,
  toggleAdminUserStatus,
  deleteAdminUser,
  fetchAdminRoutes,
  addAdminRoute,
  updateAdminRoute,
  deleteAdminRoute,
  fetchAdminPricing,
  addAdminPricing,
  updateAdminPricing,
  deleteAdminPricing,
  fetchAdminShipments,
  fetchPendingAdminShipments,
  approveAdminShipment,
  rejectAdminShipment,
  updateAdminShipmentStatus,
  cancelAdminShipment,
  deleteAdminShipment,
} from '../services/api';
import ShipmentTrackingModal, {
  MAIN_MILESTONES_DIRECT,
  MAIN_MILESTONES_TRANSSHIPMENT,
  TRANSSHIPMENT_SUB_EVENTS,
  UNIFIED_MAIN_MILESTONES,
  DIRECT_MILESTONES,
  TRANSSHIPMENT_MILESTONES,
  normalizeStatusName
} from './ShipmentTrackingModal';
import AccountProfileModal from './AccountProfileModal';
import AdminAnalyticsSection from './AdminAnalyticsCharts';
import CancelShipmentModal from './CancelShipmentModal';

const SHIPMENT_STAGES = UNIFIED_MAIN_MILESTONES;

const DISPATCH_FILTER_OPTIONS = [
  'All',
  ...UNIFIED_MAIN_MILESTONES
];

function getNextDispatchMilestone(currentDispatchStatus, shipment = {}) {
  const isTrans = Boolean(
    (shipment?.transshipments && Number(shipment.transshipments) > 0) ||
    (shipment?.intermediate_port && String(shipment.intermediate_port).trim() !== '')
  );

  const curr = (currentDispatchStatus || '').trim().toLowerCase();

  // If initial/approved or pending dispatch, next milestone is Cargo Received at Origin Terminal (Gate-In)
  if (
    !curr ||
    curr === 'booking request submitted' ||
    curr === 'booking confirmed' ||
    curr === 'pending approval' ||
    curr === 'approved' ||
    curr === 'approved - ready for dispatch' ||
    curr === 'order placed'
  ) {
    return 'Cargo Received at Origin Terminal (Gate-In)';
  }

  if (
    curr === 'cargo received at origin terminal (gate-in)' ||
    curr === 'container received at origin terminal (gate-in)' ||
    curr === 'cargo received at port' ||
    curr === 'cargo received at origin port' ||
    curr === 'cargo received' ||
    curr === 'gate-in'
  ) {
    return 'Loaded & Vessel Departed from Origin Port';
  }

  if (
    curr === 'loaded & vessel departed from origin port' ||
    curr === 'container loaded onto vessel' ||
    curr === 'loaded onto vessel' ||
    curr === 'vessel departed from origin port' ||
    curr === 'in transit'
  ) {
    if (isTrans) {
      return 'Vessel Arrived at Transshipment Port';
    }
    return 'Arrived at Destination Port & Discharged';
  }

  // Transshipment sub-events progression
  if (curr === 'vessel arrived at transshipment port' || curr === 'arrived at transshipment port') {
    return 'Container Discharged at Transshipment Terminal';
  }
  if (curr === 'container discharged at transshipment terminal' || curr === 'discharged at transshipment terminal') {
    return 'Container Loaded onto Connecting Vessel';
  }
  if (curr === 'container loaded onto connecting vessel' || curr === 'loaded onto connecting vessel') {
    return 'Connecting Vessel Departed';
  }
  if (curr === 'connecting vessel departed' || curr === 'transshipment completed') {
    return 'Arrived at Destination Port & Discharged';
  }

  if (
    curr === 'arrived at destination port & discharged' ||
    curr === 'vessel arrived at destination port' ||
    curr === 'arrived at destination port' ||
    curr === 'container discharged at destination terminal'
  ) {
    return 'Shipment Released & Delivered';
  }

  if (
    curr === 'shipment released & delivered' ||
    curr === 'container released from destination terminal (gate-out)' ||
    curr === 'shipment delivered to final destination' ||
    curr === 'delivered'
  ) {
    return null;
  }

  return null;
}

export default function AdminDashboard({ onBackToHome, activeTab: controlledTab, onTabChange }) {
  const { user: currentAdmin, logout } = useAuth();
  // 4 sections from instructor requirements
  const [internalTab, setInternalTab] = useState('dashboard'); // 'dashboard', 'shipments', 'routes', 'shippers'
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab) => {
    setInternalTab(tab);
    if (onTabChange) onTabChange(tab);
  };

  // Operational Dashboard Stats, Analytics & Queue
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsRange, setAnalyticsRange] = useState('7d');
  const [pendingQueue, setPendingQueue] = useState([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [processingBookingId, setProcessingBookingId] = useState(null);

  // Shipment Requests State
  const [shipments, setShipments] = useState([]);
  const [shipmentsLoading, setShipmentsLoading] = useState(false);
  const [shipmentSearch, setShipmentSearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('All');
  const [dispatchStatusFilter, setDispatchStatusFilter] = useState('All');
  const [shipmentSuccess, setShipmentSuccess] = useState('');

  // Dispatch Status Update Modal State
  const [updatingShipment, setUpdatingShipment] = useState(null);
  const [newStatus, setNewStatus] = useState('');
  const [updateRemarks, setUpdateRemarks] = useState('');
  const [statusUpdateLoading, setStatusUpdateLoading] = useState(false);
  const [statusUpdateError, setStatusUpdateError] = useState('');

  // Routes Management State
  const [routes, setRoutes] = useState([]);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routesTotal, setRoutesTotal] = useState(0);
  const [routesTotalPages, setRoutesTotalPages] = useState(1);
  const [routesPage, setRoutesPage] = useState(1);
  const [routeSearch, setRouteSearch] = useState('');
  const [routeTypeFilter, setRouteTypeFilter] = useState('All');
  const [routeSuccess, setRouteSuccess] = useState('');

  // Add / Edit Route Modal State
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState(null);
  const [routeForm, setRouteForm] = useState({
    route_id: '',
    origin: '',
    destination: '',
    distance_nm: '',
    transit_days: '',
    transshipments: '',
    route_type: 'Standard',
    base_freight_usd: '',
  });
  const [routeModalLoading, setRouteModalLoading] = useState(false);
  const [routeModalError, setRouteModalError] = useState('');

  // Route & Pricing Management Sub-Tab: 'routes' | 'pricing'
  const [routePricingSubTab, setRoutePricingSubTab] = useState('routes');

  // Pricing Management State (pricing.csv)
  const [pricingList, setPricingList] = useState([]);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingTotal, setPricingTotal] = useState(0);
  const [pricingTotalPages, setPricingTotalPages] = useState(1);
  const [pricingPage, setPricingPage] = useState(1);
  const [pricingSearch, setPricingSearch] = useState('');
  const [pricingSuccess, setPricingSuccess] = useState('');
  const [pricingError, setPricingError] = useState('');

  // Add / Edit Pricing Modal State
  const [showPricingModal, setShowPricingModal] = useState(false);
  const [editingPricingId, setEditingPricingId] = useState(null);
  const [pricingForm, setPricingForm] = useState({
    route_id: '',
    fuel_surcharge_usd: '',
    port_charge_usd: '',
    risk_surcharge_usd: '',
    demand_factor: '',
    target_margin_percent: '',
  });
  const [pricingModalLoading, setPricingModalLoading] = useState(false);
  const [pricingModalError, setPricingModalError] = useState('');



  // Registered Shippers State
  const [shippers, setShippers] = useState([]);
  const [shippersLoading, setShippersLoading] = useState(false);
  const [shipperError, setShipperError] = useState('');
  const [shipperSuccess, setShipperSuccess] = useState('');

  // Tracking Modal State
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [trackingBookingId, setTrackingBookingId] = useState(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [cancelTargetShipment, setCancelTargetShipment] = useState(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [rejectTargetShipment, setRejectTargetShipment] = useState(null);
  const [rejectLoading, setRejectLoading] = useState(false);
  const [rejectError, setRejectError] = useState('');

  // Clear notifications on tab switch or logout
  useEffect(() => {
    setActionMessage('');
    setActionError('');
    setShipmentSuccess('');
    setRouteSuccess('');
    setPricingSuccess('');
    setPricingError('');
    setShipperSuccess('');
    setShipperError('');
  }, [activeTab, currentAdmin]);

  // Auto-dismiss success and error notifications after 3.5-4.5 seconds (visible for 2-5 sec)
  useEffect(() => {
    if (actionMessage) {
      const t = setTimeout(() => setActionMessage(''), 3500);
      return () => clearTimeout(t);
    }
  }, [actionMessage]);

  useEffect(() => {
    if (shipmentSuccess) {
      const t = setTimeout(() => setShipmentSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [shipmentSuccess]);

  useEffect(() => {
    if (routeSuccess) {
      const t = setTimeout(() => setRouteSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [routeSuccess]);

  useEffect(() => {
    if (pricingSuccess) {
      const t = setTimeout(() => setPricingSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [pricingSuccess]);

  useEffect(() => {
    if (pricingError) {
      const t = setTimeout(() => setPricingError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [pricingError]);

  useEffect(() => {
    if (shipperSuccess) {
      const t = setTimeout(() => setShipperSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [shipperSuccess]);

  useEffect(() => {
    if (actionError) {
      const t = setTimeout(() => setActionError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [actionError]);

  useEffect(() => {
    if (shipperError) {
      const t = setTimeout(() => setShipperError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [shipperError]);

  // Clear notifications on tab switch or logout
  useEffect(() => {
    setActionMessage('');
    setActionError('');
    setShipmentSuccess('');
    setRouteSuccess('');
    setPricingSuccess('');
    setPricingError('');
    setShipperSuccess('');
    setShipperError('');
  }, [activeTab, currentAdmin]);

  // Auto-dismiss success and error notifications after 3.5-4.5 seconds (visible for 2-5 sec)
  useEffect(() => {
    if (actionMessage) {
      const t = setTimeout(() => setActionMessage(''), 3500);
      return () => clearTimeout(t);
    }
  }, [actionMessage]);

  useEffect(() => {
    if (shipmentSuccess) {
      const t = setTimeout(() => setShipmentSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [shipmentSuccess]);

  useEffect(() => {
    if (routeSuccess) {
      const t = setTimeout(() => setRouteSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [routeSuccess]);

  useEffect(() => {
    if (pricingSuccess) {
      const t = setTimeout(() => setPricingSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [pricingSuccess]);

  useEffect(() => {
    if (pricingError) {
      const t = setTimeout(() => setPricingError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [pricingError]);

  useEffect(() => {
    if (shipperSuccess) {
      const t = setTimeout(() => setShipperSuccess(''), 3500);
      return () => clearTimeout(t);
    }
  }, [shipperSuccess]);

  useEffect(() => {
    if (actionError) {
      const t = setTimeout(() => setActionError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [actionError]);

  useEffect(() => {
    if (shipperError) {
      const t = setTimeout(() => setShipperError(''), 4500);
      return () => clearTimeout(t);
    }
  }, [shipperError]);

  // Load Operational Dashboard Data
  const loadDashboardData = async (rangeOverride = null) => {
    const targetRange = typeof rangeOverride === 'string' ? rangeOverride : analyticsRange;
    setStatsLoading(true);
    setQueueLoading(true);
    setAnalyticsLoading(true);
    try {
      const [statsData, queueData, analyticsData] = await Promise.all([
        fetchAdminStats(),
        fetchPendingAdminShipments(),
        fetchAdminAnalytics(targetRange),
      ]);
      setStats(statsData);
      setPendingQueue(queueData || []);
      setAnalytics(analyticsData);
    } catch (err) {
      console.error('Failed to load operational dashboard data:', err);
    } finally {
      setStatsLoading(false);
      setQueueLoading(false);
      setAnalyticsLoading(false);
    }
  };

  const handleAnalyticsRangeChange = async (newRange) => {
    setAnalyticsRange(newRange);
    setAnalyticsLoading(true);
    try {
      const analyticsData = await fetchAdminAnalytics(newRange);
      setAnalytics(analyticsData);
    } catch (err) {
      console.error('Failed to reload analytics for range:', err);
    } finally {
      setAnalyticsLoading(false);
    }
  };

  // Interactive Drill-Down Navigation from Dashboard KPI Cards & Charts
  const handleDashboardDrillDown = (target, options = {}) => {
    if (target === 'shipments') {
      const nextBookingStatus = options.bookingStatus || 'All';
      const nextDispatchStatus = options.dispatchStatus || 'All';
      const nextSearch = options.search || '';
      setShipmentSearch(nextSearch);
      setBookingStatusFilter(nextBookingStatus);
      setDispatchStatusFilter(nextDispatchStatus);
      setActiveTab('shipments');
      loadShipments({
        search: nextSearch,
        booking_status: nextBookingStatus,
        dispatch_status: nextDispatchStatus,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'routes') {
      const nextSubTab = options.subTab || 'routes';
      setRoutePricingSubTab(nextSubTab);
      setRouteSearch('');
      setRouteTypeFilter('All');
      setActiveTab('routes');
      if (nextSubTab === 'routes') {
        loadRoutes(1, '', 'All');
      } else {
        loadPricing(1, '');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'shippers') {
      setActiveTab('shippers');
      loadShippers();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Load All Shipments
  const loadShipments = async (overrideParams = null) => {
    setShipmentsLoading(true);
    setShipmentSuccess('');
    try {
      const params = overrideParams || {
        search: shipmentSearch,
        booking_status: bookingStatusFilter,
        dispatch_status: dispatchStatusFilter,
      };
      const data = await fetchAdminShipments(params);
      setShipments(data || []);
    } catch (err) {
      console.error('Failed to load shipments:', err);
    } finally {
      setShipmentsLoading(false);
    }
  };

  const handleResetFilters = () => {
    setBookingStatusFilter('All');
    setDispatchStatusFilter('All');
    setShipmentSearch('');
    loadShipments({ search: '', booking_status: 'All', dispatch_status: 'All' });
  };

  // Load Routes
  const loadRoutes = async (pageOverride = null, searchOverride = null, filterOverride = null) => {
    setRoutesLoading(true);
    setRouteSuccess('');
    const targetPage = pageOverride !== null ? pageOverride : routesPage;
    const targetSearch = searchOverride !== null ? searchOverride : routeSearch;
    const targetFilter = filterOverride !== null ? filterOverride : routeTypeFilter;
    try {
      const data = await fetchAdminRoutes({
        page: targetPage,
        limit: 15,
        search: targetSearch,
        route_type: targetFilter,
      });
      setRoutes(data.routes || []);
      setRoutesTotal(data.total_records || 0);
      setRoutesTotalPages(data.total_pages || 1);
      if (pageOverride !== null) {
        setRoutesPage(targetPage);
      }
    } catch (err) {
      console.error('Failed to load routes dataset:', err);
    } finally {
      setRoutesLoading(false);
    }
  };

  // Load Pricing
  const loadPricing = async (pageOverride = null, searchOverride = null) => {
    setPricingLoading(true);
    setPricingError('');
    const targetPage = pageOverride !== null ? pageOverride : pricingPage;
    const targetSearch = searchOverride !== null ? searchOverride : pricingSearch;
    try {
      const data = await fetchAdminPricing({
        page: targetPage,
        limit: 15,
        search: targetSearch,
      });
      const fetchedPricing = data.pricing || [];
      setPricingList(fetchedPricing);
      setPricingTotal(data.total_records || 0);
      setPricingTotalPages(data.total_pages || 1);
      if (pageOverride !== null) {
        setPricingPage(targetPage);
      }
    } catch (err) {
      setPricingError(err.message || 'Failed to load pricing dataset.');
    } finally {
      setPricingLoading(false);
    }
  };

  // Load Registered Shippers
  const loadShippers = async () => {
    setShippersLoading(true);
    setShipperError('');
    setShipperSuccess('');
    try {
      const usersList = await fetchAdminUsers();
      setShippers(usersList || []);
    } catch (err) {
      setShipperError(err.message || 'Failed to load registered shippers.');
    } finally {
      setShippersLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'dashboard') {
      loadDashboardData();
    } else if (activeTab === 'shipments') {
      loadShipments();
    } else if (activeTab === 'routes') {
      loadRoutes();
      loadPricing();
    } else if (activeTab === 'shippers') {
      loadShippers();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'routes') {
      if (routePricingSubTab === 'routes') {
        loadRoutes();
      } else {
        loadPricing();
      }
    }
  }, [routePricingSubTab]);

  useEffect(() => {
    if (activeTab === 'shipments') {
      loadShipments();
    }
  }, [bookingStatusFilter, dispatchStatusFilter]);

  // Handle Approve from Queue or Table
  const handleApprove = async (bookingId) => {
    if (processingBookingId) return;
    setProcessingBookingId(bookingId);
    setActionMessage('');
    setActionError('');
    try {
      await approveAdminShipment(bookingId);
      setActionMessage(`Booking ${bookingId} has been approved.`);
      // Immediately remove from pending queue in local state
      setPendingQueue((prev) => prev.filter((b) => b.booking_id !== bookingId));
      setStats((prev) =>
        prev
          ? {
              ...prev,
              pending_approvals: Math.max(0, (prev.pending_approvals || 1) - 1),
            }
          : prev
      );
      // Synchronize both views
      await Promise.all([loadDashboardData(), loadShipments()]);
    } catch (err) {
      setActionError(err.message || 'Failed to approve booking.');
    } finally {
      setProcessingBookingId(null);
    }
  };

  // Handle Reject from Queue or Table (Mandatory reason modal)
  const handleReject = (shipment) => {
    if (processingBookingId) return;
    setRejectError('');
    setRejectTargetShipment(shipment);
  };

  const handleConfirmAdminReject = async (reason) => {
    if (!rejectTargetShipment) return;
    const bookingId = rejectTargetShipment.booking_id;
    setRejectLoading(true);
    setRejectError('');
    setProcessingBookingId(bookingId);
    setActionMessage('');
    setActionError('');
    try {
      await rejectAdminShipment(bookingId, reason);
      setActionMessage(`Booking ${bookingId} has been rejected.`);
      setRejectTargetShipment(null);
      // Immediately remove from pending queue in local state
      setPendingQueue((prev) => prev.filter((b) => b.booking_id !== bookingId));
      setStats((prev) =>
        prev
          ? {
              ...prev,
              pending_approvals: Math.max(0, (prev.pending_approvals || 1) - 1),
            }
          : prev
      );
      // Synchronize both views
      await Promise.all([loadDashboardData(), loadShipments()]);
    } catch (err) {
      setRejectError(err.message || 'Failed to reject booking.');
      setActionError(err.message || 'Failed to reject booking.');
    } finally {
      setRejectLoading(false);
      setProcessingBookingId(null);
    }
  };

  // Handle Administrator Cancellation of Approved Booking (Mandatory reason modal)
  const handleCancelShipment = (shipment) => {
    if (processingBookingId) return;
    setCancelError('');
    setCancelTargetShipment(shipment);
  };

  const handleConfirmAdminCancel = async (reason) => {
    if (!cancelTargetShipment) return;
    const bookingId = cancelTargetShipment.booking_id;
    setCancelLoading(true);
    setCancelError('');
    setProcessingBookingId(bookingId);
    setActionMessage('');
    setActionError('');
    try {
      await cancelAdminShipment(bookingId, reason);
      setActionMessage(`Shipment ${bookingId} has been cancelled by Administrator.`);
      setCancelTargetShipment(null);
      await Promise.all([loadDashboardData(), loadShipments()]);
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel shipment.');
      setActionError(err.message || 'Failed to cancel shipment.');
    } finally {
      setCancelLoading(false);
      setProcessingBookingId(null);
    }
  };

  // Handle Delete Shipment
  const handleDeleteShipment = async (bookingId) => {
    if (!window.confirm(`Are you sure you want to permanently delete shipment ${bookingId}? This action cannot be undone.`)) {
      return;
    }
    setActionMessage('');
    setActionError('');
    try {
      await deleteAdminShipment(bookingId);
      setActionMessage(`Shipment ${bookingId} was deleted successfully.`);
      if (activeTab === 'dashboard') {
        loadDashboardData();
      } else {
        loadShipments();
      }
    } catch (err) {
      setActionError(err.message || 'Failed to delete shipment.');
    }
  };

  // Open Dispatch Status Update Modal
  const handleOpenDispatchModal = (shipment) => {
    if (shipment.booking_status !== 'Approved') {
      alert(`Booking ${shipment.booking_id} must be Approved before dispatch milestones can be advanced.`);
      return;
    }
    const curr = shipment.dispatch_status || 'Booking Confirmed';
    if (
      curr === 'Shipment Released & Delivered' ||
      curr === 'Shipment Delivered to Final Destination' ||
      curr === 'Delivered' ||
      normalizeStatusName(curr) === 'Shipment Released & Delivered' ||
      normalizeStatusName(curr) === 'Shipment Delivered to Final Destination'
    ) {
      alert(`Shipment ${shipment.booking_id} has already reached final destination. No further dispatch updates are permitted.`);
      return;
    }
    if (shipment.booking_status === 'Cancelled' || curr.toLowerCase().includes('cancelled')) {
      alert(`Shipment ${shipment.booking_id} has been cancelled. No further dispatch updates are permitted.`);
      return;
    }
    const next = getNextDispatchMilestone(curr, shipment);
    if (!next) {
      alert(`Shipment ${shipment.booking_id} has completed all dispatch stages.`);
      return;
    }
    setUpdatingShipment(shipment);
    setNewStatus(next);
    setUpdateRemarks('');
    setStatusUpdateError('');
  };

  const handleSaveDispatchStatus = async (e) => {
    e.preventDefault();
    if (!updatingShipment || !newStatus) return;

    setStatusUpdateLoading(true);
    setStatusUpdateError('');
    try {
      await updateAdminShipmentStatus(updatingShipment.booking_id, {
        status: newStatus,
        remarks: updateRemarks.trim(),
      });
      setShipmentSuccess(`Dispatch status successfully updated to "${newStatus}" for ${updatingShipment.booking_id}`);
      setUpdatingShipment(null);
      loadShipments();
      loadDashboardData();
    } catch (err) {
      setStatusUpdateError(err.message || 'Failed to update dispatch status.');
    } finally {
      setStatusUpdateLoading(false);
    }
  };

  // Route Handlers
  const handleOpenAddRoute = () => {
    setEditingRouteId(null);
    setRouteForm({
      route_id: `R${String(routesTotal + 1).padStart(3, '0')}`,
      origin: '',
      destination: '',
      distance_nm: '',
      transit_days: '',
      transshipments: '',
      route_type: 'Standard',
      base_freight_usd: '',
    });
    setRouteModalError('');
    setShowRouteModal(true);
  };

  const handleOpenEditRoute = (route) => {
    setEditingRouteId(route.route_id);
    setRouteForm({
      route_id: route.route_id,
      origin: route.origin,
      destination: route.destination,
      distance_nm: route.distance_nm,
      transit_days: route.transit_days,
      transshipments: route.transshipments,
      route_type: route.route_type,
      base_freight_usd: route.base_freight_usd,
    });
    setRouteModalError('');
    setShowRouteModal(true);
  };

  const handleSaveRoute = async (e) => {
    e.preventDefault();
    setRouteModalError('');

    if (!routeForm.origin.trim() || !routeForm.destination.trim()) {
      setRouteModalError('Origin port and destination port are required.');
      return;
    }

    setRouteModalLoading(true);
    try {
      if (editingRouteId) {
        await updateAdminRoute(editingRouteId, {
          origin: routeForm.origin.trim(),
          destination: routeForm.destination.trim(),
          distance_nm: parseInt(routeForm.distance_nm, 10),
          transit_days: parseInt(routeForm.transit_days, 10),
          transshipments: parseInt(routeForm.transshipments, 10),
          route_type: routeForm.route_type.trim(),
          base_freight_usd: parseFloat(routeForm.base_freight_usd),
        });
        setRouteSuccess(`Route ${editingRouteId} updated in dataset.`);
      } else {
        await addAdminRoute({
          route_id: routeForm.route_id.trim(),
          origin: routeForm.origin.trim(),
          destination: routeForm.destination.trim(),
          distance_nm: parseInt(routeForm.distance_nm, 10),
          transit_days: parseInt(routeForm.transit_days, 10),
          transshipments: parseInt(routeForm.transshipments, 10),
          route_type: routeForm.route_type.trim(),
          base_freight_usd: parseFloat(routeForm.base_freight_usd),
        });
        setRouteSuccess(`Route ${routeForm.route_id} added to dataset.`);
      }
      setShowRouteModal(false);
      loadRoutes();
    } catch (err) {
      setRouteModalError(err.message || 'Failed to save route.');
    } finally {
      setRouteModalLoading(false);
    }
  };

  const handleDeleteRoute = async (routeId) => {
    if (!window.confirm(`Are you sure you want to delete route ${routeId} from the active dataset?`)) {
      return;
    }
    try {
      await deleteAdminRoute(routeId);
      setRouteSuccess(`Route ${routeId} successfully deleted.`);
      loadRoutes();
    } catch (err) {
      alert(`Error deleting route: ${err.message}`);
    }
  };

  // Pricing Handlers (pricing.csv)
  const handleOpenAddPricing = () => {
    setEditingPricingId(null);
    setPricingForm({
      route_id: '',
      fuel_surcharge_usd: '',
      port_charge_usd: '',
      risk_surcharge_usd: '',
      demand_factor: '',
      target_margin_percent: '',
    });
    setPricingModalError('');
    setShowPricingModal(true);
  };

  const handleOpenEditPricing = (record) => {
    setEditingPricingId(record.route_id);
    setPricingForm({
      route_id: record.route_id,
      fuel_surcharge_usd: record.fuel_surcharge_usd,
      port_charge_usd: record.port_charge_usd,
      risk_surcharge_usd: record.risk_surcharge_usd,
      demand_factor: record.demand_factor,
      target_margin_percent: record.target_margin_percent,
    });
    setPricingModalError('');
    setShowPricingModal(true);
  };

  const handleSavePricing = async (e) => {
    e.preventDefault();
    setPricingModalError('');
    if (!pricingForm.route_id || !pricingForm.route_id.trim()) {
      setPricingModalError('Route ID is required.');
      return;
    }
    setPricingModalLoading(true);
    try {
      if (editingPricingId) {
        await updateAdminPricing(editingPricingId, {
          fuel_surcharge_usd: parseFloat(pricingForm.fuel_surcharge_usd),
          port_charge_usd: parseFloat(pricingForm.port_charge_usd),
          risk_surcharge_usd: parseFloat(pricingForm.risk_surcharge_usd),
          demand_factor: parseFloat(pricingForm.demand_factor),
          target_margin_percent: parseFloat(pricingForm.target_margin_percent),
        });
        setPricingSuccess(`Pricing record for Route ${editingPricingId} updated successfully.`);
      } else {
        await addAdminPricing({
          route_id: pricingForm.route_id.trim().toUpperCase(),
          fuel_surcharge_usd: parseFloat(pricingForm.fuel_surcharge_usd),
          port_charge_usd: parseFloat(pricingForm.port_charge_usd),
          risk_surcharge_usd: parseFloat(pricingForm.risk_surcharge_usd),
          demand_factor: parseFloat(pricingForm.demand_factor),
          target_margin_percent: parseFloat(pricingForm.target_margin_percent),
        });
        setPricingSuccess(`Pricing record for Route ${pricingForm.route_id.trim().toUpperCase()} added successfully.`);
      }
      setShowPricingModal(false);
      loadPricing();
    } catch (err) {
      setPricingModalError(err.message || 'Failed to save pricing record.');
    } finally {
      setPricingModalLoading(false);
    }
  };

  const handleDeletePricing = async (routeId) => {
    if (!window.confirm(`Are you sure you want to delete pricing for route ${routeId} from the dataset?`)) {
      return;
    }
    setPricingError('');
    setPricingSuccess('');
    try {
      await deleteAdminPricing(routeId);
      setPricingSuccess(`Pricing record for route ${routeId} deleted successfully.`);
      loadPricing();
    } catch (err) {
      alert(`Error deleting pricing: ${err.message}`);
    }
  };

  // Toggle Shipper Status
  const handleToggleShipperStatus = async (userId, userName, currentStatus) => {
    const isActivating = currentStatus && currentStatus.toLowerCase() !== 'active';
    const actionWord = isActivating ? 'activate' : 'deactivate';
    if (!window.confirm(`Are you sure you want to ${actionWord} the account for "${userName}" (#${userId})?`)) {
      return;
    }
    setShipperSuccess('');
    setShipperError('');
    try {
      const res = await toggleAdminUserStatus(userId);
      setShipperSuccess(`User account status updated to ${res.user?.status || (isActivating ? 'Active' : 'Deactivated')}.`);
      loadShippers();
    } catch (err) {
      setShipperError(err.message || `Failed to ${actionWord} user account.`);
    }
  };

  // Permanently Delete Shipper
  const handleDeleteShipper = async (userId, userName) => {
    if (!window.confirm(`Are you sure you want to permanently delete user "${userName}" (#${userId})? This will permanently delete their account and associated records.`)) {
      return;
    }
    setShipperSuccess('');
    setShipperError('');
    try {
      await deleteAdminUser(userId);
      setShipperSuccess(`User "${userName}" (#${userId}) was deleted successfully.`);
      loadShippers();
      if (activeTab === 'dashboard') loadDashboardData();
    } catch (err) {
      setShipperError(err.message || 'Failed to delete user.');
    }
  };

  return (
    <div className="admin-container">
      {/* Top Main Navigation Bar for Administrator */}
      <header className="admin-header-nav">
        <div className="admin-header-brand" onClick={() => onBackToHome && onBackToHome()} style={{ cursor: 'pointer' }}>
          <img src="/searoute-logo.jpg" alt="SeaRoute Logo" className="brand-logo-img" />
          <div>
            <h1 className="admin-brand-title">SeaRoute</h1>
            <span className="admin-brand-subtitle">Port Administration & Freight Governance</span>
          </div>
        </div>

        {/* 4 Instructor Sections */}
        <nav className="admin-nav-tabs">
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'shipments' ? 'active' : ''}`}
            onClick={() => setActiveTab('shipments')}
          >
            Shipment Management
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'routes' ? 'active' : ''}`}
            onClick={() => setActiveTab('routes')}
          >
            Route & Pricing Management
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'shippers' ? 'active' : ''}`}
            onClick={() => setActiveTab('shippers')}
          >
            Registered Shippers
          </button>
        </nav>

        <div className="admin-header-actions">
          <button
            type="button"
            className="admin-badge profile-trigger-btn"
            onClick={() => setProfileModalOpen(true)}
            title="View & edit administrator profile"
          >
            <span className="user-avatar-circle admin-avatar-circle">
              {(currentAdmin?.first_name || currentAdmin?.full_name || 'A').charAt(0).toUpperCase()}
            </span>
            <span className="user-name-text">{currentAdmin?.full_name || 'Admin'}</span>
          </button>
          <button type="button" className="btn-secondary btn-sm" onClick={logout}>
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Administrative Body */}
      <div className="admin-body">
        {/* Alerts / Feedback */}
        {actionMessage && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{actionMessage}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setActionMessage('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {actionError && (
          <div className="alert-banner alert-danger alert-dismissible">
            <span>{actionError}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setActionError('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {shipmentSuccess && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{shipmentSuccess}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setShipmentSuccess('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {routeSuccess && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{routeSuccess}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setRouteSuccess('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {pricingSuccess && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{pricingSuccess}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setPricingSuccess('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {pricingError && (
          <div className="alert-banner alert-danger alert-dismissible">
            <span>{pricingError}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setPricingError('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {shipperSuccess && (
          <div className="alert-banner alert-success alert-dismissible">
            <span>{shipperSuccess}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setShipperSuccess('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {shipperError && (
          <div className="alert-banner alert-danger alert-dismissible">
            <span>{shipperError}</span>
            <button
              type="button"
              className="alert-dismiss-btn"
              onClick={() => setShipperError('')}
              title="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}

        {/* =========================================================================
            SECTION 3.1: DASHBOARD
        ========================================================================= */}
        {activeTab === 'dashboard' && (
          <div className="admin-section">
            <div className="section-header-block header-flex">
              <div>
                <h2>Executive & Operational Dashboard</h2>
                <p className="section-desc">Real-time bookings, profit margins, and commercial analytics calculated from live database records.</p>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={() => loadDashboardData()}>
                Refresh Metrics
              </button>
            </div>

            {/* 5 Interactive Summary Cards */}
            <div className="stats-card-grid">
              <button
                type="button"
                className="stat-card stat-card-clickable stat-highlight-navy"
                onClick={() => handleDashboardDrillDown('shipments', { bookingStatus: 'All' })}
                title="Open all shipment bookings (latest first)"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Total Bookings</span>
                  <span className="stat-action-hint">View →</span>
                </div>
                <div className="stat-number">{statsLoading ? '...' : (stats?.total_bookings ?? 0)}</div>
                <div className="stat-footnote">All recorded orders (latest first)</div>
              </button>

              <button
                type="button"
                className="stat-card stat-card-clickable stat-highlight-orange"
                onClick={() => handleDashboardDrillDown('shipments', { bookingStatus: 'Pending' })}
                title="Open pending bookings awaiting approval (latest first)"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Pending Approvals</span>
                  <span className="stat-action-hint">Review →</span>
                </div>
                <div className="stat-number">{statsLoading ? '...' : (stats?.pending_approvals ?? 0)}</div>
                <div className="stat-footnote">Requires administrator review</div>
              </button>

              <button
                type="button"
                className="stat-card stat-card-clickable stat-highlight-blue"
                onClick={() => handleDashboardDrillDown('routes', { subTab: 'routes' })}
                title="Open Route & Pricing Management"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Total Routes</span>
                  <span className="stat-action-hint">Manage →</span>
                </div>
                <div className="stat-number">{statsLoading ? '...' : (stats?.total_routes ?? routesTotal ?? 511)}</div>
                <div className="stat-footnote">Active shipping corridors</div>
              </button>

              <button
                type="button"
                className="stat-card stat-card-clickable stat-highlight-teal"
                onClick={() => handleDashboardDrillDown('shippers')}
                title="Open Registered Shippers"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Registered Shippers</span>
                  <span className="stat-action-hint">Accounts →</span>
                </div>
                <div className="stat-number">{statsLoading ? '...' : (stats?.registered_shippers ?? stats?.total_users ?? 0)}</div>
                <div className="stat-footnote">Verified customer accounts</div>
              </button>

              <button
                type="button"
                className="stat-card stat-card-clickable stat-highlight-green"
                onClick={() => handleDashboardDrillDown('shipments', { bookingStatus: 'Approved' })}
                title="Open approved bookings contributing to freight & profit (latest first)"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Total Freight Booked</span>
                  <span className="stat-action-hint">Orders →</span>
                </div>
                <div className="stat-number">
                  {statsLoading ? '...' : `$${Number(stats?.total_freight_booked || 0).toLocaleString()}`}
                </div>
                <div className="stat-footnote">
                  Est. Profit: ${Number(analytics?.summary?.all_time_profit_usd || 0).toLocaleString()}
                </div>
              </button>
            </div>

            {/* Analytical Charts & Revenue Intelligence */}
            <AdminAnalyticsSection
              analytics={analytics}
              loading={analyticsLoading}
              range={analyticsRange}
              onRangeChange={handleAnalyticsRangeChange}
              onDrillDown={handleDashboardDrillDown}
            />

            {/* Pending Shipment Approvals Queue */}
            <div className="card-box mt-4">
              <div className="card-box-header">
                <div>
                  <h3 className="card-box-title">Pending Shipment Approvals Queue</h3>
                  <p className="card-box-subtitle">Review new booking requests submitted by commercial shippers.</p>
                </div>
                <button type="button" className="btn-secondary btn-sm" onClick={() => loadDashboardData()}>
                  Refresh Queue
                </button>
              </div>

              {queueLoading ? (
                <div className="loading-state">Loading pending shipment requests...</div>
              ) : pendingQueue.filter((req) => req.booking_status === 'Pending').length === 0 ? (
                <div className="empty-state-notice">
                  No pending shipment requests.
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Booking ID</th>
                        <th>Shipper</th>
                        <th>Trade Lane</th>
                        <th>Cargo</th>
                        <th>Total Cost</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingQueue
                        .filter((req) => req.booking_status === 'Pending')
                        .map((req) => (
                          <tr key={req.booking_id}>
                            <td className="font-mono font-bold text-navy">{req.booking_id}</td>
                            <td>
                              <strong>{req.shipper_name || 'Shipper'}</strong>
                              <div className="text-muted text-xs">{req.user_email}</div>
                            </td>
                            <td>
                              <strong>{req.origin}</strong> → <strong>{req.destination}</strong>
                              <div className="text-muted text-xs">Transit: {req.transit_days} Days</div>
                            </td>
                            <td>
                              <div>{req.cargo_type}</div>
                              <div className="text-muted text-xs">{req.containers} TEU</div>
                            </td>
                            <td>
                              <strong className="text-navy">${Number(req.freight_usd || 0).toLocaleString()}</strong>
                            </td>
                            <td>
                              <div className="btn-group-row">
                                <button
                                  type="button"
                                  className="btn-success btn-xs"
                                  onClick={() => handleApprove(req.booking_id)}
                                  disabled={processingBookingId === req.booking_id}
                                >
                                  {processingBookingId === req.booking_id ? 'Approving...' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-danger btn-xs"
                                  onClick={() => handleReject(req)}
                                  disabled={processingBookingId === req.booking_id}
                                >
                                  {processingBookingId === req.booking_id ? 'Rejecting...' : 'Reject'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* =========================================================================
            SECTION 3.2: SHIPMENT REQUESTS MANAGEMENT
        ========================================================================= */}
        {activeTab === 'shipments' && (
          <div className="admin-section">
            <div className="section-header-block header-flex">
              <div>
                <h2>Shipment Management</h2>
                <p className="section-desc">
                  Manage all commercial bookings, verify route parameters, and track dispatch status.
                </p>
              </div>
              <div className="shipment-header-meta">
                <span className="shipment-count-pill">
                  {shipmentsLoading ? 'Loading...' : `${shipments.length} Shipment${shipments.length === 1 ? '' : 's'}`}
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-sm btn-with-icon"
                  onClick={() => loadShipments()}
                  disabled={shipmentsLoading}
                >
                  <RefreshCw size={14} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Organized 2-Row Filter & Search Toolbar */}
            <div className="shipment-toolbar-card">
              <div className="shipment-toolbar-top">
                <div className="shipment-search-input-wrap">
                  <Search size={16} className="shipment-search-icon" />
                  <input
                    type="text"
                    className="input-field shipment-search-input"
                    placeholder="Search Booking ID, Shipper, Port, or Route..."
                    value={shipmentSearch}
                    onChange={(e) => setShipmentSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadShipments()}
                  />
                </div>

                <div className="shipment-dispatch-select-wrap">
                  <label htmlFor="dispatch-stage-select" className="dispatch-select-label">
                    <Filter size={13} />
                    <span>Dispatch Stage</span>
                  </label>
                  <select
                    id="dispatch-stage-select"
                    className="input-field shipment-dispatch-select"
                    value={dispatchStatusFilter}
                    onChange={(e) => setDispatchStatusFilter(e.target.value)}
                  >
                    {DISPATCH_FILTER_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {status === 'All' ? 'All Dispatch Milestones' : status}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="shipment-toolbar-actions">
                  <button
                    type="button"
                    className="btn-primary btn-sm btn-nowrap"
                    onClick={() => loadShipments()}
                  >
                    Search
                  </button>
                  {(bookingStatusFilter !== 'All' || dispatchStatusFilter !== 'All' || shipmentSearch) && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm btn-with-icon btn-nowrap"
                      onClick={handleResetFilters}
                    >
                      <RotateCcw size={13} />
                      <span>Reset Filters</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="shipment-toolbar-bottom">
                <div className="shipment-status-group">
                  <span className="filter-row-label">Booking Status</span>
                  <div className="segmented-filter-track" role="group" aria-label="Filter by booking status">
                    {['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'].map((status) => (
                      <button
                        key={status}
                        type="button"
                        className={`segmented-filter-btn ${bookingStatusFilter === status ? 'active' : ''}`}
                        onClick={() => setBookingStatusFilter(status)}
                      >
                        <span className={`status-dot dot-${status.toLowerCase()}`} />
                        <span>{status}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <span className="shipment-sort-tag">Sorted: Latest first</span>
              </div>
            </div>

            {/* Shipments Table */}
            <div className="card-box table-card-box mt-3">
              {!shipmentsLoading && shipments.length > 0 && (
                <div className="shipment-table-summary-bar">
                  <span className="summary-bar-text">
                    Showing <strong>{shipments.length}</strong> record{shipments.length === 1 ? '' : 's'}
                    {bookingStatusFilter !== 'All' ? ` • Status: ${bookingStatusFilter}` : ''}
                    {dispatchStatusFilter !== 'All' ? ` • Milestone: ${dispatchStatusFilter}` : ''}
                  </span>
                  <span className="summary-bar-value">
                    Visible Freight Total:{' '}
                    <strong>
                      $
                      {shipments
                        .reduce((acc, item) => acc + Number(item.freight_usd || 0), 0)
                        .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </span>
                </div>
              )}

              {shipmentsLoading ? (
                <div className="loading-state">Loading shipments list...</div>
              ) : shipments.length === 0 ? (
                <div className="shipment-empty-state">
                  <div className="empty-state-icon-circle">
                    <PackageOpen size={24} />
                  </div>
                  <h4 className="empty-state-title">No shipments match the selected criteria</h4>
                  <p className="empty-state-desc">
                    {bookingStatusFilter !== 'All'
                      ? `There are currently no bookings under "${bookingStatusFilter}" status${dispatchStatusFilter !== 'All' ? ` at milestone "${dispatchStatusFilter}"` : ''}.`
                      : 'Try adjusting your search query or dispatch stage filter.'}
                  </p>
                  {(bookingStatusFilter !== 'All' || dispatchStatusFilter !== 'All' || shipmentSearch) && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={handleResetFilters}
                    >
                      Show All Shipments
                    </button>
                  )}
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="clean-table shipments-management-table">
                    <thead>
                      <tr>
                        <th className="col-booking-id">Booking ID</th>
                        <th className="col-shipper">Shipper</th>
                        <th className="col-lane">Trade Lane</th>
                        <th className="col-cargo">Cargo</th>
                        <th className="col-route">Route ID</th>
                        <th className="col-transit">Transit</th>
                        <th className="col-cost">Total Cost</th>
                        <th className="col-status">Booking Status</th>
                        <th className="col-status">Dispatch Status</th>
                        <th className="col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shipments.map((s) => {
                        const bStatus = (s.booking_status || '').trim();
                        const dStatus = (s.dispatch_status || '').trim();
                        const normDispatch = normalizeStatusName(dStatus, '', bStatus);
                        const isPending = bStatus === 'Pending';
                        const isApproved = bStatus === 'Approved';
                        const isRejected = bStatus === 'Rejected';
                        const isCancelled = bStatus === 'Cancelled' || dStatus.toLowerCase().includes('cancelled') || normDispatch.toLowerCase().includes('cancel');
                        const isDelivered = normDispatch === 'Shipment Released & Delivered' || normDispatch === 'Shipment Delivered to Final Destination' || dStatus === 'Delivered';

                        return (
                          <tr key={s.booking_id}>
                            <td className="col-booking-id">{s.booking_id}</td>
                            <td className="col-shipper">
                              <strong>{s.shipper_name || 'Shipper'}</strong>
                              <div className="text-muted text-xs">{s.user_email}</div>
                            </td>
                            <td className="col-lane">
                              <strong>{s.origin}</strong> → <strong>{s.destination}</strong>
                            </td>
                            <td className="col-cargo">
                              <div>{s.cargo_type}</div>
                              <div className="text-muted text-xs">
                                {s.containers} TEU{s.cargo_desc ? ` • ${s.cargo_desc}` : ''}
                              </div>
                            </td>
                            <td className="col-route font-mono text-xs">{s.route_id || 'R-DIR'}</td>
                            <td className="col-transit">{s.transit_days} Days</td>
                            <td className="col-cost"><strong className="text-navy">${Number(s.freight_usd || 0).toLocaleString()}</strong></td>
                            <td className="col-status">
                              <span className={`status-badge ${
                                isPending ? 'status-pending' :
                                isApproved ? 'status-approved' :
                                isCancelled ? 'status-cancelled' :
                                isRejected ? 'status-rejected' : 'status-info'
                              }`}>
                                {isCancelled ? 'CANCELLED' : bStatus || 'PENDING'}
                              </span>
                            </td>
                            <td className="col-status">
                              <span className={`status-badge ${
                                isCancelled ? 'status-cancelled' :
                                isDelivered ? 'status-approved' :
                                'status-dispatch'
                              }`}>
                                {isCancelled ? 'CANCELLED' : normDispatch || (isApproved ? 'Booking Confirmed' : 'Booking Request Submitted')}
                              </span>
                            </td>
                            <td className="col-actions">
                              <div className="btn-group-row">
                                {isPending && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-success btn-xs"
                                      onClick={() => handleApprove(s.booking_id)}
                                      disabled={processingBookingId === s.booking_id}
                                      title="Approve booking"
                                    >
                                      {processingBookingId === s.booking_id ? '...' : 'Approve'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-danger btn-xs"
                                      onClick={() => handleReject(s)}
                                      disabled={processingBookingId === s.booking_id}
                                      title="Reject booking"
                                    >
                                      {processingBookingId === s.booking_id ? '...' : 'Reject'}
                                    </button>
                                  </>
                                )}
                                {isApproved && !isDelivered && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-secondary btn-xs"
                                      onClick={() => handleOpenDispatchModal(s)}
                                      title="Advance to next sequential milestone"
                                    >
                                      Update Dispatch
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-outline-danger btn-xs"
                                      onClick={() => handleCancelShipment(s)}
                                      disabled={processingBookingId === s.booking_id}
                                      title="Cancel approved shipment"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                )}
                                {(isApproved || isDelivered) && (
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      setTrackingBookingId(s.booking_id);
                                      setTrackingModalOpen(true);
                                    }}
                                    title="View tracking timeline"
                                  >
                                    Timeline
                                  </button>
                                )}
                                {(isRejected || isCancelled) && (
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      setTrackingBookingId(s.booking_id);
                                      setTrackingModalOpen(true);
                                    }}
                                    title="View shipment details"
                                  >
                                    View Details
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
            </div>
          </div>
        )}

        {/* =========================================================================
            SECTION 3.3: ROUTE & PRICING MANAGEMENT
        ========================================================================= */}
        {activeTab === 'routes' && (
          <div className="admin-section">
            <div className="section-header-block">
              <div className="header-flex">
                <div>
                  <h2>Route & Pricing Management</h2>
                  <p className="section-desc">
                    Comprehensive dataset governance for active shipping corridors and commercial freight pricing parameters.
                  </p>
                </div>
              </div>
            </div>

            {/* Dataset Sub-Tab Switcher */}
            <div className="dataset-switcher-bar">
              <button
                type="button"
                className={`dataset-tab-btn ${routePricingSubTab === 'routes' ? 'active' : ''}`}
                onClick={() => setRoutePricingSubTab('routes')}
              >
                <Route size={16} />
                <span>Shipping Corridors</span>
                <span className="dataset-count-badge">{routesTotal || 0}</span>
              </button>
              <button
                type="button"
                className={`dataset-tab-btn ${routePricingSubTab === 'pricing' ? 'active' : ''}`}
                onClick={() => setRoutePricingSubTab('pricing')}
              >
                <Calculator size={16} />
                <span>Pricing Surcharges & Margins</span>
                <span className="dataset-count-badge">{pricingTotal || 0}</span>
              </button>
            </div>

            {/* SUB-TAB 1: ROUTES MANAGEMENT */}
            {routePricingSubTab === 'routes' && (
              <>
                <div className="card-box-header mb-3">
                  <div>
                    <h3 className="card-box-title">Shipping Routes Dataset</h3>
                    <p className="card-box-subtitle">Physical transit corridors, nautical distance, port transshipments, and base ocean freight.</p>
                  </div>
                  <button type="button" className="btn-primary" onClick={handleOpenAddRoute}>
                    + Add New Route
                  </button>
                </div>

                {/* Filter / Search Bar */}
                <div className="filter-bar-card">
                  <div className="filter-search-box">
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Search Port or Route ID..."
                      value={routeSearch}
                      onChange={(e) => {
                        setRouteSearch(e.target.value);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && loadRoutes(1, routeSearch, routeTypeFilter)}
                    />
                    <select
                      className="input-field"
                      value={routeTypeFilter}
                      onChange={(e) => {
                        setRouteTypeFilter(e.target.value);
                        loadRoutes(1, routeSearch, e.target.value);
                      }}
                    >
                      <option value="All">All Route Types</option>
                      <option value="Standard">Standard</option>
                      <option value="Alternative">Alternative</option>
                      <option value="Direct">Direct</option>
                    </select>
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => loadRoutes(1, routeSearch, routeTypeFilter)}
                    >
                      Filter
                    </button>
                    {(routeSearch || routeTypeFilter !== 'All') && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setRouteSearch('');
                          setRouteTypeFilter('All');
                          loadRoutes(1, '', 'All');
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Routes Table */}
                <div className="card-box mt-3">
                  {routesLoading ? (
                    <div className="loading-state">Loading active route dataset...</div>
                  ) : routes.length === 0 ? (
                    <div className="empty-state-notice">No routes found matching search query.</div>
                  ) : (
                    <>
                      <div className="table-responsive">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Route ID</th>
                              <th>Origin Port</th>
                              <th>Destination Port</th>
                              <th>Distance (NM)</th>
                              <th>Transit Days</th>
                              <th>Transshipments</th>
                              <th>Route Type</th>
                              <th>Base Freight (USD)</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {routes.map((r) => (
                              <tr key={r.route_id}>
                                <td className="font-mono font-bold text-navy">{r.route_id}</td>
                                <td><strong>{r.origin}</strong></td>
                                <td><strong>{r.destination}</strong></td>
                                <td>{Number(r.distance_nm).toLocaleString()} NM</td>
                                <td>{r.transit_days} Days</td>
                                <td>{r.transshipments}</td>
                                <td>
                                  <span className="route-type-tag">{r.route_type}</span>
                                </td>
                                <td><strong>${Number(r.base_freight_usd).toLocaleString()}</strong></td>
                                <td>
                                  <div className="btn-group-row">
                                    <button
                                      type="button"
                                      className="btn-secondary btn-xs"
                                      onClick={() => handleOpenEditRoute(r)}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-danger btn-xs"
                                      onClick={() => handleDeleteRoute(r.route_id)}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination */}
                      <div className="pagination-bar">
                        <span className="text-muted text-sm">
                          Showing page {routesPage} of {routesTotalPages} ({routesTotal} total routes)
                        </span>
                        <div className="pagination-buttons">
                          <button
                            type="button"
                            className="btn-secondary btn-xs"
                            disabled={routesPage <= 1}
                            onClick={() => {
                              const prev = Math.max(1, routesPage - 1);
                              loadRoutes(prev);
                            }}
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            className="btn-secondary btn-xs"
                            disabled={routesPage >= routesTotalPages}
                            onClick={() => {
                              const next = Math.min(routesTotalPages, routesPage + 1);
                              loadRoutes(next);
                            }}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {/* SUB-TAB 2: PRICING MANAGEMENT */}
            {routePricingSubTab === 'pricing' && (
              <>
                <div className="card-box-header mb-3">
                  <div>
                    <h3 className="card-box-title">Pricing Surcharges & Margins Dataset</h3>
                    <p className="card-box-subtitle">Bunker fuel surcharges, terminal port handling fees, corridor security risk surcharges, market demand factors, and target margin percentages.</p>
                  </div>
                  <button type="button" className="btn-primary" onClick={handleOpenAddPricing}>
                    + Add Pricing Record
                  </button>
                </div>

                {/* Filter / Search Bar */}
                <div className="filter-bar-card">
                  <div className="filter-search-box">
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Search Route ID (e.g. R001, R501)..."
                      value={pricingSearch}
                      onChange={(e) => {
                        setPricingSearch(e.target.value);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && loadPricing(1, pricingSearch)}
                    />
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => loadPricing(1, pricingSearch)}
                    >
                      Search
                    </button>
                    {pricingSearch && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          setPricingSearch('');
                          loadPricing(1, '');
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Pricing Table */}
                <div className="card-box mt-3">
                  {pricingLoading ? (
                    <div className="loading-state">Loading pricing dataset...</div>
                  ) : pricingList.length === 0 ? (
                    <div className="empty-state-notice">No pricing records found matching search query.</div>
                  ) : (
                    <>
                      <div className="table-responsive">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Route ID</th>
                              <th>Fuel Surcharge</th>
                              <th>Port Charges</th>
                              <th>Risk Surcharge</th>
                              <th>Demand Factor</th>
                              <th>Target Margin</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pricingList.map((p) => (
                              <tr key={p.route_id}>
                                <td className="font-mono font-bold text-navy">{p.route_id}</td>
                                <td><strong>${Number(p.fuel_surcharge_usd).toFixed(2)}</strong></td>
                                <td><strong>${Number(p.port_charge_usd).toFixed(2)}</strong></td>
                                <td><strong>${Number(p.risk_surcharge_usd).toFixed(2)}</strong></td>
                                <td>
                                  <span className="demand-factor-plain">
                                    {Number(p.demand_factor).toFixed(2)}x
                                  </span>
                                </td>
                                <td>
                                  <strong className="text-navy">{Number(p.target_margin_percent).toFixed(1)}%</strong>
                                </td>
                                <td>
                                  <div className="btn-group-row">
                                    <button
                                      type="button"
                                      className="btn-secondary btn-xs"
                                      onClick={() => handleOpenEditPricing(p)}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-danger btn-xs"
                                      onClick={() => handleDeletePricing(p.route_id)}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Pagination */}
                      <div className="pagination-bar">
                        <span className="text-muted text-sm">
                          Showing page {pricingPage} of {pricingTotalPages} ({pricingTotal} total pricing records)
                        </span>
                        <div className="pagination-buttons">
                          <button
                            type="button"
                            className="btn-secondary btn-xs"
                            disabled={pricingPage <= 1}
                            onClick={() => {
                              const prev = Math.max(1, pricingPage - 1);
                              loadPricing(prev);
                            }}
                          >
                            Previous
                          </button>
                          <button
                            type="button"
                            className="btn-secondary btn-xs"
                            disabled={pricingPage >= pricingTotalPages}
                            onClick={() => {
                              const next = Math.min(pricingTotalPages, pricingPage + 1);
                              loadPricing(next);
                            }}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* =========================================================================
            SECTION 3.4: REGISTERED SHIPPERS
        ========================================================================= */}
        {activeTab === 'shippers' && (
          <div className="admin-section">
            <div className="section-header-block">
              <h2>Registered Shippers & Users</h2>
              <p className="section-desc">Commercial customer accounts and authorization governance.</p>
            </div>

            <div className="card-box mt-3">
              {shippersLoading ? (
                <div className="loading-state">Loading registered accounts...</div>
              ) : shippers.length === 0 ? (
                <div className="empty-state-notice">No registered accounts found in database.</div>
              ) : (
                <div className="table-responsive">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>User ID</th>
                        <th>Full Name</th>
                        <th>Role</th>
                        <th>Email ID</th>
                        <th>Mobile Number</th>
                        <th>Registered Address / Port Facility</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shippers.map((u) => (
                        <tr key={u.id}>
                          <td className="font-mono text-muted">#{u.id}</td>
                          <td>
                            <strong>{u.full_name}</strong>
                            {u.company && <div className="text-muted text-xs">{u.company}</div>}
                          </td>
                          <td>
                            <span className={`status-badge ${u.role === 'admin' ? 'status-approved' : 'status-info'}`}>
                              {u.role.toUpperCase()}
                            </span>
                          </td>
                          <td>{u.email}</td>
                          <td>{u.phone || '—'}</td>
                          <td>{u.address || '—'}</td>
                          <td>
                            <span className={`status-badge ${u.status === 'Active' ? 'status-approved' : 'status-deactivated'}`}>
                              {u.status === 'Active' ? 'ACTIVE' : 'DEACTIVATED'}
                            </span>
                          </td>
                          <td>
                            {u.id !== currentAdmin?.id && u.role !== 'admin' ? (
                              <div className="btn-group-row">
                                <button
                                  type="button"
                                  className={u.status === 'Active' ? 'btn-secondary btn-xs' : 'btn-success btn-xs'}
                                  onClick={() => handleToggleShipperStatus(u.id, u.full_name, u.status)}
                                  title={u.status === 'Active' ? 'Deactivate user account' : 'Activate user account'}
                                >
                                  {u.status === 'Active' ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-danger btn-xs"
                                  onClick={() => handleDeleteShipper(u.id, u.full_name)}
                                  title="Permanently delete user account"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : (
                              <span className="text-muted text-xs">Current Session</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* =========================================================================
          MODAL: ADD / EDIT ROUTE
      ========================================================================= */}
      {showRouteModal && (
        <div className="modal-backdrop">
          <div className="modal-dialog">
            <div className="modal-header">
              <h3>{editingRouteId ? `Edit Route: ${editingRouteId}` : 'Add New Shipping Route'}</h3>
              <button type="button" className="modal-close-btn" onClick={() => setShowRouteModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveRoute} className="modal-body">
              {routeModalError && <div className="alert-banner alert-danger">{routeModalError}</div>}

              <div className="form-group">
                <label>Route ID *</label>
                <input
                  type="text"
                  className="input-field"
                  disabled={!!editingRouteId}
                  value={routeForm.route_id}
                  onChange={(e) => setRouteForm({ ...routeForm, route_id: e.target.value })}
                  required
                />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Origin Port *</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. Shanghai"
                    value={routeForm.origin}
                    onChange={(e) => setRouteForm({ ...routeForm, origin: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Destination Port *</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. Rotterdam"
                    value={routeForm.destination}
                    onChange={(e) => setRouteForm({ ...routeForm, destination: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Distance (NM) *</label>
                  <input
                    type="number"
                    min="1"
                    className="input-field"
                    placeholder="e.g. 2500"
                    value={routeForm.distance_nm}
                    onChange={(e) => setRouteForm({ ...routeForm, distance_nm: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Transit Days *</label>
                  <input
                    type="number"
                    min="1"
                    className="input-field"
                    placeholder="e.g. 10"
                    value={routeForm.transit_days}
                    onChange={(e) => setRouteForm({ ...routeForm, transit_days: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-row-3">
                <div className="form-group">
                  <label>Transshipments *</label>
                  <input
                    type="number"
                    min="0"
                    className="input-field"
                    placeholder="e.g. 0"
                    value={routeForm.transshipments}
                    onChange={(e) => setRouteForm({ ...routeForm, transshipments: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Route Type *</label>
                  <select
                    className="input-field"
                    value={routeForm.route_type}
                    onChange={(e) => setRouteForm({ ...routeForm, route_type: e.target.value })}
                  >
                    <option value="Standard">Standard</option>
                    <option value="Alternative">Alternative</option>
                    <option value="Direct">Direct</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Base Freight (USD) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    className="input-field"
                    placeholder="e.g. 1500.00"
                    value={routeForm.base_freight_usd}
                    onChange={(e) => setRouteForm({ ...routeForm, base_freight_usd: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowRouteModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={routeModalLoading}>
                  {routeModalLoading ? 'Saving...' : editingRouteId ? 'Update Route' : 'Save Route'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: ADD / EDIT PRICING RECORD (pricing.csv)
      ========================================================================= */}
      {showPricingModal && (
        <div className="modal-backdrop">
          <div className="modal-dialog">
            <div className="modal-header">
              <h3>{editingPricingId ? `Edit Pricing: ${editingPricingId}` : 'Add New Pricing Record'}</h3>
              <button type="button" className="modal-close-btn" onClick={() => setShowPricingModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSavePricing} className="modal-body">
              {pricingModalError && <div className="alert-banner alert-danger">{pricingModalError}</div>}

              <div className="form-group">
                <label>Route ID *</label>
                <input
                  type="text"
                  className="input-field font-mono"
                  placeholder="e.g. R501"
                  disabled={!!editingPricingId}
                  value={pricingForm.route_id}
                  onChange={(e) => setPricingForm({ ...pricingForm, route_id: e.target.value })}
                  required
                />
                {!editingPricingId && (
                  <span className="field-hint text-xs text-muted">Enter the matching Route ID (e.g. R501)</span>
                )}
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Fuel Surcharge (USD) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="input-field"
                    placeholder="e.g. 120.00"
                    value={pricingForm.fuel_surcharge_usd}
                    onChange={(e) => setPricingForm({ ...pricingForm, fuel_surcharge_usd: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Port Charges (USD) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="input-field"
                    placeholder="e.g. 90.00"
                    value={pricingForm.port_charge_usd}
                    onChange={(e) => setPricingForm({ ...pricingForm, port_charge_usd: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Risk Surcharge (USD) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="input-field"
                    placeholder="e.g. 60.00"
                    value={pricingForm.risk_surcharge_usd}
                    onChange={(e) => setPricingForm({ ...pricingForm, risk_surcharge_usd: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Demand Factor (Multiplier) *</label>
                  <input
                    type="number"
                    min="0.1"
                    max="5.0"
                    step="0.01"
                    className="input-field"
                    placeholder="e.g. 1.05"
                    value={pricingForm.demand_factor}
                    onChange={(e) => setPricingForm({ ...pricingForm, demand_factor: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Target Margin (%) *</label>
                <input
                  type="number"
                  min="0"
                  max="99.9"
                  step="0.1"
                  className="input-field"
                  placeholder="e.g. 8.6"
                  value={pricingForm.target_margin_percent}
                  onChange={(e) => setPricingForm({ ...pricingForm, target_margin_percent: e.target.value })}
                  required
                />
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowPricingModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={pricingModalLoading}>
                  {pricingModalLoading ? 'Saving...' : editingPricingId ? 'Update Pricing' : 'Save Pricing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: UPDATE DISPATCH STATUS (CLEAN, COMPACT & PROFESSIONAL)
      ========================================================================= */}
      {updatingShipment && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target.classList.contains('modal-backdrop')) setUpdatingShipment(null); }}>
          <div className="modal-dialog modal-dialog-compact">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Update Dispatch Status</h3>
                <div className="modal-subtitle">
                  Booking ID: <span className="font-mono font-bold text-navy">{updatingShipment.booking_id}</span>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setUpdatingShipment(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveDispatchStatus} className="modal-body">
              {statusUpdateError && <div className="alert-banner alert-danger">{statusUpdateError}</div>}

              {/* Compact Status Transition */}
              <div className="status-transition-box">
                <div className="status-transition-col">
                  <span className="status-transition-label">Current Status</span>
                  <span className="status-transition-pill current">
                    {normalizeStatusName(updatingShipment.dispatch_status, '', updatingShipment.booking_status) || 'Booking Confirmed'}
                  </span>
                </div>
                <div className="status-transition-arrow">→</div>
                <div className="status-transition-col">
                  <span className="status-transition-label">Next Status</span>
                  <span className="status-transition-pill next" title={newStatus}>
                    {newStatus}
                  </span>
                </div>
              </div>

              {/* Remarks (Optional) */}
              <div className="form-group mb-0">
                <label htmlFor="dispatch-remarks">Remarks (Optional)</label>
                <textarea
                  id="dispatch-remarks"
                  className="input-field dispatch-remarks-input"
                  rows={2}
                  placeholder="Add any relevant shipment update..."
                  value={updateRemarks}
                  onChange={(e) => setUpdateRemarks(e.target.value)}
                />
              </div>

              {/* Footer Buttons: Cancel & Confirm Update */}
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setUpdatingShipment(null)}
                  disabled={statusUpdateLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={statusUpdateLoading}
                >
                  {statusUpdateLoading ? 'Updating...' : `Confirm Update to ${newStatus}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tracking Timeline Modal */}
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

      {/* Mandatory Reason Cancellation Modal */}
      <CancelShipmentModal
        isOpen={Boolean(cancelTargetShipment)}
        mode="cancel"
        shipment={cancelTargetShipment}
        isAdmin={true}
        loading={cancelLoading}
        error={cancelError}
        onClose={() => {
          if (!cancelLoading) {
            setCancelTargetShipment(null);
            setCancelError('');
          }
        }}
        onConfirm={handleConfirmAdminCancel}
      />

      {/* Mandatory Reason Rejection Modal */}
      <CancelShipmentModal
        isOpen={Boolean(rejectTargetShipment)}
        mode="reject"
        shipment={rejectTargetShipment}
        isAdmin={true}
        loading={rejectLoading}
        error={rejectError}
        onClose={() => {
          if (!rejectLoading) {
            setRejectTargetShipment(null);
            setRejectError('');
          }
        }}
        onConfirm={handleConfirmAdminReject}
      />
    </div>
  );
}
