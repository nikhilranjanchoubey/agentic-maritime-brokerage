/**
 * API Service for Agentic Maritime Brokerage Platform.
 * Communicates with FastAPI backend.
 */

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

function getAuthHeaders() {
  const token = localStorage.getItem('maritime_token');
  const headers = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function checkApiHealth() {
  try {
    const res = await fetch(`${API_BASE_URL}/`);
    return await res.json();
  } catch (err) {
    console.error('API health check error:', err);
    return null;
  }
}

export async function fetchPorts() {
  const res = await fetch(`${API_BASE_URL}/ports`);
  if (!res.ok) throw new Error('Failed to load ports');
  const data = await res.json();
  return data.ports || [];
}

export async function fetchPopularRoutes() {
  const res = await fetch(`${API_BASE_URL}/popular-routes`);
  if (!res.ok) throw new Error('Failed to load popular routes');
  const data = await res.json();
  return data.popular_routes || [];
}

export async function analyzeRoute({
  origin,
  destination,
  cargo_type = 'Standard Dry',
  containers = 1,
  hs_code = '',
  invoice_number = '',
  incoterm = 'CIF',
  commercial_invoice_status = 'Available',
  packing_list_status = 'Available',
  certificate_of_origin_status = 'Available',
  bill_of_lading_status = 'Pending',
  commercial_invoice_available = true,
  packing_list_available = true,
  certificate_of_origin_available = true,
  bill_of_lading_available = false,
}) {
  const res = await fetch(`${API_BASE_URL}/analyze-route`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      origin,
      destination,
      cargo_type,
      containers: parseInt(containers, 10) || 1,
      hs_code,
      invoice_number,
      incoterm,
      commercial_invoice_status,
      packing_list_status,
      certificate_of_origin_status,
      bill_of_lading_status,
      commercial_invoice_available,
      packing_list_available,
      certificate_of_origin_available,
      bill_of_lading_available,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || data.message || 'Route analysis failed');
  }
  return data;
}

export async function loginUser(email, password) {
  const res = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || 'Login failed');
  }
  return data;
}

export async function fetchRouteOrigins() {
  const res = await fetch(`${API_BASE_URL}/routes/origins`);
  if (!res.ok) throw new Error('Failed to load route origins');
  const data = await res.json();
  return data.origins || [];
}

export async function fetchRouteDestinations(origin) {
  if (!origin) return [];
  const res = await fetch(`${API_BASE_URL}/routes/destinations?origin=${encodeURIComponent(origin)}`);
  if (!res.ok) throw new Error('Failed to load route destinations');
  const data = await res.json();
  return data.destinations || [];
}

export async function fetchRouteWeather(routeId) {
  const cleanId = String(routeId || '').trim().toUpperCase();
  if (!cleanId) throw new Error('Please enter or select a Route ID.');
  const res = await fetch(`${API_BASE_URL}/api/weather/${encodeURIComponent(cleanId)}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || data.message || `Weather data unavailable for route ${cleanId}`);
  }
  return data.weather_assessment || data;
}

export async function fetchRouteCustoms(routeId) {
  const cleanId = String(routeId || '').trim().toUpperCase();
  if (!cleanId) throw new Error('Please enter or select a Route ID.');
  const res = await fetch(`${API_BASE_URL}/api/customs/${encodeURIComponent(cleanId)}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || data.message || `Customs data unavailable for route ${cleanId}`);
  }
  return data.customs_assessment || data;
}

export async function assessShipmentCustoms(payload) {
  const res = await fetch(`${API_BASE_URL}/api/customs/assess-shipment`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || data.message || 'Shipment customs assessment failed');
  }
  return data.customs_assessment || data;
}

export async function registerUser(userData) {
  const res = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(userData),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || 'Registration failed');
  }
  return data;
}

