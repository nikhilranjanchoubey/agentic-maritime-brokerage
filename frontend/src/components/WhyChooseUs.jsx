import React from 'react';
import { Compass, Fuel, FileCheck, PackageCheck } from 'lucide-react';

export default function WhyChooseUs() {
  const points = [
    {
      id: 1,
      title: 'Optimized Shipping Routes',
      desc: 'Intelligent route selection balancing transit time, sailing distance and transshipments.',
      icon: <Compass size={24} strokeWidth={2} />,
      colorClass: 'icon-teal',
    },
    {
      id: 2,
      title: 'Transparent Freight Pricing',
      desc: 'Clear freight costs with itemized surcharges and predictable calculations.',
      icon: <Fuel size={24} strokeWidth={2} />,
      colorClass: 'icon-blue',
    },
    {
      id: 3,
      title: 'Reliable Commercial Quotations',
      desc: 'Structured and consistent commercial quotations generated through multi-agent pricing.',
      icon: <FileCheck size={24} strokeWidth={2} />,
      colorClass: 'icon-navy',
    },
    {
      id: 4,
      title: 'Shipment Visibility',
      desc: 'Monitor shipment progress through defined milestones.',
      icon: <PackageCheck size={24} strokeWidth={2} />,
      colorClass: 'icon-cyan',
    },
  ];

  return (
    <section className="why-choose-section">
      <div className="why-choose-container">
        <h2 className="why-choose-heading">Why Choose SeaRoute</h2>
        <p className="why-choose-subtext">
          Reliable route planning, transparent freight pricing, and end-to-end shipment tracking.
        </p>

        <div className="why-choose-cards-grid mt-3">
          {points.map((p) => (
            <div key={p.id} className="why-card">
              <div className={`why-card-icon-box ${p.colorClass}`}>{p.icon}</div>
              <h3 className="why-card-title">{p.title}</h3>
              <p className="why-card-desc">{p.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
