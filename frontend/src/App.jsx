import React, { useState, useEffect } from 'react';
import { Sun, Sunset, Moon, Sparkles, X } from 'lucide-react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { fetchPorts, fetchUserNotifications } from './services/api';
import Navbar from './components/Navbar';
import HeroSection from './components/HeroSection';
import SearchCard from './components/SearchCard';
import RouteResults from './components/RouteResults';
import WhyChooseUs from './components/WhyChooseUs';
import AdminDashboard from './components/AdminDashboard';
import ShipperDashboard from './components/ShipperDashboard';
import AuthPage from './components/AuthPage';
import AuthModal from './components/AuthModal';
import ShipmentBookingModal from './components/ShipmentBookingModal';
import ShipmentTrackingModal from './components/ShipmentTrackingModal';
import Footer from './components/Footer';
import UserManual from './components/UserManual';
import ContactPage from './components/ContactPage';
import './App.css';

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return { label: 'Good morning', period: 'morning' };
  if (hour >= 12 && hour < 17) return { label: 'Good afternoon', period: 'afternoon' };
  return { label: 'Good evening', period: 'evening' };
}

function WelcomeGreetingToast({ notice, onDismiss }) {
  if (!notice?.user || notice.user.role === 'admin') return null;
  const u = notice.user;
  const firstName =
    (u.first_name || '').trim() ||
    (u.full_name || '').trim().split(/\s+/)[0] ||
    (u.email || '').split('@')[0] ||
    'there';
  const isSignup = notice.type === 'signup';
  const { label: timeGreeting, period } = getTimeGreeting();

  const title = isSignup
    ? `Welcome to SeaRoute, ${firstName}!`
    : `${timeGreeting}, ${firstName}!`;

  const subtitle = isSignup
    ? 'Great to have you on board. Your freight account is active and ready to quote and book.'
    : 'Happy to see you back. Your quotes, corridors, and live shipments are ready.';

  const PeriodIcon = isSignup
    ? Sparkles
    : period === 'morning'
    ? Sun
    : period === 'afternoon'
    ? Sunset
    : Moon;

  return (
    <div
      key={notice.id}
      className={`welcome-toast-popup ${isSignup ? 'is-signup' : 'is-login'}`}
      role="status"
      aria-live="polite"
    >
      <div className="welcome-toast-icon">
        <PeriodIcon size={19} />
      </div>
      <div className="welcome-toast-copy">
        <div className="welcome-toast-title">{title}</div>
        <div className="welcome-toast-sub">{subtitle}</div>
      </div>
      <button
        type="button"
        className="welcome-toast-close"
        onClick={onDismiss}
        aria-label="Dismiss welcome message"
      >
        <X size={15} />
      </button>
    </div>
  );
}