export async function fetchUserProfile() {
  const res = await fetch(`${API_BASE_URL}/auth/me`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch user profile');
  const data = await res.json();
  return data.user;
}

// User Dashboard APIs
export async function fetchUserDashboard() {
  const res = await fetch(`${API_BASE_URL}/user/dashboard`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch dashboard data');
  return await res.json();
}

export async function fetchSavedRoutes() {
  const res = await fetch(`${API_BASE_URL}/user/saved-routes`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch saved routes');
  const data = await res.json();
  return data.saved_routes || [];
}

export async function saveRouteRecommendation(routeData) {
  const res = await fetch(`${API_BASE_URL}/user/saved-routes`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(routeData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to save route');
  return data;
}

export async function deleteSavedRoute(savedId) {
  const res = await fetch(`${API_BASE_URL}/user/saved-routes/${savedId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to delete saved route');
  return await res.json();
}

export async function updateUserProfile(profileData) {
  const res = await fetch(`${API_BASE_URL}/user/profile`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(profileData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update profile');
  return data;
}

export async function changeUserPassword({ current_password, new_password }) {
  const res = await fetch(`${API_BASE_URL}/user/change-password`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ current_password, new_password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update password');
  return data;
}

export async function fetchUserQuotations() {
  const res = await fetch(`${API_BASE_URL}/user/quotations`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch quotations');
  const data = await res.json();
  return data.quotations || [];
}

export async function deleteUserQuotation(quotationId) {
  const res = await fetch(`${API_BASE_URL}/user/quotations/${quotationId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete quotation');
  return data;
}

export async function fetchUserNotifications() {
  const res = await fetch(`${API_BASE_URL}/user/notifications`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch notifications');
  return await res.json();
}

export async function markUserNotificationsRead(eventKeys = null) {
  const res = await fetch(`${API_BASE_URL}/user/notifications/read`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ event_keys: eventKeys }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to mark notifications as read');
  return data;
}

// Admin Dashboard APIs
export async function fetchAdminStats() {
  const res = await fetch(`${API_BASE_URL}/admin/stats`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch admin stats');
  return await res.json();
}

export async function fetchAdminAnalytics(range = '7d') {
  const params = new URLSearchParams({ range });
  const res = await fetch(`${API_BASE_URL}/admin/analytics?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch admin analytics');
  return await res.json();
}

export async function fetchAdminUsers() {
  const res = await fetch(`${API_BASE_URL}/admin/users`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch registered users');
  const data = await res.json();
  return data.users || [];
}

export async function fetchAdminUserDetails(userId) {
  const res = await fetch(`${API_BASE_URL}/admin/users/${userId}/details`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to load user details');
  return data;
}

export async function createAdminUser(userData) {
  const res = await fetch(`${API_BASE_URL}/admin/users`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(userData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to create user');
  return data;
}

export async function updateAdminUser(userId, userData) {
  const res = await fetch(`${API_BASE_URL}/admin/users/${userId}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(userData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update user');
  return data;
}

export async function toggleAdminUserStatus(userId) {
  const res = await fetch(`${API_BASE_URL}/admin/users/${userId}/status`, {
    method: 'PUT',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to toggle status');
  return data;
}

export async function deleteAdminUser(userId) {
  const res = await fetch(`${API_BASE_URL}/admin/users/${userId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete user');
  return data;
}

export async function fetchAdminActivity() {
  const res = await fetch(`${API_BASE_URL}/admin/activity`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch activity stream');
  const data = await res.json();
  return data.activity || [];
}

export async function fetchAdminRoutes({ page = 1, limit = 20, search = '', route_type = 'All' } = {}) {
  const params = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
  });
  if (search) params.append('search', search);
  if (route_type && route_type !== 'All') params.append('route_type', route_type);

  const res = await fetch(`${API_BASE_URL}/admin/routes?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch routes');
  return await res.json();
}

export async function addAdminRoute(routeData) {
  const res = await fetch(`${API_BASE_URL}/admin/routes`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(routeData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to add route');
  return data;
}

export async function updateAdminRoute(routeId, routeData) {
  const res = await fetch(`${API_BASE_URL}/admin/routes/${routeId}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(routeData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update route');
  return data;
}

export async function deleteAdminRoute(routeId) {
  const res = await fetch(`${API_BASE_URL}/admin/routes/${routeId}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete route');
  return data;
}

// Pricing Management APIs (pricing.csv)
export async function fetchAdminPricing({ page = 1, limit = 20, search = '' } = {}) {
  const params = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
  });
  if (search) params.append('search', search);

  const res = await fetch(`${API_BASE_URL}/admin/pricing?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch pricing records');
  return await res.json();
}

export async function addAdminPricing(pricingData) {
  const res = await fetch(`${API_BASE_URL}/admin/pricing`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(pricingData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to add pricing record');
  return data;
}

export async function updateAdminPricing(routeId, pricingData) {
  const res = await fetch(`${API_BASE_URL}/admin/pricing/${encodeURIComponent(routeId)}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(pricingData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update pricing record');
  return data;
}

export async function deleteAdminPricing(routeId) {
  const res = await fetch(`${API_BASE_URL}/admin/pricing/${encodeURIComponent(routeId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete pricing record');
  return data;
}

// Weather Management APIs (weather.csv)
export async function fetchAdminWeather({ page = 1, limit = 15, search = '', risk_level = 'All' } = {}) {
  const params = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
  });
  if (search) params.append('search', search);
  if (risk_level && risk_level !== 'All') params.append('risk_level', risk_level);

  const res = await fetch(`${API_BASE_URL}/admin/weather?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch weather records');
  return await res.json();
}

export async function addAdminWeather(weatherData) {
  const res = await fetch(`${API_BASE_URL}/admin/weather`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(weatherData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to add weather record');
  return data;
}

export async function updateAdminWeather(routeId, weatherData) {
  const res = await fetch(`${API_BASE_URL}/admin/weather/${encodeURIComponent(routeId)}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(weatherData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update weather record');
  return data;
}

export async function deleteAdminWeather(routeId) {
  const res = await fetch(`${API_BASE_URL}/admin/weather/${encodeURIComponent(routeId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete weather record');
  return data;
}

// Customs Management APIs (customs.csv)
export async function fetchAdminCustoms({ page = 1, limit = 15, search = '', customs_status = 'All' } = {}) {
  const params = new URLSearchParams({
    page: page.toString(),
    limit: limit.toString(),
  });
  if (search) params.append('search', search);
  if (customs_status && customs_status !== 'All') params.append('customs_status', customs_status);

  const res = await fetch(`${API_BASE_URL}/admin/customs?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch customs records');
  return await res.json();
}

export async function addAdminCustoms(customsData) {
  const res = await fetch(`${API_BASE_URL}/admin/customs`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(customsData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to add customs record');
  return data;
}

export async function updateAdminCustoms(routeId, customsData) {
  const res = await fetch(`${API_BASE_URL}/admin/customs/${encodeURIComponent(routeId)}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(customsData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update customs record');
  return data;
}

export async function deleteAdminCustoms(routeId) {
  const res = await fetch(`${API_BASE_URL}/admin/customs/${encodeURIComponent(routeId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete customs record');
  return data;
}

// Shipment Booking & Tracking APIs
export async function createShipmentBooking(bookingData) {
  const res = await fetch(`${API_BASE_URL}/shipments/book`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(bookingData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Shipment booking failed');
  return data;
}

export async function fetchUserBookings() {
  const res = await fetch(`${API_BASE_URL}/shipments/my-bookings`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch bookings');
  const data = await res.json();
  return data.bookings || [];
}

export async function fetchShipmentDetails(bookingId) {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to fetch shipment details');
  return data;
}

export async function fetchAdminShipmentBreakdown(bookingId) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/breakdown`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to fetch shipment breakdown');
  return data;
}

export async function fetchAdminShipmentReviewOptions(bookingId) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/review-options`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to fetch route review options');
  return data;
}

export async function reviseAdminShipment(bookingId, revisePayload) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/revise`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(revisePayload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to submit booking revision');
  return data;
}

export async function respondToBookingRevision(bookingId, decision, remarks = '') {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/revision-response`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ decision, remarks }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to respond to revised quotation');
  return data;
}

export async function fetchAdminShipments({
  search = '',
  status = 'All',
  booking_status = 'All',
  dispatch_status = 'All'
} = {}) {
  const params = new URLSearchParams();
  if (search) params.append('search', search);
  if (booking_status && booking_status !== 'All') params.append('booking_status', booking_status);
  if (dispatch_status && dispatch_status !== 'All') params.append('dispatch_status', dispatch_status);
  if (status && status !== 'All' && !params.has('booking_status') && !params.has('dispatch_status')) {
    params.append('status', status);
  }

  const url = `${API_BASE_URL}/admin/shipments${params.toString() ? `?${params.toString()}` : ''}`;
  const res = await fetch(url, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch admin shipments');
  const data = await res.json();
  return data.bookings || [];
}

export async function fetchPendingAdminShipments() {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/pending`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to fetch pending shipments');
  const data = await res.json();
  return data.pending_shipments || [];
}

export async function approveAdminShipment(bookingId) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/approve`, {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to approve shipment');
  return data;
}

export async function rejectAdminShipment(bookingId, reason = '') {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/reject`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ reason }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to reject shipment');
  return data;
}

export async function updateAdminShipmentStatus(bookingId, updateData) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/update-status`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(updateData),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update shipment status');
  return data;
}

export async function cancelAdminShipment(bookingId, reason = '') {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ reason }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to cancel shipment');
  return data;
}

export async function deleteAdminShipment(bookingId) {
  const res = await fetch(`${API_BASE_URL}/admin/shipments/${encodeURIComponent(bookingId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete shipment');
  return data;
}

export async function cancelUserShipment(bookingId, reason = '') {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/cancel`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ reason }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to cancel consignment');
  return data;
}

export async function deleteUserShipment(bookingId, reason = '') {
  return cancelUserShipment(bookingId, reason);
}

export async function submitContactInquiry({ full_name, email, subject, message }) {
  const res = await fetch(`${API_BASE_URL}/contact`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ full_name, email, subject, message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to send message');
  return data;
}

export async function fetchUserInquiries() {
  const res = await fetch(`${API_BASE_URL}/user/inquiries`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to load inquiries');
  const data = await res.json();
  return data.inquiries || [];
}

export async function fetchAdminInquiries(status = '') {
  const qs = status && status !== 'All' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await fetch(`${API_BASE_URL}/admin/inquiries${qs}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to load customer inquiries');
  return await res.json();
}

export async function fetchAdminInquiryDetail(ticketRef) {
  const res = await fetch(`${API_BASE_URL}/admin/inquiries/${encodeURIComponent(ticketRef)}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to load inquiry details');
  return data;
}

export async function replyAdminInquiry(ticketRef, reply) {
  const res = await fetch(`${API_BASE_URL}/admin/inquiries/${encodeURIComponent(ticketRef)}/reply`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ reply }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to send reply');
  return data;
}

export async function deleteAdminInquiry(ticketRef) {
  const res = await fetch(`${API_BASE_URL}/admin/inquiries/${encodeURIComponent(ticketRef)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to delete inquiry');
  return data;
}


// Shipment Document Upload, Screening & Admin Verification APIs
export async function fetchDocumentRequirements({
  cargo_type = '',
  origin = '',
  destination = '',
  incoterm = 'CIF',
  dispatch_status = 'Pending Approval',
} = {}) {
  const params = new URLSearchParams({
    cargo_type,
    origin,
    destination,
    incoterm,
    dispatch_status,
  });
  const res = await fetch(`${API_BASE_URL}/api/customs/document-requirements?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to load document requirements');
  return await res.json();
}

export async function fetchShipmentDocuments(bookingId) {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/documents`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to load shipment documents');
  return data;
}

export function uploadShipmentDocument(bookingId, documentType, file, onProgress) {
  return new Promise((resolve, reject) => {
    const token = localStorage.getItem('maritime_token');
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/documents/${encodeURIComponent(documentType)}`
    );
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (evt) => {
      if (onProgress && evt.lengthComputable) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      }
    };
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        resolve(data);
      } else {
        reject(new Error(data.detail || `PDF upload failed (HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading PDF document.'));
    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}

export async function fetchProtectedDocumentBlob(documentId, inline = true) {
  const token = localStorage.getItem('maritime_token');
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(
    `${API_BASE_URL}/documents/${encodeURIComponent(documentId)}/download?inline=${inline ? 'true' : 'false'}`,
    { headers }
  );
  if (!res.ok) {
    let detail = 'Unable to open PDF document.';
    try {
      const errData = await res.json();
      detail = errData.detail || detail;
    } catch {
      // ignore non-json error
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const cd = res.headers.get('Content-Disposition') || '';
  const fnMatch = cd.match(/filename="?([^"]+)"?/i);
  return {
    blobUrl,
    filename: fnMatch ? fnMatch[1] : `document-${documentId}.pdf`,
  };
}

export async function updateBookingHsCode(bookingId, hsCode, reason = '') {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/hs-code`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ hs_code: hsCode, reason }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to update HS Code');
  return data;
}

export async function fetchAdminDocumentVerifications(status = 'ALL', search = '') {
  const params = new URLSearchParams({ status });
  if (search && search.trim()) params.append('search', search.trim());
  const res = await fetch(`${API_BASE_URL}/admin/document-verifications?${params.toString()}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to load document verification queue');
  return data;
}

export async function fetchAdminBookingDocumentDossier(bookingId) {
  const res = await fetch(`${API_BASE_URL}/admin/document-verifications/${encodeURIComponent(bookingId)}`, {
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to load booking document dossier');
  return data;
}

export async function reviewAdminDocument(documentId, decision, comment = '') {
  const res = await fetch(`${API_BASE_URL}/admin/documents/${encodeURIComponent(documentId)}/review`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ decision, comment }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to submit document review');
  return data;
}

export async function submitDeliveryReview(bookingId, rating, review = '') {
  const res = await fetch(`${API_BASE_URL}/shipments/${encodeURIComponent(bookingId)}/delivery-review`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ rating, review }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || 'Failed to submit delivery rating');
  return data;
}
