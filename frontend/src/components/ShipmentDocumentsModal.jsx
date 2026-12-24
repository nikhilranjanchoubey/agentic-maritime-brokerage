import React, { useState, useEffect, useCallback } from 'react';
import { FileUp, ShieldCheck, X, ExternalLink } from 'lucide-react';
import {
  fetchShipmentDocuments,
  uploadShipmentDocument,
  fetchProtectedDocumentBlob,
  updateBookingHsCode,
} from '../services/api';
import PdfUploadCard from './PdfUploadCard';
import DocumentVerificationProgress from './DocumentVerificationProgress';

export default function ShipmentDocumentsModal({ isOpen, bookingId, onClose, onUpdated }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

  const [progressMap, setProgressMap] = useState({});
  const [stateMap, setStateMap] = useState({});
  const [docErrorMap, setDocErrorMap] = useState({});

  const [hsInput, setHsInput] = useState('');
  const [hsSaving, setHsSaving] = useState(false);
  const [hsNotice, setHsNotice] = useState('');

  // Authenticated PDF Preview Modal State
  const [previewDoc, setPreviewDoc] = useState(null);

  const loadDocuments = useCallback(async () => {
    if (!bookingId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchShipmentDocuments(bookingId);
      setData(res);
      setHsInput(res.hs_code || '');
    } catch (err) {
      setError(err.message || 'Failed to load shipment documents.');
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    if (isOpen && bookingId) {
      loadDocuments();
    }
  }, [isOpen, bookingId, loadDocuments]);

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) {
        URL.revokeObjectURL(previewDoc.blobUrl);
      }
    };
  }, [previewDoc]);

  useEffect(() => {
    if (!hsNotice) return;
    const t = setTimeout(() => setHsNotice(''), 5000);
    return () => clearTimeout(t);
  }, [hsNotice]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 5000);
    return () => clearTimeout(t);
  }, [error]);

  if (!isOpen || !bookingId) return null;

  const handleImmediateUpload = async (docType, file) => {
    setDocErrorMap((p) => ({ ...p, [docType]: '' }));
    setStateMap((p) => ({ ...p, [docType]: 'UPLOADING' }));
    setProgressMap((p) => ({ ...p, [docType]: 0 }));

    try {
      await uploadShipmentDocument(bookingId, docType, file, (pct) => {
        setProgressMap((p) => ({ ...p, [docType]: pct }));
      });
      setStateMap((p) => ({ ...p, [docType]: '' }));
      setProgressMap((p) => ({ ...p, [docType]: null }));
      await loadDocuments();
      if (onUpdated) onUpdated();
    } catch (err) {
      setStateMap((p) => ({ ...p, [docType]: 'ERROR' }));
      setProgressMap((p) => ({ ...p, [docType]: null }));
      setDocErrorMap((p) => ({ ...p, [docType]: err.message || 'Upload failed' }));
    }
  };

  const handlePreview = async (doc) => {
    try {
      const { blobUrl, filename } = await fetchProtectedDocumentBlob(doc.id, true);
      setPreviewDoc((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return { title: `${doc.label} — ${doc.original_filename || filename}`, blobUrl };
      });
    } catch (err) {
      setError(err.message || 'Failed to open PDF preview.');
    }
  };

  const handleDownload = async (doc) => {
    try {
      const { blobUrl, filename } = await fetchProtectedDocumentBlob(doc.id, false);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    } catch (err) {
      setError(err.message || 'Failed to download PDF.');
    }
  };

  const handleSaveHsCode = async (e) => {
    e.preventDefault();
    setHsNotice('');
    setError('');
    setHsSaving(true);
    try {
      await updateBookingHsCode(bookingId, hsInput.trim());
      setHsNotice('HS Code updated successfully.');
      await loadDocuments();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message || 'Failed to save HS Code.');
    } finally {
      setHsSaving(false);
    }
  };

  const summary = data?.summary || {};
  const docsList = data?.documents || [];
  const isClosed = ['cancelled', 'rejected'].includes(String(data?.booking_status || '').toLowerCase());

  return (
    <>
      <div
        className="modal-backdrop"
        onClick={(e) => {
          if (e.target.classList.contains('modal-backdrop')) onClose();
        }}
      >
        <div className="modal-dialog modal-dialog-booking enterprise-modal" role="dialog" aria-modal="true" aria-labelledby="ship-docs-modal-title">
        <div className="modal-header booking-modal-sticky-header">
          <div>
            <h3 id="ship-docs-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileUp size={18} color="#1769AA" />
              <span>Shipment Documents</span>
            </h3>
            <p className="modal-subtitle">
              Booking <strong className="font-mono">{bookingId}</strong> • Upload or update shipment PDFs (max {data?.max_file_size_mb || 10} MB each)
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="modal-body booking-modal-scroll-area">
          {error && <div className="alert-banner alert-danger">{error}</div>}
          {hsNotice && <div className="alert-banner alert-success">{hsNotice}</div>}

          {loading ? (
            <div className="loading-state">Loading shipment documents...</div>
          ) : (
            <>
              <DocumentVerificationProgress summary={summary} />

              <div className="booking-section-card">
                <div className="booking-section-heading" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <ShieldCheck size={15} color="#1769AA" />
                    <span>HS Code (Optional)</span>
                  </span>
                  <span className="text-xs text-muted">
                    Incoterm: <strong>{data?.incoterm || 'CIF'}</strong>
                  </span>
                </div>

                <form onSubmit={handleSaveHsCode} className="hs-inline-form">
                  <input
                    type="text"
                    className="input-field font-mono"
                    placeholder="e.g. 8542.31 (optional)"
                    value={hsInput}
                    disabled={isClosed || hsSaving}
                    onChange={(e) => setHsInput(e.target.value)}
                  />
                  <button type="submit" className="btn-secondary btn-sm" disabled={isClosed || hsSaving}>
                    {hsSaving ? 'Saving...' : 'Save HS Code'}
                  </button>
                </form>
              </div>

              <div className="pdf-upload-cards-grid">
                {docsList.map((doc) => {
                  const req = doc.requirement || {};
                  return (
                    <PdfUploadCard
                      key={doc.document_type}
                      documentType={doc.document_type}
                      label={doc.label}
                      shortDesc={req.short_desc || ''}
                      laterStage={Boolean(doc.later_stage)}
                      persistedDoc={doc}
                      uploadProgress={progressMap[doc.document_type]}
                      uploadState={stateMap[doc.document_type] || ''}
                      uploadError={docErrorMap[doc.document_type] || ''}
                      onUploadImmediate={handleImmediateUpload}
                      onPreviewDoc={handlePreview}
                      onDownloadDoc={handleDownload}
                      disabled={isClosed}
                      maxMb={data?.max_file_size_mb || 10}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer booking-modal-sticky-footer">
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
      </div>

      {/* Inline Protected PDF Preview Lightbox (Rendered above Shipment Documents modal) */}
      {previewDoc && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 20000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewDoc(null);
          }}
        >
          <div className="modal-dialog modal-dialog-wide pdf-preview-modal" style={{ zIndex: 20001 }}>
            <div className="modal-header">
              <div className="modal-title" style={{ fontSize: '15px' }}>{previewDoc.title}</div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <a
                  href={previewDoc.blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-outline btn-xs"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ExternalLink size={12} />
                  <span>Open Tab</span>
                </a>
                <button type="button" className="modal-close-btn" onClick={() => setPreviewDoc(null)} aria-label="Close preview">
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="pdf-preview-frame-wrap">
              <iframe title={previewDoc.title} src={previewDoc.blobUrl} className="pdf-preview-iframe" />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
