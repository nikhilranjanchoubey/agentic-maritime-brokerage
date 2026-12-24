/**
 * Generates a clean, authentic PDF 1.4 Commercial Freight Receipt & Quotation
 * styled like an official ocean carrier commercial invoice (crisp white paper,
 * hairline dividers, tabular charge ledger, fine-nib signatory ink, subtle
 * translucent port authority seal, and verification barcode).
 * Zero external dependencies.
 */

function escapePdfText(str) {
  return String(str ?? '')
    .replace(/→/g, '->')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function cleanText(str) {
  return String(str ?? '')
    .replace(/→/g, '->')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function fmtUsd(val) {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(iso) {
  if (!iso) return 'Pending Review';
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

function fmtShortDate(iso) {
  if (!iso) return new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
  let normalized = String(iso).trim();
  if (!normalized.includes('T') && normalized.includes(' ')) {
    normalized = normalized.replace(' ', 'T');
  }
  if (!normalized.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(normalized)) {
    normalized = `${normalized}Z`;
  }
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
}

function approxTextWidth(str, fontSize = 10, bold = false) {
  const s = cleanText(str);
  let w = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if ('ilIj.,:;|!\' '.includes(ch)) w += 0.28;
    else if ('mwMW@%&'.includes(ch)) w += 0.84;
    else if (ch >= 'A' && ch <= 'Z') w += 0.67;
    else if (ch >= '0' && ch <= '9') w += 0.56;
    else w += 0.52;
  }
  return w * fontSize * (bold ? 1.05 : 1.0);
}

function truncateToWidth(str, maxWidthPt, fontSize = 9, bold = false) {
  const raw = cleanText(str);
  if (approxTextWidth(raw, fontSize, bold) <= maxWidthPt) return raw;
  let cut = raw;
  while (cut.length > 3 && approxTextWidth(`${cut}...`, fontSize, bold) > maxWidthPt) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

function deterministicCode(seedStr) {
  let h = 2166136261;
  const s = String(seedStr || 'SEAROUTE');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `SR-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 6)}`;
}

function dataUrlToJpegBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 1500);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function createLogoXObject() {
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Crisp white paper background behind rounded corporate emblem
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);

  const img = (await loadImage('/searoute-vessel-real.jpg')) || (await loadImage('/searoute-logo.jpg'));

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(6, 6, size - 12, size - 12, 20);
  ctx.clip();

  if (img) {
    const scale = Math.max(size / img.width, size / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#0D2B4E';
    ctx.fillRect(0, 0, size, size);
  }
  ctx.restore();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, size - 12, size - 12, 20);
  ctx.stroke();

  return {
    width: size,
    height: size,
    bytes: dataUrlToJpegBytes(canvas.toDataURL('image/jpeg', 0.96)),
  };
}

function createBarcodeXObject(codeText) {
  const w = 420;
  const h = 48;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  let x = 8;
  const drawBar = (barW, dark) => {
    if (dark) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(x, 4, barW, 38);
    }
    x += barW;
  };

  drawBar(3, true); drawBar(2, false); drawBar(3, true); drawBar(4, false);
  const seed = String(codeText || 'SEAROUTE');
  for (let i = 0; i < seed.length && x < w - 20; i += 1) {
    const c = seed.charCodeAt(i);
    drawBar(((c % 3) + 1) * 2, true);
    drawBar((((c >> 2) % 2) + 1) * 2, false);
    drawBar((((c >> 4) % 3) + 1) * 2, true);
    drawBar((((c >> 6) % 2) + 1) * 2, false);
  }
  drawBar(3, true); drawBar(2, false); drawBar(3, true);

  return {
    width: w,
    height: h,
    bytes: dataUrlToJpegBytes(canvas.toDataURL('image/jpeg', 0.96)),
  };
}

function drawCurvedText(ctx, text, cx, cy, radius, startAngle, endAngle, inward = false) {
  const chars = text.split('');
  const count = chars.length;
  if (count === 0) return;
  const step = count > 1 ? (endAngle - startAngle) / (count - 1) : 0;

  for (let i = 0; i < count; i += 1) {
    const angle = startAngle + i * step;
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.rotate(angle + (inward ? -Math.PI / 2 : Math.PI / 2));
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
}

function createSignatureAndStampXObject({ statusLabel, statusColor, stampDate, sealCode }) {
  const w = 1120;
  const h = 300;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Crisp pure white paper fill
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  // Fine-nib fountain pen signature positioned cleanly on the left (zero overlap with seal)
  const drawFinePen = (drawPathFn, width = 2.8, ink = '#102A4C') => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    drawPathFn(ctx);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(16, 42, 76, 0.16)';
    ctx.lineWidth = width + 1.4;
    drawPathFn(ctx);
    ctx.stroke();
    ctx.restore();
  };

  // Graceful slanted handwritten initials + surname ("H. Lindqvist")
  drawFinePen((c) => {
    c.beginPath();
    c.moveTo(48, 138);
    c.bezierCurveTo(64, 98, 86, 54, 98, 48);
    c.bezierCurveTo(106, 44, 94, 98, 78, 168);
    c.bezierCurveTo(72, 196, 66, 214, 62, 224);
  }, 3.2);

  drawFinePen((c) => {
    c.beginPath();
    c.moveTo(42, 148);
    c.bezierCurveTo(86, 134, 126, 118, 152, 76);
    c.bezierCurveTo(164, 58, 158, 48, 148, 54);
    c.bezierCurveTo(134, 64, 118, 148, 112, 202);
    c.bezierCurveTo(108, 220, 124, 212, 144, 176);
    c.bezierCurveTo(156, 156, 162, 164, 158, 180);
    c.bezierCurveTo(156, 196, 176, 192, 192, 168);
    c.bezierCurveTo(202, 154, 210, 188, 228, 170);
    c.bezierCurveTo(246, 152, 256, 118, 252, 112);
    c.bezierCurveTo(246, 108, 238, 176, 248, 186);
    c.bezierCurveTo(256, 194, 276, 166, 290, 158);
  }, 2.7);

  drawFinePen((c) => {
    c.beginPath();
    c.moveTo(318, 86);
    c.bezierCurveTo(338, 56, 366, 48, 370, 64);
    c.bezierCurveTo(374, 80, 336, 142, 312, 188);
    c.bezierCurveTo(298, 214, 314, 218, 346, 194);
    c.bezierCurveTo(370, 176, 384, 160, 392, 168);
    c.bezierCurveTo(400, 176, 398, 194, 414, 172);
    c.bezierCurveTo(426, 154, 434, 188, 450, 170);
    c.bezierCurveTo(466, 152, 474, 128, 476, 118);
    c.bezierCurveTo(478, 110, 466, 182, 480, 186);
    c.bezierCurveTo(494, 190, 506, 162, 514, 168);
    c.bezierCurveTo(522, 176, 504, 230, 496, 242);
    c.bezierCurveTo(490, 250, 510, 210, 536, 172);
    c.bezierCurveTo(548, 154, 560, 188, 578, 170);
    c.bezierCurveTo(594, 150, 610, 116, 606, 110);
    c.bezierCurveTo(602, 106, 594, 184, 610, 178);
    c.bezierCurveTo(626, 172, 650, 154, 676, 144);
  }, 2.8);

  // Subtle signature dot & crisp pen flourish underline
  drawFinePen((c) => {
    c.beginPath();
    c.arc(236, 134, 2.2, 0, Math.PI * 2);
  }, 2.5);
  drawFinePen((c) => {
    c.beginPath();
    c.arc(392, 138, 2.2, 0, Math.PI * 2);
  }, 2.5);
  drawFinePen((c) => {
    c.beginPath();
    c.moveTo(584, 130);
    c.lineTo(632, 122);
  }, 2.2);
  drawFinePen((c) => {
    c.beginPath();
    c.moveTo(64, 236);
    c.bezierCurveTo(210, 218, 430, 214, 646, 224);
  }, 1.8, '#1E467A');

  // Realistic subtle corporate rubber stamp cleanly positioned to the right (no overlap)
  const stampLayer = document.createElement('canvas');
  stampLayer.width = w;
  stampLayer.height = h;
  const sctx = stampLayer.getContext('2d');

  const cx = 920;
  const cy = 150;
  const outerR = 122;

  sctx.save();
  sctx.translate(cx, cy);
  sctx.rotate(-0.14);

  const sealNavy = '#1E3A5F';

  sctx.strokeStyle = sealNavy;
  sctx.lineWidth = 4.2;
  sctx.beginPath();
  sctx.arc(0, 0, outerR, 0, Math.PI * 2);
  sctx.stroke();

  sctx.lineWidth = 1.4;
  sctx.beginPath();
  sctx.arc(0, 0, outerR - 8, 0, Math.PI * 2);
  sctx.stroke();

  sctx.save();
  sctx.setLineDash([4, 4]);
  sctx.lineWidth = 1.6;
  sctx.beginPath();
  sctx.arc(0, 0, outerR - 38, 0, Math.PI * 2);
  sctx.stroke();
  sctx.restore();

  sctx.fillStyle = sealNavy;
  sctx.font = 'bold 15px sans-serif';
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  drawCurvedText(sctx, 'SEAROUTE MARITIME LOGISTICS', 0, 0, outerR - 23, -Math.PI * 0.86, -Math.PI * 0.14, false);

  sctx.font = 'bold 13px sans-serif';
  drawCurvedText(sctx, 'PORT ADMIN DESK  -  FMC #048291', 0, 0, outerR - 23, Math.PI * 0.84, Math.PI * 0.16, true);

  sctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  sctx.fillRect(-126, -24, 252, 48);

  sctx.strokeStyle = statusColor;
  sctx.lineWidth = 3.0;
  sctx.strokeRect(-126, -24, 252, 48);

  sctx.lineWidth = 1.0;
  sctx.strokeRect(-121, -19, 242, 38);

  sctx.fillStyle = statusColor;
  sctx.font = 'bold 19px sans-serif';
  sctx.fillText(statusLabel, 0, 1);

  sctx.fillStyle = sealNavy;
  sctx.font = 'bold 11.5px monospace';
  sctx.fillText(stampDate.toUpperCase(), 0, -45);
  sctx.fillText(`REF ${sealCode}`, 0, 45);

  sctx.restore();

  // Authentic light rubber-stamp ink texture
  sctx.save();
  sctx.globalCompositeOperation = 'destination-out';
  sctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  for (let i = 0; i < 360; i += 1) {
    const px = cx - outerR - 20 + ((i * 73) % (outerR * 2 + 40));
    const py = cy - outerR - 10 + ((i * 137) % (outerR * 2 + 20));
    const r = (i % 3) * 0.8 + 0.5;
    sctx.beginPath();
    sctx.arc(px, py, r, 0, Math.PI * 2);
    sctx.fill();
  }
  sctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.drawImage(stampLayer, 0, 0);
  ctx.restore();

  return {
    width: w,
    height: h,
    bytes: dataUrlToJpegBytes(canvas.toDataURL('image/jpeg', 0.96)),
  };
}

function buildPdfBytes(linesStream, images = []) {
  const encoder = new TextEncoder();

  const xObjRefs = images.map((_, idx) => `/Im${idx + 1} ${8 + idx} 0 R`).join(' ');
  const xObjDict = images.length > 0 ? `/XObject << ${xObjRefs} >>` : '';

  const textObjects = [
    encoder.encode('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
    encoder.encode('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'),
    encoder.encode(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> ${xObjDict} >> /Contents 7 0 R >>\nendobj\n`
    ),
    encoder.encode('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'),
    encoder.encode('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'),
    encoder.encode('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n'),
  ];

  const streamBytes = encoder.encode(linesStream);
  const contentHeader = encoder.encode(`7 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
  const contentFooter = encoder.encode('endstream\nendobj\n');
  const contentObj = new Uint8Array(contentHeader.length + streamBytes.length + contentFooter.length);
  contentObj.set(contentHeader, 0);
  contentObj.set(streamBytes, contentHeader.length);
  contentObj.set(contentFooter, contentHeader.length + streamBytes.length);
  textObjects.push(contentObj);

  for (const img of images) {
    const imgHeader = encoder.encode(
      `${1 + textObjects.length} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
    );
    const imgFooter = encoder.encode('\nendstream\nendobj\n');
    const imgObj = new Uint8Array(imgHeader.length + img.bytes.length + imgFooter.length);
    imgObj.set(imgHeader, 0);
    imgObj.set(img.bytes, imgHeader.length);
    imgObj.set(imgFooter, imgHeader.length + img.bytes.length);
    textObjects.push(imgObj);
  }

  const headerBytes = encoder.encode('%PDF-1.4\n');
  const chunks = [headerBytes];
  const offsets = [0];
  let bytePos = headerBytes.length;

  for (const objBytes of textObjects) {
    offsets.push(bytePos);
    chunks.push(objBytes);
    bytePos += objBytes.length;
  }

  const xrefOffset = bytePos;
  let xref = `xref\n0 ${textObjects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= textObjects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${textObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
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

export async function downloadQuotationPdf(quotation, user = null, booking = null) {
  const q = quotation || {};
  const b = booking || {};
  const qRef = q.quotation_ref || `QT-${new Date().getFullYear()}-${String(q.id || '001').padStart(4, '0')}`;
  const bookingId = q.booking_id || b.booking_id || 'N/A';
  const containers = Math.max(1, parseInt(q.containers || b.containers || 1, 10));
  const unitLabel = containers === 1 ? '1 TEU' : `${containers} TEUs`;
  const bookingStatus = String(q.booking_status || b.booking_status || 'Pending').trim();
  const sealCode = deterministicCode(`${qRef}-${bookingId}`);

  // Clean status label & seal tint
  let statusBadgeText = 'UNDER REVIEW';
  let statusBadgeBg = '0.996 0.965 0.89';
  let statusBadgeBorder = '0.85 0.65 0.25';
  let statusBadgeRgb = '0.62 0.34 0.04';
  let stampBannerLabel = 'UNDER REVIEW';
  let stampBannerColor = '#9A4D08';

  if (bookingStatus.toLowerCase() === 'approved') {
    statusBadgeText = 'APPROVED';
    statusBadgeBg = '0.91 0.975 0.935';
    statusBadgeBorder = '0.20 0.62 0.38';
    statusBadgeRgb = '0.07 0.42 0.23';
    stampBannerLabel = 'APPROVED';
    stampBannerColor = '#0E7C47';
  } else if (bookingStatus.toLowerCase() === 'cancelled') {
    statusBadgeText = 'CANCELLED';
    statusBadgeBg = '0.995 0.92 0.92';
    statusBadgeBorder = '0.80 0.28 0.28';
    statusBadgeRgb = '0.68 0.12 0.12';
    stampBannerLabel = 'CANCELLED';
    stampBannerColor = '#B91C1C';
  } else if (bookingStatus.toLowerCase() === 'rejected') {
    statusBadgeText = 'REJECTED';
    statusBadgeBg = '0.995 0.92 0.92';
    statusBadgeBorder = '0.80 0.28 0.28';
    statusBadgeRgb = '0.68 0.12 0.12';
    stampBannerLabel = 'REJECTED';
    stampBannerColor = '#B91C1C';
  } else if (bookingStatus.toLowerCase() === 'revision proposed') {
    statusBadgeText = 'REVISED OFFER';
    stampBannerLabel = 'REVISED OFFER';
  }

  const rawDate = q.approved_at || q.created_at || b.created_at;
  const issueLabel = q.approved_at
    ? fmtDate(q.approved_at)
    : bookingStatus === 'Cancelled' || bookingStatus === 'Rejected'
    ? bookingStatus
    : fmtDate(rawDate);
  const stampDate = fmtShortDate(rawDate);

  const [logoImg, barcodeImg] = await Promise.all([
    createLogoXObject(),
    Promise.resolve(createBarcodeXObject(`${qRef} ${bookingId}`)),
  ]);
  const sigStampImg = createSignatureAndStampXObject({
    statusLabel: stampBannerLabel,
    statusColor: stampBannerColor,
    stampDate,
    sealCode,
  });
  const images = [logoImg, barcodeImg, sigStampImg];

  const ops = [];

  const text = (x, y, str, size = 10, font = 'F1', rgb = '0.10 0.14 0.20') => {
    ops.push(`${rgb} rg`);
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(str)}) Tj ET`);
  };

  const textRight = (rightX, y, str, size = 10, font = 'F1', rgb = '0.10 0.14 0.20') => {
    const raw = cleanText(str);
    const w = approxTextWidth(raw, size, font === 'F2' || font === 'F3');
    text(Math.max(40, rightX - w), y, raw, size, font, rgb);
  };

  const rect = (x, y, w, h, fillRgb, strokeRgb = null, lineW = 0.7) => {
    ops.push(`${fillRgb} rg`);
    if (strokeRgb) ops.push(`${strokeRgb} RG ${lineW} w`);
    ops.push(`${x} ${y} ${w} ${h} re ${strokeRgb ? 'B' : 'f'}`);
  };

  const line = (x1, y1, x2, y2, strokeRgb = '0.84 0.87 0.91', lineW = 0.7) => {
    ops.push(`${strokeRgb} RG ${lineW} w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  const drawImage = (imgIdx, x, y, w, h) => {
    ops.push(`q ${w} 0 0 ${h} ${x} ${y} cm /Im${imgIdx} Do Q`);
  };

  // =========================================================================
  // 1. CLEAN WHITE-PAPER CORPORATE LETTERHEAD (NO HEAVY BANNER)
  // =========================================================================
  // Crisp navy top accent rule
  rect(42, 804, 511, 3.5, '0.07 0.21 0.37');

  // Corporate vessel mark on crisp white paper + official carrier details
  drawImage(1, 42, 744, 46, 46);
  text(98, 777, 'SEAROUTE MARITIME LOGISTICS', 13.5, 'F2', '0.07 0.21 0.37');
  text(98, 764, '18th Floor, One BKC, Bandra Kurla Complex, Mumbai 400051', 7.8, 'F1', '0.38 0.44 0.52');
  text(98, 752, 'support@adminsearoute.com   |   +1 (800) 555-0194   |   FMC OTI #048291', 7.8, 'F1', '0.38 0.44 0.52');

  // Right side: Official Document Title & Reference Block
  textRight(553, 780, 'COMMERCIAL FREIGHT RECEIPT', 12, 'F2', '0.07 0.21 0.37');
  textRight(553, 765, `Receipt No: ${qRef}   |   Order: ${bookingId}`, 8.3, 'F1', '0.26 0.32 0.40');
  textRight(553, 753, `Date Issued: ${truncateToWidth(issueLabel, 175, 8)}`, 8, 'F1', '0.38 0.44 0.52');

  rect(469, 732, 84, 14, statusBadgeBg, statusBadgeBorder, 0.7);
  textRight(547, 736.5, statusBadgeText, 6.8, 'F2', statusBadgeRgb);

  // Subtle verification barcode beneath letterhead left
  drawImage(2, 42, 725, 118, 15);
  text(168, 729, `REF: ${sealCode}   |   CURRENCY: USD ($)   |   TERMS: NET ON B/L`, 7.3, 'F1', '0.45 0.51 0.59');

  line(42, 718, 553, 718, '0.78 0.83 0.89', 0.9);

  // =========================================================================
  // 2. CUSTOMER DETAILS & VOYAGE INFORMATION (CLEAN TABULAR TWO-COLUMN LAYOUT)
  // =========================================================================
  const customerName = b.shipper_name || user?.full_name || 'Registered Customer';
  const customerCompany = user?.company || 'Independent Account';
  const customerEmail = b.contact_email || user?.email || 'N/A';
  const customerPhone = b.contact_phone || user?.phone || 'N/A';
  const pickupAddr = b.pickup_address || user?.address || `${q.origin || 'Origin'} Port`;
  const deliveryAddr = b.delivery_address || `${q.destination || 'Destination'} Port`;

  // Left Column: Customer Details
  text(42, 697, 'CUSTOMER DETAILS', 8, 'F2', '0.38 0.45 0.54');
  line(42, 691, 282, 691, '0.88 0.91 0.94', 0.6);
  text(42, 675, truncateToWidth(customerName, 236, 10.5, true), 10.5, 'F2', '0.07 0.14 0.23');
  text(42, 661, truncateToWidth(customerCompany, 236, 8.6), 8.6, 'F1', '0.30 0.37 0.46');
  text(42, 648, truncateToWidth(`Tel: ${customerPhone}   |   ${customerEmail}`, 236, 8.3), 8.3, 'F1', '0.30 0.37 0.46');
  text(42, 634, truncateToWidth(`Route Points: ${pickupAddr} -> ${deliveryAddr}`, 236, 8.2), 8.2, 'F1', '0.24 0.31 0.40');

  // Vertical column divider
  line(296, 628, 296, 704, '0.88 0.91 0.94', 0.6);

  // Right Column: Corridor & Cargo Details
  text(312, 697, 'VOYAGE & CARGO DETAILS', 8, 'F2', '0.38 0.45 0.54');
  line(312, 691, 553, 691, '0.88 0.91 0.94', 0.6);
  text(312, 675, truncateToWidth(`${q.origin || ''} -> ${q.destination || ''}`, 238, 10.5, true), 10.5, 'F2', '0.07 0.14 0.23');

  const rawService = `${q.route_type || 'Standard'} Service`;
  const serviceDisplay = Number(q.transshipments || 0) > 0
    ? `${rawService} (Via ${q.intermediate_port || `${q.transshipments} Stop`})`
    : rawService.toLowerCase().includes('direct')
    ? rawService
    : `${rawService} (Direct)`;
  text(312, 661, truncateToWidth(`${serviceDisplay}   |   Incoterm: ${q.incoterm || 'CIF'}`, 238, 8.5), 8.5, 'F1', '0.30 0.37 0.46');
  text(312, 648, `Transit: ${q.transit_days || 0} Days   |   Distance: ${Number(q.distance_nm || 0).toLocaleString()} NM`, 8.5, 'F1', '0.30 0.37 0.46');

  const equipClean = cleanText(q.cargo_type || 'Dry Container').replace(/\s*\([^)]*\)/g, '').trim() || 'Dry Container';
  const cargoLine = b.cargo_desc
    ? `${unitLabel}   |   ${equipClean} (${b.cargo_desc})`
    : `${unitLabel}   |   ${equipClean}`;
  text(312, 634, truncateToWidth(cargoLine, 238, 8.2), 8.2, 'F1', '0.24 0.31 0.40');

  // =========================================================================
  // 3. CUSTOMS & TRADE DECLARATION BAR
  // =========================================================================
  rect(42, 594, 511, 22, '0.972 0.980 0.988', '0.86 0.89 0.93', 0.6);
  const hsText = `HS Code: ${q.hs_code || '8479.89'}`;
  const invText = q.invoice_number ? `Commercial Invoice: ${q.invoice_number}` : 'Commercial Invoice: Declared';
  const incText = `Incoterm: ${q.incoterm || 'CIF'}`;
  const custText = `Customs Screening: ${q.customs_status || 'VALID'}`;
  text(52, 602, `${hsText}    |    ${invText}    |    ${incText}    |    ${custText}`, 8, 'F2', '0.16 0.25 0.36');

  // =========================================================================
  // 4. COMMERCIAL INVOICE LINE ITEMS TABLE (NO HEAVY GRID BOXES)
  // =========================================================================
  text(42, 568, 'ITEMIZED FREIGHT CHARGES (USD)', 8.5, 'F2', '0.07 0.21 0.37');

  // Header band
  rect(42, 542, 511, 20, '0.955 0.968 0.982');
  line(42, 562, 553, 562, '0.07 0.21 0.37', 1.1);
  line(42, 542, 553, 542, '0.78 0.83 0.89', 0.7);
  text(50, 549, 'DESCRIPTION', 7.8, 'F2', '0.24 0.31 0.40');
  textRight(386, 549, 'RATE / TEU', 7.8, 'F2', '0.24 0.31 0.40');
  textRight(454, 549, 'QTY', 7.8, 'F2', '0.24 0.31 0.40');
  textRight(545, 549, 'AMOUNT (USD)', 7.8, 'F2', '0.24 0.31 0.40');

  const perTeu = Number(q.price_per_container_usd || 0);
  const rawBase = Number(q.base_freight_usd || 0);
  const additionalCharges = Math.max(0, Number((perTeu - rawBase).toFixed(2)));
  const dispBase = perTeu > 0 && perTeu < rawBase ? perTeu : rawBase;
  const baseTotal = Number((dispBase * containers).toFixed(2));
  const addlTotal = Number((additionalCharges * containers).toFixed(2));
  const finalTotal = Number(q.total_quotation_usd || (baseTotal + addlTotal));

  const rows = [
    [
      'Ocean Freight - Base Carriage',
      `Container port-to-port ocean freight (${q.origin || ''} to ${q.destination || ''})`,
      fmtUsd(dispBase),
      unitLabel,
      fmtUsd(baseTotal),
    ],
    [
      'Carrier & Terminal Surcharges',
      'Bunker fuel adjustment (BAF), terminal handling & port compliance fees',
      fmtUsd(additionalCharges),
      unitLabel,
      fmtUsd(addlTotal),
    ],
  ];

  let rowY = 542;
  for (let i = 0; i < rows.length; i += 1) {
    const [name, desc, unitRate, qtyStr, lineTotal] = rows[i];
    const rowBottom = rowY - 38;
    text(50, rowY - 15, name, 9.2, 'F2', '0.07 0.14 0.23');
    text(50, rowY - 28, truncateToWidth(desc, 270, 7.8), 7.8, 'F1', '0.42 0.49 0.57');
    textRight(386, rowY - 21, unitRate, 9, 'F1', '0.20 0.26 0.35');
    textRight(454, rowY - 21, qtyStr, 8.8, 'F1', '0.28 0.35 0.44');
    textRight(545, rowY - 21, lineTotal, 9.4, 'F2', '0.07 0.14 0.23');
    line(42, rowBottom, 553, rowBottom, '0.88 0.91 0.94', 0.6);
    rowY = rowBottom;
  }

  // =========================================================================
  // 5. RIGHT-ALIGNED COMMERCIAL INVOICE TOTALS SUMMARY
  // =========================================================================
  const totBlockTop = rowY - 14;
  text(340, totBlockTop, 'Subtotal (Freight & Surcharges)', 8.5, 'F1', '0.38 0.45 0.54');
  textRight(545, totBlockTop, fmtUsd(baseTotal + addlTotal), 8.8, 'F1', '0.16 0.22 0.30');

  text(340, totBlockTop - 16, `Effective Rate (${fmtUsd(perTeu)} x ${unitLabel})`, 8.5, 'F1', '0.38 0.45 0.54');
  textRight(545, totBlockTop - 16, fmtUsd(finalTotal), 8.8, 'F1', '0.16 0.22 0.30');

  line(340, totBlockTop - 25, 553, totBlockTop - 25, '0.78 0.83 0.89', 0.8);

  rect(332, totBlockTop - 54, 221, 25, '0.955 0.968 0.985');
  line(332, totBlockTop - 54, 553, totBlockTop - 54, '0.07 0.21 0.37', 1.2);
  text(340, totBlockTop - 45, 'TOTAL AMOUNT (USD)', 8.5, 'F2', '0.07 0.21 0.37');
  textRight(545, totBlockTop - 46, fmtUsd(finalTotal), 12.5, 'F2', '0.07 0.21 0.37');

  // =========================================================================
  // 6. AUTHENTIC SIGNATURE & OFFICIAL PORT SEAL BLOCK
  // =========================================================================
  const signSectionTop = totBlockTop - 86; // ~366
  line(42, signSectionTop, 553, signSectionTop, '0.86 0.89 0.93', 0.7);

  // Left: Payment, Verification & Billing Support Notes
  text(42, signSectionTop - 18, 'BILLING & DISPATCH VERIFICATION', 8, 'F2', '0.38 0.45 0.54');
  text(42, signSectionTop - 35, 'Electronic commercial freight receipt issued by SeaRoute Maritime', 8, 'F1', '0.26 0.32 0.40');
  text(42, signSectionTop - 48, 'Logistics. Subject to booking acceptance & port customs clearance.', 8, 'F1', '0.26 0.32 0.40');
  text(42, signSectionTop - 67, 'Billing & Dispatch Support: support@adminsearoute.com', 8.2, 'F2', '0.09 0.32 0.55');
  text(42, signSectionTop - 80, '24/7 Operations Desk: +1 (800) 555-0194', 8, 'F1', '0.30 0.37 0.46');

  // Right: Fine Handwritten Signature + Subtle Corporate Stamp (crisp white background)
  text(294, signSectionTop - 18, 'AUTHORIZED SIGNATORY & PORT STAMP', 8, 'F2', '0.38 0.45 0.54');
  drawImage(3, 292, signSectionTop - 98, 261, 70);
  line(294, signSectionTop - 101, 551, signSectionTop - 101, '0.72 0.78 0.84', 0.7);
  text(294, signSectionTop - 113, 'Capt. Henrik Lindqvist  -  Director, Port Dispatch Operations', 7.8, 'F2', '0.14 0.21 0.30');
  text(294, signSectionTop - 124, `Electronically countersigned  |  Verification ${sealCode}  |  ${stampDate}`, 7, 'F1', '0.42 0.49 0.57');

  // =========================================================================
  // 7. COMMERCIAL TERMS & CORPORATE RECEIPT FOOTER
  // =========================================================================
  line(42, 114, 553, 114, '0.86 0.89 0.93', 0.7);
  text(42, 99, 'Terms & Conditions:', 8.2, 'F2', '0.16 0.23 0.32');
  text(42, 86, '1. Rates apply solely to the specified corridor, equipment type, container quantity, and stated Incoterms.', 7.6, 'F1', '0.38 0.45 0.54');
  text(42, 74, '2. All charges are denominated in USD. Direct rate or billing queries to support@adminsearoute.com.', 7.6, 'F1', '0.38 0.45 0.54');

  line(42, 54, 553, 54, '0.84 0.87 0.91', 0.6);
  text(42, 42, `SeaRoute Maritime Logistics   |   Commercial Receipt ${qRef}   |   FMC OTI #048291`, 7.4, 'F1', '0.44 0.50 0.58');
  textRight(553, 42, 'Page 1 of 1', 7.4, 'F2', '0.30 0.37 0.46');

  const pdfBytes = buildPdfBytes(`${ops.join('\n')}\n`, images);
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `SeaRoute-Receipt-${qRef}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
