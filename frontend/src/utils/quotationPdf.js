/**
 * Generates a standards-compliant PDF 1.4 commercial freight quotation document
 * directly in the browser without external dependencies and triggers download.
 */

function escapePdfText(str) {
  return String(str ?? '')
    .replace(/→/g, '->')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmtUsd(val) {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(iso) {
  if (!iso) return 'Pending Admin Approval';
  let normalized = String(iso).trim();
  if (!normalized.includes('T') && normalized.includes(' ')) {
    normalized = normalized.replace(' ', 'T');
  }
  if (!normalized.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(normalized)) {
    normalized = `${normalized}Z`;
  }
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildPdfBytes(linesStream) {
  const encoder = new TextEncoder();
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${encoder.encode(linesStream).length} >>\nstream\n${linesStream}endstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const chunks = [encoder.encode(header)];
  const offsets = [0];
  let bytePos = chunks[0].length;

  for (const objStr of objects) {
    offsets.push(bytePos);
    const bytes = encoder.encode(objStr);
    chunks.push(bytes);
    bytePos += bytes.length;
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  chunks.push(encoder.encode(xref + trailer));
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const result = new Uint8Array(totalLen);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.length;
  }
  return result;
}

export function downloadQuotationPdf(quotation, user = null) {
  const q = quotation || {};
  const qRef = q.quotation_ref || `QT-${new Date().getFullYear()}-${String(q.id || '001').padStart(4, '0')}`;
  const containers = Math.max(1, parseInt(q.containers || 1, 10));
  const unitLabel = containers === 1 ? '1 TEU' : `${containers} TEUs`;
  const ops = [];

  const text = (x, y, str, size = 10, bold = false, rgb = '0.07 0.20 0.34') => {
    ops.push(`${rgb} rg`);
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(str)}) Tj ET`);
  };

  const rect = (x, y, w, h, fillRgb, strokeRgb = null) => {
    ops.push(`${fillRgb} rg`);
    if (strokeRgb) ops.push(`${strokeRgb} RG 0.8 w`);
    ops.push(`${x} ${y} ${w} ${h} re ${strokeRgb ? 'B' : 'f'}`);
  };

  const line = (x1, y1, x2, y2, strokeRgb = '0.84 0.88 0.93') => {
    ops.push(`${strokeRgb} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Top Header Bar
  rect(40, 742, 515, 62, '0.07 0.20 0.34');
  text(58, 779, 'SeaRoute Maritime Brokerage', 17, true, '1 1 1');
  text(58, 759, 'Official Commercial Freight Quotation', 10.5, false, '0.85 0.92 0.98');
  text(395, 783, qRef, 11.5, true, '1 1 1');
  if (q.booking_id) {
    text(395, 768, `Order: ${q.booking_id}`, 8.5, false, '0.85 0.92 0.98');
  }
  const issueLabel = q.approved_at
    ? fmtDate(q.approved_at)
    : (q.booking_status === 'Cancelled' || q.booking_status === 'Rejected' ? q.booking_status : 'Pending Admin Approval');
  text(395, 753, `Issued: ${issueLabel}`, 8.5, false, '0.85 0.92 0.98');

  // Shipper & Route Overview Boxes
  rect(40, 626, 250, 96, '0.97 0.98 1.00', '0.84 0.88 0.93');
  text(54, 704, 'SHIPPER DETAILS', 9, true, '0.09 0.41 0.67');
  text(54, 686, user?.full_name || 'Registered Shipper', 11, true);
  text(54, 670, `Email: ${user?.email || 'N/A'}`, 9.5, false, '0.28 0.35 0.44');
  text(54, 654, `Phone: ${user?.phone || 'N/A'}`, 9.5, false, '0.28 0.35 0.44');
  text(54, 638, `Company: ${user?.company || 'Independent Shipper'}`, 9.5, false, '0.28 0.35 0.44');

  rect(305, 626, 250, 96, '0.97 0.98 1.00', '0.84 0.88 0.93');
  text(319, 704, 'CORRIDOR & CARGO SUMMARY', 9, true, '0.09 0.41 0.67');
  text(319, 686, `${q.origin || ''} -> ${q.destination || ''}`, 11, true);
  text(319, 670, `Route ID: ${q.route_id || 'N/A'} (${q.route_type || 'Standard'})`, 9.5, false, '0.28 0.35 0.44');
  text(319, 654, `Transit: ${q.transit_days || 0} Days | Distance: ${Number(q.distance_nm || 0).toLocaleString()} NM`, 9.5, false, '0.28 0.35 0.44');
  text(319, 638, `Cargo: ${q.cargo_type || 'Dry Container'} (${unitLabel})`, 9.5, false, '0.28 0.35 0.44');

  // Transshipment notice if applicable
  let cursorY = 602;
  if (Number(q.transshipments || 0) > 0 || (q.intermediate_port && String(q.intermediate_port).trim())) {
    const hub = q.intermediate_port ? `${q.intermediate_port}` : `${q.transshipments} intermediate stop(s)`;
    text(40, cursorY, `Routing Note: Includes transshipment stop via ${hub}.`, 9.5, false, '0.09 0.41 0.67');
    cursorY -= 24;
  }

  // Itemized Surcharge Breakdown Table Header
  text(40, cursorY, 'ITEMIZED FREIGHT QUOTATION BREAKDOWN (PER TEU)', 10.5, true);
  cursorY -= 12;

  rect(40, cursorY - 24, 515, 24, '0.93 0.96 0.99', '0.84 0.88 0.93');
  text(54, cursorY - 16, 'Charge Component', 9.5, true);
  text(255, cursorY - 16, 'Description', 9.5, true);
  text(468, cursorY - 16, 'Amount (USD)', 9.5, true);

  const rows = [
    ['Base Ocean Freight', 'Standard ocean shipping rate per TEU', fmtUsd(q.base_freight_usd)],
    ['Fuel Surcharge', 'Marine bunker fuel expense adjustment', fmtUsd(q.fuel_surcharge_usd)],
    ['Port Handling Charges', 'Origin & destination terminal handling fees', fmtUsd(q.port_charge_usd)],
    ['Route Risk Surcharge', 'Corridor security & maritime risk coverage', fmtUsd(q.risk_surcharge_usd)],
    ['Commercial Service Charge', 'Platform booking & freight coordination fee', `+${fmtUsd(q.commercial_service_charge_usd)}`],
  ];

  let rowY = cursorY - 24;
  for (const [name, desc, amt] of rows) {
    rect(40, rowY - 28, 515, 28, '1 1 1', '0.88 0.91 0.95');
    text(54, rowY - 18, name, 9.5, true);
    text(255, rowY - 18, desc, 9, false, '0.36 0.43 0.52');
    text(472, rowY - 18, amt, 9.5, true);
    rowY -= 28;
  }

  // Price Summary Card
  const sumY = rowY - 78;
  rect(40, sumY, 515, 62, '0.94 0.97 1.00', '0.45 0.69 0.89');
  text(58, sumY + 38, 'Price per TEU', 9, false, '0.35 0.42 0.50');
  text(58, sumY + 18, fmtUsd(q.price_per_container_usd), 14, true);

  text(180, sumY + 25, 'x', 13, true, '0.45 0.53 0.62');

  text(215, sumY + 38, 'Container Quantity', 9, false, '0.35 0.42 0.50');
  text(215, sumY + 18, unitLabel, 14, true);

  text(390, sumY + 39, 'TOTAL PRICE', 9, true, '0.09 0.41 0.67');
  text(390, sumY + 15, `${fmtUsd(q.total_quotation_usd)} USD`, 17, true, '0.05 0.24 0.38');

  // Terms & Footer
  line(40, 104, 555, 104);
  text(40, 86, 'Notes & Validity:', 9, true);
  text(40, 72, '1. This commercial quotation is an estimated freight offer subject to vessel space & carrier booking approval.', 8.5, false, '0.36 0.43 0.52');
  text(40, 59, '2. All amounts are quoted in US Dollars (USD) based on selected container quantity and corridor routing.', 8.5, false, '0.36 0.43 0.52');
  text(40, 42, 'SeaRoute - Agentic Maritime Brokerage Platform | Generated Electronically', 8, false, '0.50 0.58 0.68');

  const pdfBytes = buildPdfBytes(ops.join('\n') + '\n');
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `SeaRoute-Quotation-${qRef}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
