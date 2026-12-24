import React from 'react';

export default function UserManual({ onBackToHome }) {
  return (
    <div className="manual-page">
      <div className="manual-container">
        {/* Header */}
        <div className="manual-header">
          <div>
            <h1 className="manual-title">How It Works</h1>
            <p className="manual-subtitle">
              A straightforward guide to generating maritime quotations, booking ocean freight, and tracking shipment milestones.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={onBackToHome}>
            ← Back to Home
          </button>
        </div>

        {/* Quick Nav / Table of Contents */}
        <div className="manual-toc-card">
          <span className="toc-title">Table of Contents</span>
          <div className="toc-links">
            <a href="#section-a">A. Getting Started</a>
            <a href="#section-b">B. Corridors, Rates &amp; Quotations</a>
            <a href="#section-c">C. Booking &amp; Customs Compliance</a>
            <a href="#section-d">D. Track Shipment &amp; Milestones</a>
            <a href="#section-e">E. Frequently Asked Questions (FAQ)</a>
          </div>
        </div>

        {/* SECTION A: Getting Started */}
        <section className="manual-section-card" id="section-a">
          <h2 className="section-title">A. Getting Started</h2>
          <div className="section-body">
            <div className="manual-substep">
              <h3 className="substep-title">1. Create Your Shipper Account</h3>
              <p>
                Click <strong>Register</strong> in the top navigation bar. Enter your name, mobile number, email address, facility address, and password to set up your shipper workspace immediately.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">2. Sign In Anytime</h3>
              <p>
                Click <strong>Sign In</strong> in the navbar to access <strong>My Quotations</strong>, <strong>Track Shipment</strong>, and live dispatch <strong>Notifications</strong>.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION B: Corridors, Rates & Quotations */}
        <section className="manual-section-card" id="section-b">
          <h2 className="section-title">B. Corridors, Rates &amp; Quotations</h2>
          <div className="section-body">
            <div className="manual-substep">
              <h3 className="substep-title">1. Select Ports &amp; Cargo Details</h3>
              <p>
                On the Home quotation panel, pick your <strong>Origin Port</strong>, <strong>Destination Port</strong>, <strong>Cargo Type</strong>, and container volume (TEUs), then click <strong>Analyze Optimal Route</strong>.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">2. Compare Sailing Corridors</h3>
              <p>
                Inspect the <strong>Recommended Route</strong> card alongside all alternative routes in the comparison table — reviewing transit days, nautical distance, transshipments, weather risk, and transparent per-TEU pricing.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">3. Download Commercial PDF Receipts</h3>
              <p>
                Every quoted booking appears in <strong>My Quotations</strong>, where you can review itemized charges and click <strong>Download PDF</strong> to save an official commercial freight receipt with digital signature and seal.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION C: Booking & Customs Compliance */}
        <section className="manual-section-card" id="section-c">
          <h2 className="section-title">C. Booking &amp; Customs Compliance</h2>
          <div className="section-body">
            <div className="manual-substep">
              <h3 className="substep-title">1. Open Request Shipment Booking</h3>
              <p>
                Click <strong>Request Shipment Booking on this Route</strong> or <strong>Book Route</strong> in the comparison table. Your corridor, TEUs, and pricing carry straight into the booking form.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">2. Enter Cargo &amp; Customs Information</h3>
              <p>
                Verify your shipper details, cargo description, weight, pickup/delivery locations, ready date, and preliminary customs fields (<strong>HS Code</strong>, <strong>Commercial Invoice Ref</strong>, <strong>Incoterm</strong>, and shipping document readiness).
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">3. Submit &amp; Auto-Redirect</h3>
              <p>
                Click <strong>Submit Booking Request</strong>. Your booking receives a unique reference (e.g., <code>BK-2026-208296</code>) and redirects directly to <strong>Track Shipment</strong>.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION D: Track Shipment & Milestones */}
        <section className="manual-section-card" id="section-d">
          <h2 className="section-title">D. Track Shipment &amp; Milestones</h2>
          <div className="section-body">
            <div className="manual-substep">
              <h3 className="substep-title">1. Unified Booking &amp; Milestone View</h3>
              <p>
                Open <strong>Track Shipment</strong> from the top navigation bar to filter shipments across <em>All</em>, <em>Pending</em>, <em>In Progress</em>, <em>Delivered</em>, and <em>Cancelled / Rejected</em> — complete with a live milestone progress bar for every order.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">2. View Live Timeline &amp; Admin Revisions</h3>
              <p>
                Click <strong>Track Shipment</strong> on any row to inspect completed milestones, vessel updates, and remarks. If port administration proposes a route or rate adjustment, click <strong>Review Offer</strong> directly from the table.
              </p>
            </div>
            <div className="manual-substep">
              <h3 className="substep-title">3. Real-Time Dispatch Notifications</h3>
              <p>
                Check the <strong>Notifications</strong> tab whenever bookings are approved, revised, cancelled, or reach a new vessel milestone.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION E: Frequently Asked Questions (FAQ) */}
        <section className="manual-section-card" id="section-e">
          <h2 className="section-title">E. Frequently Asked Questions (FAQ)</h2>
          <div className="section-body faq-body">
            <div className="faq-item">
              <h4 className="faq-q">Q: Do I need to sign in to check shipping rates?</h4>
              <p className="faq-a">
                No. Guests can freely search port pairs, compare routes, and inspect freight estimates. Sign in only when booking a shipment or viewing <strong>My Quotations</strong> and <strong>Track Shipment</strong>.
              </p>
            </div>

            <div className="faq-item">
              <h4 className="faq-q">Q: Where do I find my commercial PDF quotation receipt?</h4>
              <p className="faq-a">
                Open <strong>My Quotations</strong> in the top navbar and click <strong>Download PDF</strong> on any record.
              </p>
            </div>

            <div className="faq-item">
              <h4 className="faq-q">Q: How do I contact the SeaRoute freight operations team?</h4>
              <p className="faq-a">
                Visit the <strong>Contact Us</strong> page from the navbar to submit a rate, tracking, billing, or partnership inquiry, email{' '}
                <a href="mailto:support@adminsearoute.com" style={{ color: '#1769AA', fontWeight: 600 }}>
                  support@adminsearoute.com
                </a>, or call +1 (800) 555-0194.
              </p>
            </div>
          </div>
        </section>

        {/* Bottom Action */}
        <div className="manual-footer-action">
          <button type="button" className="btn-primary" onClick={onBackToHome}>
            Return to Homepage
          </button>
        </div>
      </div>
    </div>
  );
}
