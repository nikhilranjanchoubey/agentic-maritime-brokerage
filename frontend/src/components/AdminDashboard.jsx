import React, { useState, useEffect } from 'react';
import {
  Route,
  Calculator,
  Search,
  RefreshCw,
  RotateCcw,
  PackageOpen,
  Filter,
  CloudRain,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchAdminStats,
  fetchAdminAnalytics,
  fetchAdminUsers,
  fetchAdminUserDetails,
  updateAdminUser,
  toggleAdminUserStatus,
  deleteAdminUser,
  fetchAdminInquiries,
  fetchAdminInquiryDetail,
  replyAdminInquiry,
  deleteAdminInquiry,
  fetchAdminRoutes,
  addAdminRoute,
  updateAdminRoute,
  deleteAdminRoute,
  fetchAdminPricing,
  addAdminPricing,
  updateAdminPricing,
  deleteAdminPricing,
  fetchAdminWeather,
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
import AdminShipmentBreakdownModal from './AdminShipmentBreakdownModal';
import AdminShipmentReviewModal from './AdminShipmentReviewModal';
import AdminDocumentVerificationTab from './AdminDocumentVerificationTab';
import { AdminWeatherDatasetTab } from './AdminWeatherCustomsTabs';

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
    if (tab !== 'shippers') {
      setSelectedUserDetailPage(null);
    }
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
  const [processingActionType, setProcessingActionType] = useState(null);

  // Shipment Requests State
  const [shipments, setShipments] = useState([]);
  const [shipmentsLoading, setShipmentsLoading] = useState(false);
  const [verificationBookingId, setVerificationBookingId] = useState('');
  const [verificationRefreshKey, setVerificationRefreshKey] = useState(0);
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

  // Route, Pricing & Weather Management Sub-Tab: 'routes' | 'pricing' | 'weather'
  const [routePricingSubTab, setRoutePricingSubTab] = useState('routes');
  const [weatherTotal, setWeatherTotal] = useState(0);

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
  const [selectedUserDetailPage, setSelectedUserDetailPage] = useState(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [userDetailError, setUserDetailError] = useState('');
  const [editingUser, setEditingUser] = useState(null);
  const [userEditForm, setUserEditForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    company: '',
    address: '',
    country: '',
    role: 'user',
    status: 'Active',
  });
  const [userModalLoading, setUserModalLoading] = useState(false);
  const [userModalError, setUserModalError] = useState('');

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
  const [breakdownBookingId, setBreakdownBookingId] = useState(null);
  const [reviewBookingId, setReviewBookingId] = useState(null);

  // Customer Support Inquiries State
  const [inquiries, setInquiries] = useState([]);
  const [openInquiriesCount, setOpenInquiriesCount] = useState(0);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [inquiryFilter, setInquiryFilter] = useState('All');
  const [inquiryDetailModal, setInquiryDetailModal] = useState(null);
  const [inquiryDetailLoading, setInquiryDetailLoading] = useState(false);
  const [inquiryReplyText, setInquiryReplyText] = useState('');
  const [inquiryReplySending, setInquiryReplySending] = useState(false);
  const [inquiryReplyError, setInquiryReplyError] = useState('');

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

  const loadInquiries = async (statusFilterVal = inquiryFilter) => {
    setInquiriesLoading(true);
    try {
      const data = await fetchAdminInquiries(statusFilterVal === 'All' ? '' : statusFilterVal);
      setInquiries(data?.inquiries || []);
      setOpenInquiriesCount(Number(data?.open_count || 0));
    } catch (err) {
      setActionError(err.message || 'Failed to load customer inquiries.');
    } finally {
      setInquiriesLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminInquiries('').then((d) => setOpenInquiriesCount(Number(d?.open_count || 0))).catch(() => {});
  }, []);

  useEffect(() => {
    if (activeTab === 'dashboard') {
      loadDashboardData();
    } else if (activeTab === 'shipments') {
      loadShipments();
    } else if (activeTab === 'routes') {
      loadRoutes();
      loadPricing();
      fetchAdminWeather({ page: 1, limit: 1 }).then((d) => setWeatherTotal(d.total_records || 0)).catch(() => {});
    } else if (activeTab === 'shippers') {
      loadShippers();
    } else if (activeTab === 'inquiries') {
      loadInquiries(inquiryFilter);
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'routes') {
      if (routePricingSubTab === 'routes') {
        loadRoutes();
      } else if (routePricingSubTab === 'pricing') {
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
    setProcessingActionType('approve');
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
      setVerificationRefreshKey((k) => k + 1);
    } catch (err) {
      setActionError(err.message || 'Failed to approve booking.');
    } finally {
      setProcessingBookingId(null);
      setProcessingActionType(null);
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
    setProcessingActionType('reject');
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
      setVerificationRefreshKey((k) => k + 1);
    } catch (err) {
      setRejectError(err.message || 'Failed to reject booking.');
      setActionError(err.message || 'Failed to reject booking.');
    } finally {
      setRejectLoading(false);
      setProcessingBookingId(null);
      setProcessingActionType(null);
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
    setProcessingActionType('cancel');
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
      setProcessingActionType(null);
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

  // View / Edit Registered User Handlers
  const loadSelectedUserDetail = async (userId) => {
    setUserDetailLoading(true);
    setUserDetailError('');
    try {
      const detail = await fetchAdminUserDetails(userId);
      setSelectedUserDetailPage(detail);
    } catch (err) {
      setUserDetailError(err.message || 'Failed to load full customer details.');
    } finally {
      setUserDetailLoading(false);
    }
  };

  const handleOpenViewUser = (u) => {
    if (!u || u.role === 'admin' || u.id === currentAdmin?.id) return;
    setSelectedUserDetailPage({ user: u, quotations: [], bookings: [], inquiries: [], summary: null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    loadSelectedUserDetail(u.id);
  };

  const handleOpenEditUser = (u) => {
    if (!u || u.role === 'admin' || u.id === currentAdmin?.id) return;
    setUserModalError('');
    setUserEditForm({
      full_name: u.full_name || '',
      email: u.email || '',
      phone: u.phone || '',
      company: u.company || '',
      address: u.address || '',
      country: u.country || '',
      role: u.role || 'user',
      status: u.status || 'Active',
    });
    setEditingUser(u);
  };

  const handleSaveAdminUser = async (e) => {
    e.preventDefault();
    if (!editingUser || userModalLoading) return;
    setUserModalError('');

    const cleanName = userEditForm.full_name.trim();
    const cleanEmail = userEditForm.email.trim();
    const cleanPhone = userEditForm.phone.trim();

    if (!cleanName || cleanName.length < 2) {
      setUserModalError('Full Name is required (minimum 2 characters).');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setUserModalError('Please enter a valid Email ID.');
      return;
    }
    if (cleanPhone && !/^\d{10}$/.test(cleanPhone)) {
      setUserModalError('Mobile Number must be 10 digits (or leave blank).');
      return;
    }

    setUserModalLoading(true);
    try {
      const savedUserId = editingUser.id;
      const res = await updateAdminUser(savedUserId, {
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        company: userEditForm.company.trim(),
        address: userEditForm.address.trim(),
        country: userEditForm.country.trim(),
        role: userEditForm.role,
        status: userEditForm.status,
      });
      setShipperSuccess(res.message || `Personal details for "${cleanName}" (#${savedUserId}) updated successfully.`);
      setEditingUser(null);
      loadShippers();
      if (selectedUserDetailPage?.user?.id === savedUserId) {
        loadSelectedUserDetail(savedUserId);
      }
    } catch (err) {
      setUserModalError(err.message || 'Failed to update personal details.');
    } finally {
      setUserModalLoading(false);
    }
  };

  // Open & Reply to Customer Support Inquiry
  const handleOpenInquiryDetail = async (ticketRef) => {
    setInquiryReplyError('');
    setInquiryReplyText('');
    setInquiryDetailLoading(true);
    setInquiryDetailModal({ inquiry: { ticket_ref: ticketRef }, user_profile: null, quotations: [] });
    try {
      const detail = await fetchAdminInquiryDetail(ticketRef);
      setInquiryDetailModal(detail);
      setInquiryReplyText(detail?.inquiry?.admin_reply || '');
    } catch (err) {
      setInquiryReplyError(err.message || 'Failed to load inquiry details.');
    } finally {
      setInquiryDetailLoading(false);
    }
  };

  const handleSendInquiryReply = async (e) => {
    e.preventDefault();
    if (!inquiryDetailModal?.inquiry?.ticket_ref || inquiryReplySending) return;
    setInquiryReplyError('');
    const cleanReply = inquiryReplyText.trim();
    if (cleanReply.length < 2) {
      setInquiryReplyError('Please enter a reply message (at least 2 characters).');
      return;
    }
    setInquiryReplySending(true);
    try {
      const res = await replyAdminInquiry(inquiryDetailModal.inquiry.ticket_ref, cleanReply);
      setActionMessage(res.message || `Reply sent for ${inquiryDetailModal.inquiry.ticket_ref}.`);
      setInquiryDetailModal(null);
      setInquiryReplyText('');
      loadInquiries(inquiryFilter);
    } catch (err) {
      setInquiryReplyError(err.message || 'Failed to send reply.');
    } finally {
      setInquiryReplySending(false);
    }
  };

  const handleDeleteInquiry = async (ticketRef) => {
    if (!ticketRef) return;
    if (!window.confirm(`Permanently remove inquiry ${ticketRef} from Customer Support Inquiries?`)) {
      return;
    }
    try {
      const res = await deleteAdminInquiry(ticketRef);
      setActionMessage(res.message || `Inquiry ${ticketRef} removed.`);
      if (inquiryDetailModal?.inquiry?.ticket_ref === ticketRef) {
        setInquiryDetailModal(null);
      }
      loadInquiries(inquiryFilter);
    } catch (err) {
      setActionMessage(err.message || 'Failed to delete inquiry.');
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
            <span className="admin-brand-subtitle">Admin Portal</span>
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
            className={`admin-nav-btn ${activeTab === 'verifications' ? 'active' : ''}`}
            onClick={() => setActiveTab('verifications')}
          >
            Document Verification
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'routes' ? 'active' : ''}`}
            onClick={() => setActiveTab('routes')}
          >
            Data Management
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'shippers' ? 'active' : ''}`}
            onClick={() => setActiveTab('shippers')}
          >
            Registered Users
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'inquiries' ? 'active' : ''}`}
            onClick={() => setActiveTab('inquiries')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <span>Inquiries</span>
            {openInquiriesCount > 0 && (
              <span className="nav-unread-badge">{openInquiriesCount > 99 ? '99+' : openInquiriesCount}</span>
            )}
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
                title="Open Data Management"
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
                title="Open Registered Users"
              >
                <div className="stat-card-top">
                  <span className="stat-title">Registered Users</span>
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
              ) : pendingQueue.filter((req) => req.booking_status === 'Pending' || req.booking_status === 'Revision Proposed').length === 0 ? (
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
                        <th>Cargo &amp; Risk</th>
                        <th>Total Cost</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingQueue
                        .filter((req) => req.booking_status === 'Pending' || req.booking_status === 'Revision Proposed')
                        .map((req) => {
                          const isRev = req.booking_status === 'Revision Proposed';
                          const isHighWeather = String(req.weather_risk || '').toUpperCase() === 'HIGH';
                          return (
                          <tr key={req.booking_id}>
                            <td>
                              <span className="font-mono font-bold text-navy">{req.booking_id}</span>
                              {isRev && <div className="text-xs" style={{ color: '#B45309', fontWeight: 600 }}>Awaiting Customer Review</div>}
                              {req.user_review_status === 'Accepted by Customer' && (
                                <div className="text-xs" style={{ color: '#15803D', fontWeight: 600 }}>Customer Accepted Revision</div>
                              )}
                            </td>
                            <td>
                              <strong>{req.shipper_name || 'Shipper'}</strong>
                              <div className="text-muted text-xs">{req.user_email}</div>
                            </td>
                            <td>
                              <strong>{req.origin}</strong> → <strong>{req.destination}</strong>
                              <div className="text-muted text-xs">{req.route_id} • Transit: {req.transit_days} Days</div>
                            </td>
                            <td>
                              <div>{req.cargo_type} ({req.containers} TEU)</div>
                              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '3px' }}>
                                {isHighWeather && <span className="intel-badge intel-badge-danger">HIGH WEATHER RISK</span>}
                                {req.hs_code && <span className="text-muted text-xs font-mono">HS {req.hs_code}</span>}
                              </div>
                            </td>
                            <td>
                              <strong className="text-navy">${Number(req.freight_usd || 0).toLocaleString()}</strong>
                              {req.profit_usd !== null && req.profit_usd !== undefined && (
                                <div className="text-xs" style={{ color: '#15803D', fontWeight: 600 }}>
                                  Profit: ${Number(req.profit_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              )}
                            </td>
                            <td>
                              <div className="btn-group-row">
                                <button
                                  type="button"
                                  className="btn-primary btn-xs"
                                  onClick={() => setReviewBookingId(req.booking_id)}
                                  title="Modify route, adjust final price/profit, or re-route high weather risk"
                                >
                                  Review &amp; Edit
                                </button>
                                {Boolean(req.uses_pdf_verification) && String(req.document_verification_status || '').toUpperCase() !== 'DOCUMENTS_APPROVED' && (
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      setVerificationBookingId(req.booking_id);
                                      setActiveTab('verifications');
                                    }}
                                    title="Open uploaded shipment PDFs & verification dossier"
                                  >
                                    Verify Docs
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-outline btn-xs"
                                  onClick={() => setBreakdownBookingId(req.booking_id)}
                                  title="View full pricing, weather & customs breakdown"
                                >
                                  Breakdown
                                </button>
                                <button
                                  type="button"
                                  className="btn-success btn-xs"
                                  onClick={() => handleApprove(req.booking_id)}
                                  disabled={processingBookingId === req.booking_id}
                                >
                                  {processingBookingId === req.booking_id && processingActionType === 'approve' ? 'Approving...' : 'Approve'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-danger btn-xs"
                                  onClick={() => handleReject(req)}
                                  disabled={processingBookingId === req.booking_id}
                                >
                                  {processingBookingId === req.booking_id && processingActionType === 'reject' ? 'Rejecting...' : 'Reject'}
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
                    {['All', 'Pending', 'Revision Proposed', 'Approved', 'Rejected', 'Cancelled'].map((status) => (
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
                        <th className="col-shipper">Customer</th>
                        <th className="col-lane">Trade Lane</th>
                        <th className="col-cargo">Cargo</th>
                        <th className="col-cost">Total Cost</th>
                        <th className="col-status">Status</th>
                        <th className="col-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shipments.map((s) => {
                        const bStatus = (s.booking_status || '').trim();
                        const dStatus = (s.dispatch_status || '').trim();
                        const normDispatch = normalizeStatusName(dStatus, '', bStatus);
                        const isPending = bStatus === 'Pending';
                        const isRevisionProposed = bStatus === 'Revision Proposed';
                        const isApproved = bStatus === 'Approved';
                        const isRejected = bStatus === 'Rejected';
                        const isCancelled = bStatus === 'Cancelled' || dStatus.toLowerCase().includes('cancelled') || normDispatch.toLowerCase().includes('cancel');
                        const isDelivered = normDispatch === 'Shipment Released & Delivered' || normDispatch === 'Shipment Delivered to Final Destination' || dStatus === 'Delivered';
                        const docStatusNorm = String(s.document_verification_status || '').toUpperCase();
                        const needsDocReview = Boolean(s.uses_pdf_verification) && !isCancelled && !isRejected && docStatusNorm !== 'DOCUMENTS_APPROVED';

                        return (
                          <tr key={s.booking_id}>
                            <td className="col-booking-id">
                              <div>{s.booking_id}</div>
                              {s.pickup_date && (
                                <div className="text-muted text-xs" style={{ fontFamily: 'inherit', fontWeight: 500 }}>
                                  Pickup: {s.pickup_date}
                                </div>
                              )}
                            </td>
                            <td className="col-shipper">
                              <strong>{s.shipper_name || 'Customer'}</strong>
                              <div className="text-muted text-xs">{s.user_email}</div>
                            </td>
                            <td className="col-lane">
                              <div><strong>{s.origin}</strong> → <strong>{s.destination}</strong></div>
                              <div className="text-muted text-xs">
                                <span className="font-mono">{s.route_id || 'R-DIR'}</span> • {s.transit_days} Days
                                {String(s.weather_risk || '').toUpperCase() === 'HIGH' && (
                                  <span className="intel-badge intel-badge-danger" style={{ marginLeft: '6px', fontSize: '10px', padding: '1px 5px' }}>HIGH RISK</span>
                                )}
                              </div>
                            </td>
                            <td className="col-cargo">
                              <div>{s.containers} TEU • {s.cargo_type}</div>
                              {s.cargo_desc && <div className="text-muted text-xs">{s.cargo_desc}</div>}
                            </td>
                            <td className="col-cost">
                              <strong className="text-navy">
                                ${Number(s.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </strong>
                              {s.profit_usd !== null && s.profit_usd !== undefined && (
                                <div className="text-xs" style={{ color: '#15803D', fontWeight: 600 }}>
                                  Profit: ${Number(s.profit_usd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              )}
                            </td>
                            <td className="col-status">
                              <div className="sm-status-stack">
                                <span className={`status-badge ${
                                  isRevisionProposed ? 'status-warning' :
                                  isPending ? 'status-pending' :
                                  isApproved ? 'status-approved' :
                                  isCancelled ? 'status-cancelled' :
                                  isRejected ? 'status-rejected' : 'status-info'
                                }`}>
                                  {isCancelled ? 'CANCELLED' : bStatus || 'PENDING'}
                                </span>
                                {!isCancelled && !isRejected && (
                                  <div className="text-muted text-xs" style={{ marginTop: '3px', lineHeight: 1.25 }}>
                                    {normDispatch || (isApproved ? 'Booking Confirmed' : 'Booking Request Submitted')}
                                  </div>
                                )}
                                {Boolean(s.uses_pdf_verification) && !isCancelled && !isRejected && docStatusNorm === 'DOCUMENTS_APPROVED' && (
                                  <div className="text-xs" style={{ color: '#15803D', fontWeight: 600, marginTop: '2px' }}>
                                    Docs Verified
                                  </div>
                                )}
                                {Boolean(s.uses_pdf_verification) && isDelivered && Number(s.delivery_rating || 0) > 0 && (
                                  <div className="admin-rated-chip" title={s.delivery_review || 'Customer delivery feedback'}>
                                    ★ {s.delivery_rating}/5 Customer Rated
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="col-actions">
                              <div className="btn-group-row">
                                {(isPending || isRevisionProposed) && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn-primary btn-xs"
                                      onClick={() => setReviewBookingId(s.booking_id)}
                                      title="Modify route, adjust final price/profit, or re-route high weather risk"
                                    >
                                      Review &amp; Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-success btn-xs"
                                      onClick={() => handleApprove(s.booking_id)}
                                      disabled={processingBookingId === s.booking_id}
                                      title="Approve booking"
                                    >
                                      {processingBookingId === s.booking_id && processingActionType === 'approve' ? 'Approving...' : 'Approve'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-danger btn-xs"
                                      onClick={() => handleReject(s)}
                                      disabled={processingBookingId === s.booking_id}
                                      title="Reject booking"
                                    >
                                      {processingBookingId === s.booking_id && processingActionType === 'reject' ? 'Rejecting...' : 'Reject'}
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
                                      {processingBookingId === s.booking_id && processingActionType === 'cancel' ? 'Cancelling...' : 'Cancel'}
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
                                {needsDocReview && (
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      setVerificationBookingId(s.booking_id);
                                      setActiveTab('verifications');
                                    }}
                                    title="Verify uploaded shipment documents"
                                  >
                                    Verify Docs
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-outline btn-xs"
                                  onClick={() => setBreakdownBookingId(s.booking_id)}
                                  title="View pricing, profit economics & weather breakdown"
                                >
                                  Breakdown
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
                  <h2>Data Management</h2>
                  <p className="section-desc">
                    Comprehensive dataset governance for shipping corridors (routes.csv), pricing margins (pricing.csv), and marine weather (weather.csv).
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
              <button
                type="button"
                className={`dataset-tab-btn ${routePricingSubTab === 'weather' ? 'active' : ''}`}
                onClick={() => setRoutePricingSubTab('weather')}
              >
                <CloudRain size={16} />
                <span>Weather Dataset (weather.csv)</span>
                <span className="dataset-count-badge">{weatherTotal || 0}</span>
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

            {/* SUB-TAB 3: WEATHER CSV MANAGEMENT */}
            {routePricingSubTab === 'weather' && (
              <AdminWeatherDatasetTab onCountChange={setWeatherTotal} />
            )}
          </div>
        )}

        {/* =========================================================================
            SECTION 3.4: REGISTERED USERS (TABLE OR FULL CUSTOMER DETAIL PAGE)
        ========================================================================= */}
        {activeTab === 'shippers' && !selectedUserDetailPage && (
          <div className="admin-section">
            <div className="section-header-block">
              <h2>Registered Users</h2>
              <p className="section-desc">Commercial customer accounts and authorization governance.</p>
            </div>

            {shipperSuccess && <div className="alert-banner alert-success mt-3">{shipperSuccess}</div>}
            {shipperError && <div className="alert-banner alert-danger mt-3">{shipperError}</div>}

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
                            <div className="btn-group-row">
                              {u.id !== currentAdmin?.id && u.role !== 'admin' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => handleOpenViewUser(u)}
                                    title="View customer profile, quotations and shipment tracking"
                                  >
                                    View
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() => handleOpenEditUser(u)}
                                    title="Edit personal details"
                                  >
                                    Edit
                                  </button>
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
                                </>
                              ) : (
                                <span className="text-muted text-xs">
                                  {u.id === currentAdmin?.id ? 'Current Session' : 'Administrator'}
                                </span>
                              )}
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

        {activeTab === 'shippers' && selectedUserDetailPage && (() => {
          const profile = selectedUserDetailPage.user || {};
          const userQuotes = selectedUserDetailPage.quotations || [];
          const userBookings = selectedUserDetailPage.bookings || [];
          const userInquiries = selectedUserDetailPage.inquiries || [];
          const summary = selectedUserDetailPage.summary || {};
          const formatTs = (ts) => {
            if (!ts) return '—';
            const d = new Date(String(ts).endsWith('Z') || String(ts).includes('+') ? ts : `${ts}Z`);
            return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleString();
          };
          return (
            <div className="admin-section">
              <div className="card-box-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setSelectedUserDetailPage(null)}
                  >
                    ← Back to Registered Users
                  </button>
                  <div>
                    <h2 style={{ margin: 0 }}>
                      {profile.full_name || 'Customer'} <span className="font-mono text-muted" style={{ fontSize: '15px' }}>#{profile.id}</span>
                    </h2>
                    <p className="section-desc" style={{ margin: '2px 0 0' }}>
                      {profile.email} {profile.company ? `• ${profile.company}` : ''}
                    </p>
                  </div>
                </div>
                <div className="btn-group-row">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={userDetailLoading}
                    onClick={() => loadSelectedUserDetail(profile.id)}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => handleOpenEditUser(profile)}
                  >
                    Edit Personal Details
                  </button>
                </div>
              </div>

              {shipperSuccess && <div className="alert-banner alert-success mt-3">{shipperSuccess}</div>}
              {userDetailError && <div className="alert-banner alert-danger mt-3">{userDetailError}</div>}

              {userDetailLoading && !selectedUserDetailPage.summary ? (
                <div className="card-box mt-3">
                  <div className="loading-state">Loading complete customer profile, quotations, and tracking history...</div>
                </div>
              ) : (
                <>
                  {/* Summary Metrics */}
                  <div className="admin-breakdown-summary-strip mt-3">
                    <div>
                      <span className="abs-label">Total Bookings</span>
                      <strong>{summary.total_bookings ?? userBookings.length}</strong>
                    </div>
                    <div>
                      <span className="abs-label">Approved / Active</span>
                      <strong className="text-navy">{summary.approved_bookings ?? 0}</strong>
                    </div>
                    <div>
                      <span className="abs-label">Pending Review</span>
                      <strong>{summary.pending_bookings ?? 0}</strong>
                    </div>
                    <div>
                      <span className="abs-label">Saved Quotations</span>
                      <strong>{summary.total_quotations ?? userQuotes.length}</strong>
                    </div>
                    <div>
                      <span className="abs-label">Booked Freight Total</span>
                      <strong>${Number(summary.total_freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div>
                      <span className="abs-label">Support Inquiries</span>
                      <strong>{summary.total_inquiries ?? userInquiries.length}</strong>
                    </div>
                  </div>

                  {/* 1. Personal & Account Details */}
                  <div className="card-box mt-3">
                    <div className="card-box-header" style={{ marginBottom: '12px' }}>
                      <div>
                        <h3 className="card-box-title">Personal Details</h3>
                        <p className="card-box-subtitle">Registered customer profile and contact information</p>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <span className="status-badge status-info">{(profile.role || 'user').toUpperCase()}</span>
                        <span className={`status-badge ${profile.status === 'Active' ? 'status-approved' : 'status-deactivated'}`}>
                          {profile.status === 'Active' ? 'ACTIVE' : 'DEACTIVATED'}
                        </span>
                      </div>
                    </div>
                    <div className="admin-breakdown-summary-strip">
                      <div>
                        <span className="abs-label">Full Name</span>
                        <strong>{profile.full_name || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Email ID</span>
                        <strong>{profile.email || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Mobile Number</span>
                        <strong>{profile.phone || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Company / Organization</span>
                        <strong>{profile.company || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Registered Address / Port Facility</span>
                        <strong>{profile.address || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Country</span>
                        <strong>{profile.country || '—'}</strong>
                      </div>
                      <div>
                        <span className="abs-label">Member Since</span>
                        <span className="text-xs">{formatTs(profile.created_at)}</span>
                      </div>
                      <div>
                        <span className="abs-label">Last Login</span>
                        <span className="text-xs">{formatTs(profile.last_login)}</span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Quotations History */}
                  <div className="card-box mt-3">
                    <div className="card-box-header" style={{ marginBottom: '12px' }}>
                      <div>
                        <h3 className="card-box-title">Saved Quotations ({userQuotes.length})</h3>
                        <p className="card-box-subtitle">All freight rate quotations generated by this customer</p>
                      </div>
                    </div>
                    {userQuotes.length === 0 ? (
                      <div className="empty-state-notice" style={{ padding: '14px' }}>No saved quotations recorded for this user.</div>
                    ) : (
                      <div className="table-responsive">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Quotation Ref</th>
                              <th>Date</th>
                              <th>Corridor &amp; Route</th>
                              <th>Cargo &amp; Volume</th>
                              <th>Customs &amp; Weather</th>
                              <th>Total Quote</th>
                              <th>Booking Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {userQuotes.map((q) => (
                              <tr key={q.id || q.quotation_ref}>
                                <td className="font-mono"><strong>{q.quotation_ref}</strong></td>
                                <td className="text-xs text-muted">{formatTs(q.created_at)}</td>
                                <td>
                                  <strong>{q.origin} → {q.destination}</strong>
                                  <div className="text-xs text-muted">
                                    {q.route_id} • {q.route_type || 'Direct'} • {q.transit_days}d / {Number(q.distance_nm || 0).toLocaleString()} NM
                                  </div>
                                </td>
                                <td>
                                  <strong>{q.containers} TEU</strong> • {q.cargo_type}
                                </td>
                                <td className="text-xs">
                                  <div>{q.hs_code ? `HS ${q.hs_code} • ` : ''}{q.incoterm || 'CIF'}</div>
                                  <div className="text-muted">Weather: {q.weather_risk || 'LOW'}</div>
                                </td>
                                <td>
                                  <strong>${Number(q.total_quotation_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                  <div className="text-xs text-muted">${Number(q.price_per_container_usd || 0).toFixed(2)}/TEU</div>
                                </td>
                                <td>
                                  {q.approved_booking_id ? (
                                    <span className="status-badge status-approved">Booked ({q.approved_booking_id})</span>
                                  ) : (
                                    <span className="status-badge status-info">View Only</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* 3. Shipment Bookings & Tracking Details */}
                  <div className="card-box mt-3">
                    <div className="card-box-header" style={{ marginBottom: '12px' }}>
                      <div>
                        <h3 className="card-box-title">Shipments &amp; Tracking History ({userBookings.length})</h3>
                        <p className="card-box-subtitle">Complete booking records, route economics, and live milestone timeline events</p>
                      </div>
                    </div>
                    {userBookings.length === 0 ? (
                      <div className="empty-state-notice" style={{ padding: '14px' }}>No shipment bookings found for this user.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        {userBookings.map((b) => {
                          const history = b.tracking_history || [];
                          const rawBStatus = (b.booking_status || 'Pending').trim();
                          const bStatus = rawBStatus.toUpperCase();
                          const dStatus = (b.dispatch_status || '').trim();
                          const normDispatch = normalizeStatusName(dStatus, '', rawBStatus);
                          const isPending = rawBStatus === 'Pending';
                          const isRevisionProposed = rawBStatus === 'Revision Proposed';
                          const isApproved = rawBStatus === 'Approved';
                          const isRejected = rawBStatus === 'Rejected';
                          const isCancelled =
                            rawBStatus === 'Cancelled' ||
                            dStatus.toLowerCase().includes('cancelled') ||
                            normDispatch.toLowerCase().includes('cancel');
                          const isDelivered =
                            normDispatch === 'Shipment Released & Delivered' ||
                            normDispatch === 'Shipment Delivered to Final Destination' ||
                            dStatus === 'Delivered';
                          const bookingBadgeCls = isRevisionProposed
                            ? 'status-warning'
                            : isPending
                            ? 'status-pending'
                            : isApproved
                            ? 'status-approved'
                            : isCancelled
                            ? 'status-cancelled'
                            : isRejected
                            ? 'status-rejected'
                            : 'status-info';
                          const dispatchBadgeCls = isCancelled
                            ? 'status-cancelled'
                            : isDelivered
                            ? 'status-approved'
                            : 'status-dispatch';
                          return (
                            <div
                              key={b.booking_id}
                              style={{
                                border: '1px solid #DCE4EC',
                                borderRadius: '10px',
                                padding: '14px 16px',
                                backgroundColor: '#FAFBFD',
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <strong className="font-mono" style={{ fontSize: '14px', color: '#0A2540' }}>{b.booking_id}</strong>
                                    <span className={`status-badge ${bookingBadgeCls}`}>{isCancelled ? 'CANCELLED' : bStatus}</span>
                                    <span className={`status-badge ${dispatchBadgeCls}`}>
                                      {b.cancellation_label || normDispatch || (isApproved ? 'Booking Confirmed' : 'Booking Request Submitted')}
                                    </span>
                                    {Boolean(b.uses_pdf_verification) && isDelivered && Number(b.delivery_rating || 0) > 0 && (
                                      <span className="admin-rated-chip" title={b.delivery_review || 'Customer delivery feedback'}>
                                        ★ {b.delivery_rating}/5 Customer Rated
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ marginTop: '4px', fontSize: '14px', fontWeight: 700, color: '#1E293B' }}>
                                    {b.origin} → {b.destination}{' '}
                                    <span className="text-xs text-muted" style={{ fontWeight: 500 }}>
                                      • Route {b.route_id} • {b.transit_days} Days • {Number(b.distance_nm || 0).toLocaleString()} NM
                                      {b.intermediate_port ? ` • Via ${b.intermediate_port}` : ' • Direct'}
                                    </span>
                                  </div>
                                </div>

                                <div className="btn-group-row">
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => {
                                      setTrackingBookingId(b.booking_id);
                                      setTrackingModalOpen(true);
                                    }}
                                  >
                                    Track Timeline
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => setBreakdownBookingId(b.booking_id)}
                                  >
                                    View Breakdown
                                  </button>
                                  {(b.booking_status === 'Pending' || b.booking_status === 'Revision Proposed') && (
                                    <button
                                      type="button"
                                      className="btn-primary btn-xs"
                                      onClick={() => setReviewBookingId(b.booking_id)}
                                    >
                                      Review &amp; Edit Quote
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="admin-breakdown-summary-strip" style={{ backgroundColor: '#FFFFFF', marginBottom: '10px' }}>
                                <div>
                                  <span className="abs-label">Cargo &amp; Volume</span>
                                  <strong>{b.containers} TEU • {b.cargo_type}</strong>
                                  <span className="text-xs text-muted">{b.cargo_desc || '—'}</span>
                                </div>
                                <div>
                                  <span className="abs-label">Customs &amp; Terms</span>
                                  <strong>{b.incoterm || 'CIF'} • HS {b.hs_code || '—'}</strong>
                                  <span className="text-xs text-muted">Invoice: {b.invoice_number || '—'}</span>
                                </div>
                                <div>
                                  <span className="abs-label">Pickup &amp; Delivery</span>
                                  <strong style={{ fontSize: '12px' }}>{b.pickup_address || '—'} → {b.delivery_address || '—'}</strong>
                                  <span className="text-xs text-muted">Pickup Date: {b.pickup_date || '—'}</span>
                                </div>
                                <div>
                                  <span className="abs-label">Total Freight</span>
                                  <strong className="text-navy">
                                    ${Number(b.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </strong>
                                  <span className="text-xs text-muted">
                                    Milestones: {b.completed_milestones ?? 0}/{b.total_milestones ?? 0}
                                  </span>
                                </div>
                              </div>

                              <div>
                                <div className="abs-label" style={{ marginBottom: '6px' }}>
                                  Tracking Timeline Events ({history.length})
                                </div>
                                {history.length === 0 ? (
                                  <div className="text-xs text-muted">No tracking milestones recorded yet.</div>
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    {history.map((evt, idx) => (
                                      <div
                                        key={evt.id || `${b.booking_id}-evt-${idx}`}
                                        style={{
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          gap: '12px',
                                          fontSize: '12.5px',
                                          padding: '6px 10px',
                                          backgroundColor: '#FFFFFF',
                                          borderRadius: '6px',
                                          border: '1px solid #E2E8F0',
                                        }}
                                      >
                                        <div>
                                          <strong style={{ color: '#0A2540' }}>{evt.status}</strong>
                                          {evt.remarks && <span className="text-muted"> — {evt.remarks}</span>}
                                          {evt.updated_by && (
                                            <span className="text-xs text-muted"> ({evt.updated_by})</span>
                                          )}
                                        </div>
                                        <span className="text-xs text-muted" style={{ whiteSpace: 'nowrap' }}>
                                          {formatTs(evt.timestamp)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 4. Support Inquiries */}
                  {userInquiries.length > 0 && (
                    <div className="card-box mt-3">
                      <div className="card-box-header" style={{ marginBottom: '12px' }}>
                        <div>
                          <h3 className="card-box-title">Support Inquiries ({userInquiries.length})</h3>
                          <p className="card-box-subtitle">Messages submitted through Contact Us</p>
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {userInquiries.map((inq) => (
                          <div key={inq.ticket_ref} className="admin-inquiry-box">
                            <div className="aib-header">
                              <div>
                                <strong className="font-mono" style={{ marginRight: '8px' }}>{inq.ticket_ref}</strong>
                                <span className="status-badge status-info">{inq.subject}</span>
                                <span
                                  className={`status-badge ${String(inq.status || '').toLowerCase() === 'replied' ? 'status-approved' : 'status-pending'}`}
                                  style={{ marginLeft: '8px' }}
                                >
                                  {String(inq.status || 'Open').toUpperCase()}
                                </span>
                              </div>
                              <span className="text-xs text-muted">{formatTs(inq.created_at)}</span>
                            </div>
                            <p className="aib-message">{inq.message}</p>
                            {inq.admin_reply && (
                              <div className="cih-admin-reply" style={{ marginTop: '8px' }}>
                                <div className="cih-reply-header">
                                  <strong>Reply ({inq.replied_by || 'Admin'})</strong>
                                  {inq.replied_at && <span>{formatTs(inq.replied_at)}</span>}
                                </div>
                                <p>{inq.admin_reply}</p>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {/* =========================================================================
            SECTION 3.2B: BOOKING & DOCUMENT VERIFICATION WORKSPACE
        ========================================================================= */}
        {activeTab === 'verifications' && (
          <AdminDocumentVerificationTab
            initialBookingId={verificationBookingId}
            refreshKey={verificationRefreshKey}
            onRejectBookingRequest={(bookingItem) => handleReject(bookingItem)}
            onBookingDecisionComplete={() => {
              loadDashboardData();
              loadShipments();
            }}
          />
        )}

        {/* =========================================================================
            SECTION 3.5: CUSTOMER SUPPORT INQUIRIES
        ========================================================================= */}
        {activeTab === 'inquiries' && (
          <div className="admin-section">
            <div className="card-box-header">
              <div className="section-header-block">
                <h2>Customer Support Inquiries</h2>
                <p className="section-desc">
                  Review incoming messages from Contact Us, inspect sender profiles &amp; quotations, and reply directly to users.
                </p>
              </div>
              <button type="button" className="btn-secondary btn-sm" onClick={() => loadInquiries(inquiryFilter)}>
                Refresh
              </button>
            </div>

            <div className="dashboard-filter-pills" style={{ marginTop: '12px' }}>
              {['All', 'Open', 'Replied'].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`filter-pill-btn ${inquiryFilter === st ? 'active' : ''}`}
                  onClick={() => {
                    setInquiryFilter(st);
                    loadInquiries(st);
                  }}
                >
                  {st === 'Open' ? `Open (${openInquiriesCount})` : st}
                </button>
              ))}
            </div>

            <div className="card-box mt-3">
              {inquiriesLoading ? (
                <div className="loading-state">Loading customer inquiries...</div>
              ) : inquiries.length === 0 ? (
                <div className="empty-state-notice">No inquiries found in this status filter.</div>
              ) : (
                <div className="table-responsive">
                  <table className="clean-table">
                    <thead>
                      <tr>
                        <th>Ticket Ref</th>
                        <th>Submitted</th>
                        <th>Sender</th>
                        <th>Subject</th>
                        <th>Message</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inquiries.map((inq) => {
                        const isReplied = String(inq.status || '').toLowerCase() === 'replied';
                        return (
                          <tr key={inq.ticket_ref}>
                            <td className="font-mono font-bold text-navy">{inq.ticket_ref}</td>
                            <td className="text-xs text-muted">
                              {inq.created_at ? new Date(inq.created_at).toLocaleString() : '—'}
                            </td>
                            <td>
                              <strong>{inq.full_name}</strong>
                              <div className="text-muted text-xs">{inq.email}</div>
                            </td>
                            <td>
                              <span className="status-badge status-info">{inq.subject}</span>
                            </td>
                            <td style={{ maxWidth: '280px' }}>
                              <div className="text-xs" style={{ color: '#334E68' }}>
                                {inq.message.length > 90 ? `${inq.message.slice(0, 90)}...` : inq.message}
                              </div>
                              {isReplied && inq.admin_reply && (
                                <div className="text-xs" style={{ color: '#0E7C47', marginTop: '3px' }}>
                                  Reply: {inq.admin_reply.length > 65 ? `${inq.admin_reply.slice(0, 65)}...` : inq.admin_reply}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className={`status-badge ${isReplied ? 'status-approved' : 'status-pending'}`}>
                                {isReplied ? 'REPLIED' : 'OPEN'}
                              </span>
                            </td>
                            <td>
                              <div className="btn-group-row">
                                <button
                                  type="button"
                                  className="btn-primary btn-xs"
                                  onClick={() => handleOpenInquiryDetail(inq.ticket_ref)}
                                >
                                  View &amp; Reply
                                </button>
                                <button
                                  type="button"
                                  className="btn-danger btn-xs"
                                  onClick={() => handleDeleteInquiry(inq.ticket_ref)}
                                  title="Remove inquiry"
                                >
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

      {/* Broker Review, Re-Routing (High Weather Risk) & Final Price/Profit Editor */}
      <AdminShipmentReviewModal
        isOpen={Boolean(reviewBookingId)}
        bookingId={reviewBookingId}
        onClose={() => setReviewBookingId(null)}
        onSaved={(res) => {
          setActionMessage(res?.message || 'Booking review & revision saved successfully.');
          loadDashboardData();
          loadShipments();
        }}
      />

      {/* MODAL: EDIT USER PERSONAL DETAILS */}
      {editingUser && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (!userModalLoading && e.target.classList.contains('modal-backdrop')) {
              setEditingUser(null);
            }
          }}
        >
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-user-modal-title">
            <div className="modal-header">
              <div>
                <h3 id="admin-user-modal-title" className="modal-title">
                  Edit Personal Details — #{editingUser.id}
                </h3>
                <div className="modal-subtitle">
                  {editingUser.full_name} • {editingUser.email}
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                disabled={userModalLoading}
                onClick={() => setEditingUser(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveAdminUser}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {userModalError && <div className="alert-banner alert-danger">{userModalError}</div>}

                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-name">Full Name *</label>
                    <input
                      id="admin-edit-user-name"
                      type="text"
                      className="input-field"
                      value={userEditForm.full_name}
                      onChange={(e) => setUserEditForm({ ...userEditForm, full_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-email">Email ID *</label>
                    <input
                      id="admin-edit-user-email"
                      type="email"
                      className="input-field"
                      value={userEditForm.email}
                      onChange={(e) => setUserEditForm({ ...userEditForm, email: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-phone">Mobile Number</label>
                    <input
                      id="admin-edit-user-phone"
                      type="tel"
                      maxLength={10}
                      className="input-field"
                      placeholder="10-digit mobile number"
                      value={userEditForm.phone}
                      onChange={(e) => setUserEditForm({ ...userEditForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-company">Company / Organization</label>
                    <input
                      id="admin-edit-user-company"
                      type="text"
                      className="input-field"
                      placeholder="e.g. ABC Logistics"
                      value={userEditForm.company}
                      onChange={(e) => setUserEditForm({ ...userEditForm, company: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-row-2">
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-address">Registered Address / Port Facility</label>
                    <input
                      id="admin-edit-user-address"
                      type="text"
                      className="input-field"
                      value={userEditForm.address}
                      onChange={(e) => setUserEditForm({ ...userEditForm, address: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="admin-edit-user-country">Country</label>
                    <input
                      id="admin-edit-user-country"
                      type="text"
                      className="input-field"
                      value={userEditForm.country}
                      onChange={(e) => setUserEditForm({ ...userEditForm, country: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={userModalLoading}
                  onClick={() => setEditingUser(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={userModalLoading}
                >
                  {userModalLoading ? 'Saving Changes...' : 'Save Personal Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VIEW INQUIRY DETAIL, USER PROFILE, USER QUOTATIONS & ADMIN REPLY */}
      {inquiryDetailModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (!inquiryReplySending && e.target.classList.contains('modal-backdrop')) {
              setInquiryDetailModal(null);
            }
          }}
        >
          <div className="modal-dialog modal-dialog-wide" role="dialog" aria-modal="true" aria-labelledby="admin-inquiry-title">
            <div className="modal-header">
              <div>
                <h3 id="admin-inquiry-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MessageSquare size={18} color="#1769AA" />
                  <span>Inquiry Details &amp; Reply — {inquiryDetailModal.inquiry?.ticket_ref}</span>
                </h3>
                <div className="modal-subtitle">
                  {inquiryDetailModal.inquiry?.subject || 'Support Inquiry'} •{' '}
                  {inquiryDetailModal.inquiry?.full_name || ''} ({inquiryDetailModal.inquiry?.email || ''})
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                disabled={inquiryReplySending}
                onClick={() => setInquiryDetailModal(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '78vh', overflowY: 'auto' }}>
              {inquiryDetailLoading ? (
                <div className="loading-state">Loading user profile, quotations &amp; inquiry details...</div>
              ) : (
                <>
                  {/* 1. User Message Card */}
                  <div className="admin-inquiry-box">
                    <div className="aib-header">
                      <div>
                        <span className="status-badge status-info">{inquiryDetailModal.inquiry?.subject}</span>
                        <span
                          className={`status-badge ${String(inquiryDetailModal.inquiry?.status || '').toLowerCase() === 'replied' ? 'status-approved' : 'status-pending'}`}
                          style={{ marginLeft: '8px' }}
                        >
                          {String(inquiryDetailModal.inquiry?.status || 'Open').toUpperCase()}
                        </span>
                      </div>
                      <span className="text-xs text-muted">
                        Sent: {inquiryDetailModal.inquiry?.created_at ? new Date(inquiryDetailModal.inquiry.created_at).toLocaleString() : '—'}
                      </span>
                    </div>
                    <p className="aib-message">{inquiryDetailModal.inquiry?.message}</p>
                    {inquiryDetailModal.inquiry?.admin_reply && (
                      <div className="cih-admin-reply" style={{ marginTop: '10px' }}>
                        <div className="cih-reply-header">
                          <strong>Current Reply ({inquiryDetailModal.inquiry.replied_by || 'Admin'})</strong>
                          {inquiryDetailModal.inquiry.replied_at && (
                            <span>{new Date(inquiryDetailModal.inquiry.replied_at).toLocaleString()}</span>
                          )}
                        </div>
                        <p>{inquiryDetailModal.inquiry.admin_reply}</p>
                      </div>
                    )}
                  </div>

                  {/* 2. Sender Profile Details */}
                  <div>
                    <div className="breakdown-sub-heading" style={{ marginBottom: '8px' }}>
                      Sender Profile Details
                    </div>
                    {inquiryDetailModal.user_profile ? (
                      <div className="admin-breakdown-summary-strip">
                        <div>
                          <span className="abs-label">User ID</span>
                          <strong className="font-mono">#{inquiryDetailModal.user_profile.id}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Full Name</span>
                          <strong>{inquiryDetailModal.user_profile.full_name}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Email</span>
                          <strong>{inquiryDetailModal.user_profile.email}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Mobile Number</span>
                          <strong>{inquiryDetailModal.user_profile.phone || '—'}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Company</span>
                          <strong>{inquiryDetailModal.user_profile.company || '—'}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Registered Address</span>
                          <strong>{inquiryDetailModal.user_profile.address || '—'}</strong>
                        </div>
                        <div>
                          <span className="abs-label">Account Status</span>
                          <strong>{inquiryDetailModal.user_profile.status || 'Active'}</strong>
                        </div>
                      </div>
                    ) : (
                      <div className="empty-state-notice" style={{ padding: '12px' }}>
                        Submitted by an unregistered guest ({inquiryDetailModal.inquiry?.email}).
                      </div>
                    )}
                  </div>

                  {/* 3. Admin Reply Composer (Placed right after Sender Profile Details for fast reply) */}
                  <form id="admin-inquiry-reply-form" onSubmit={handleSendInquiryReply} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {inquiryReplyError && <div className="alert-banner alert-danger">{inquiryReplyError}</div>}
                    <label htmlFor="admin-inquiry-reply-input" style={{ fontSize: '13px', fontWeight: 700, color: '#0F2744' }}>
                      Reply to User (Visible immediately in User Notifications &amp; Contact Us)
                    </label>
                    <textarea
                      id="admin-inquiry-reply-input"
                      rows={3}
                      className="input-field contact-textarea"
                      style={{ minHeight: '88px' }}
                      placeholder="Write your response regarding rate quote, route update, or shipment inquiry..."
                      value={inquiryReplyText}
                      onChange={(e) => setInquiryReplyText(e.target.value)}
                      required
                    />
                  </form>

                  {/* 4. User's Quotations & Bookings */}
                  <div>
                    <div className="breakdown-sub-heading" style={{ marginBottom: '8px' }}>
                      User Quotations &amp; Shipments ({(inquiryDetailModal.quotations || []).length})
                    </div>
                    {(inquiryDetailModal.quotations || []).length === 0 ? (
                      <div className="empty-state-notice" style={{ padding: '12px' }}>
                        No quotations or shipment bookings recorded for this user yet.
                      </div>
                    ) : (
                      <div className="table-responsive">
                        <table className="clean-table">
                          <thead>
                            <tr>
                              <th>Quotation / Booking</th>
                              <th>Corridor &amp; Route</th>
                              <th>Cargo &amp; Customs</th>
                              <th>Total Price</th>
                              <th>Status</th>
                              <th>Details</th>
                            </tr>
                          </thead>
                          <tbody>
                            {inquiryDetailModal.quotations.map((q) => (
                              <tr key={q.booking_id}>
                                <td>
                                  <span className="font-mono font-bold text-navy">{q.quotation_ref}</span>
                                  <div className="text-muted text-xs font-mono">{q.booking_id}</div>
                                </td>
                                <td>
                                  <strong>{q.origin}</strong> → <strong>{q.destination}</strong>
                                  <div className="text-muted text-xs">
                                    Route {q.route_id} • {q.transit_days} Days • {q.transshipments === 0 ? 'Direct' : `Via ${q.intermediate_port || q.transshipments}`}
                                  </div>
                                </td>
                                <td>
                                  <div>{q.containers} TEU • {q.cargo_type}</div>
                                  <div className="text-muted text-xs">
                                    {q.incoterm}{q.hs_code ? ` • HS ${q.hs_code}` : ''}{q.invoice_number ? ` • ${q.invoice_number}` : ''}
                                  </div>
                                </td>
                                <td>
                                  <strong className="text-navy">${Number(q.freight_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                  <div className="text-muted text-xs">(${Number(q.price_per_container_usd || 0).toFixed(2)}/TEU)</div>
                                </td>
                                <td>
                                  <span className={`status-badge ${q.booking_status === 'Approved' ? 'status-approved' : q.booking_status === 'Cancelled' || q.booking_status === 'Rejected' ? 'status-cancelled' : 'status-pending'}`}>
                                    {q.booking_status}
                                  </span>
                                  <div className="text-muted text-xs">{q.dispatch_status}</div>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn-outline btn-xs"
                                    onClick={() => setBreakdownBookingId(q.booking_id)}
                                  >
                                    View Breakdown
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                disabled={inquiryReplySending}
                onClick={() => setInquiryDetailModal(null)}
              >
                Close
              </button>
              <button
                type="submit"
                form="admin-inquiry-reply-form"
                className="btn-primary"
                disabled={inquiryReplySending || inquiryDetailLoading}
              >
                {inquiryReplySending ? 'Sending Reply...' : 'Send Reply to User'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Shipment & Quotation Breakdown Modal (rendered last so it stacks cleanly above Inquiry Detail Modal) */}
      <AdminShipmentBreakdownModal
        isOpen={Boolean(breakdownBookingId)}
        bookingId={breakdownBookingId}
        onClose={() => setBreakdownBookingId(null)}
      />
    </div>
  );
}