function MainApp() {
  const { user, isAuthenticated, isAdmin, loading, welcomeNotice, dismissWelcomeNotice } = useAuth();
  
  // Navigation / View state: 'auto', 'manual', 'login', 'register'
  const [viewState, setViewState] = useState('auto');
  const [shipperTab, setShipperTab] = useState('home');
  const [adminTab, setAdminTab] = useState('dashboard');
  const [ports, setPorts] = useState([]);
  const [searchResult, setSearchResult] = useState(null);

  // Modals for guest / public search
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [selectedRouteForBooking, setSelectedRouteForBooking] = useState(null);
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [trackingBookingId, setTrackingBookingId] = useState(null);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);

  const refreshUnreadCount = async () => {
    if (!isAuthenticated || isAdmin) {
      setUnreadNotificationsCount(0);
      return;
    }
    try {
      const data = await fetchUserNotifications();
      setUnreadNotificationsCount(Number(data?.unread_count || 0));
    } catch {
      // Non-critical
    }
  };

  useEffect(() => {
    refreshUnreadCount();
  }, [isAuthenticated, isAdmin]);

  useEffect(() => {
    async function loadData() {
      try {
        const portsData = await fetchPorts();
        setPorts(portsData || []);
      } catch (err) {
        console.error('Failed to load initial ports:', err);
      }
    }
    loadData();
  }, []);

  const handleOpenAuth = (mode = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleNavClick = (target) => {
    if (target === 'manual' || target === 'how-it-works') {
      setViewState('manual');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'contact') {
      setViewState('contact');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'home') {
      setViewState('auto');
      setShipperTab('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'quotation' || target === 'search') {
      setViewState('auto');
      setShipperTab('home');
      setTimeout(() => {
        const el = document.getElementById('route-quotation-card') || document.querySelector('.quotation-form');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 50);
    } else if (['quotations', 'tracking', 'bookings', 'consignments', 'notifications'].includes(target)) {
      if (!isAuthenticated) {
        handleOpenAuth('login');
      } else {
        setViewState('auto');
        setShipperTab(target === 'bookings' || target === 'consignments' ? 'tracking' : target);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (['admin_dashboard', 'admin_shipments', 'admin_routes', 'admin_shippers', 'admin_inquiries'].includes(target)) {
      const tabMap = {
        admin_dashboard: 'dashboard',
        admin_shipments: 'shipments',
        admin_routes: 'routes',
        admin_shippers: 'shippers',
        admin_inquiries: 'inquiries',
      };
      setViewState('auto');
      setAdminTab(tabMap[target] || 'dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (target === 'login') {
      handleOpenAuth('login');
    } else if (target === 'signup' || target === 'register') {
      handleOpenAuth('signup');
    } else {
      setViewState('auto');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBookRoute = (route) => {
    if (!isAuthenticated) {
      handleOpenAuth('login');
    } else {
      setSelectedRouteForBooking(route);
      setBookingModalOpen(true);
    }
  };

  if (loading) {
    return (
      <div className="app-loading-screen">
        <div className="spinner"></div>
        <p>Loading SeaRoute Platform...</p>
      </div>
    );
  }

  // 1. Authenticated as Administrator: Render Administrator Panel
  if (isAuthenticated && isAdmin) {
    return (
      <div className="app-layout">
        <AdminDashboard
          activeTab={adminTab}
          onTabChange={setAdminTab}
          onBackToHome={() => handleNavClick('admin_dashboard')}
        />
        <Footer onNavClick={handleNavClick} onOpenAuth={handleOpenAuth} />
      </div>
    );
  }

  // 2. How It Works View
  if (viewState === 'manual') {
    return (
      <div className="app-layout">
        <WelcomeGreetingToast notice={welcomeNotice} onDismiss={dismissWelcomeNotice} />
        <Navbar
          onOpenAuth={handleOpenAuth}
          currentView="how-it-works"
          onNavClick={handleNavClick}
          unreadCount={unreadNotificationsCount}
        />
        <UserManual
          onBackToHome={() => handleNavClick('home')}
          onOpenAuth={handleOpenAuth}
        />
        <Footer
          onNavClick={handleNavClick}
          onOpenAuth={handleOpenAuth}
        />
        <AuthModal
          isOpen={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    );
  }

  // 2b. Contact Us View
  if (viewState === 'contact') {
    return (
      <div className="app-layout">
        <WelcomeGreetingToast notice={welcomeNotice} onDismiss={dismissWelcomeNotice} />
        <Navbar
          onOpenAuth={handleOpenAuth}
          currentView="contact"
          onNavClick={handleNavClick}
          unreadCount={unreadNotificationsCount}
        />
        <ContactPage onBackToHome={() => handleNavClick('home')} />
        <Footer
          onNavClick={handleNavClick}
          onOpenAuth={handleOpenAuth}
        />
        <AuthModal
          isOpen={authModalOpen}
          initialMode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    );
  }

  // 3. Dedicated AuthPage (if explicitly navigated)
  if (viewState === 'login' || viewState === 'register') {
    return (
      <div className="app-layout">
        <AuthPage
          initialMode={viewState === 'register' ? 'register' : 'login'}
          onBrowseRoutes={() => handleNavClick('home')}
        />
        <Footer
          onNavClick={handleNavClick}
          onOpenAuth={handleOpenAuth}
        />
      </div>
    );
  }

  // 4. Default Home Experience (both for Guests and Authenticated Shippers):
  // Renders the collegiate Home page with Maritime Freight Quotation & Booking,
  // Why Choose Us, Platform Features, and My Consignments (protected by login).
  return (
    <div className="app-layout">
      <WelcomeGreetingToast notice={welcomeNotice} onDismiss={dismissWelcomeNotice} />
      <ShipperDashboard
        onBackToHome={() => handleNavClick('home')}
        onOpenAuth={handleOpenAuth}
        activeTab={shipperTab}
        setActiveTab={setShipperTab}
        onNavClick={handleNavClick}
        unreadNotificationsCount={unreadNotificationsCount}
        setUnreadNotificationsCount={setUnreadNotificationsCount}
      />
      <Footer
        onNavClick={handleNavClick}
        onOpenAuth={handleOpenAuth}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ThemeProvider>
  );
}
