import React, { useRef, useState } from 'react';
import {
  FileText,
  UploadCloud,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  Download,
  History,
} from 'lucide-react';

export function formatFileSize(bytes) {
  const b = Number(bytes || 0);
  if (!b) return '0 KB';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export async function validateClientPdf(file, maxMb = 10) {
  if (!file) return 'Please select a PDF file.';
  const nameLow = String(file.name || '').toLowerCase();
  if (!nameLow.endsWith('.pdf')) {
    return `"${file.name}" is not a PDF file. Only .pdf documents are allowed.`;
  }
  if (file.size <= 0) {
    return `"${file.name}" is empty.`;
  }
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size > maxBytes) {
    return `"${file.name}" exceeds the ${maxMb} MB maximum file size limit.`;
  }
  try {
    const headerBuf = await file.slice(0, 1024).arrayBuffer();
    const headerStr = new TextDecoder('latin1').decode(headerBuf);
    if (!headerStr.includes('%PDF-')) {
      return `"${file.name}" does not have a valid %PDF- file signature.`;
    }
  } catch {
    // Allow backend validation to inspect if browser slice read fails
  }
  return '';
}

export function getDocStatusBadgeMeta(status) {
  const st = String(status || 'NOT_UPLOADED').toUpperCase();
  switch (st) {
    case 'ADMIN_APPROVED':
      return { label: 'Approved', tone: 'approved', Icon: CheckCircle2 };
    case 'REJECTED':
      return { label: 'Action Required', tone: 'rejected', Icon: XCircle };
    case 'NEEDS_REVIEW':
    case 'PROCESSING':
    case 'UPLOADED':
      return { label: 'Under Review', tone: 'review', Icon: Clock };
    case 'NOT_REQUIRED':
      return { label: 'Not Required', tone: 'neutral', Icon: CheckCircle2 };
    case 'READY_TO_UPLOAD':
      return { label: 'Ready', tone: 'staged', Icon: FileText };
    case 'UPLOADING':
      return { label: 'Uploading...', tone: 'review', Icon: Clock };
    case 'ERROR':
      return { label: 'Upload Failed', tone: 'rejected', Icon: XCircle };
    default:
      return { label: 'Not Uploaded', tone: 'neutral', Icon: UploadCloud };
  }
}

export default function PdfUploadCard({
  documentType,
  label,
  shortDesc,
  laterStage = false,
  // Mode 1 (staged booking upload)
  stagedFile = null,
  uploadProgress = null,
  uploadError = '',
  uploadState = '',
  onSelectFile,
  onRemoveFile,
  // Mode 2 (persisted booking document record)
  persistedDoc = null,
  onUploadImmediate,
  onPreviewDoc,
  onDownloadDoc,
  disabled = false,
  maxMb = 10,
}) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [localError, setLocalError] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  const isPersisted = Boolean(persistedDoc);
  const adminStatus = persistedDoc
    ? String(persistedDoc.admin_status || 'NOT_UPLOADED').toUpperCase()
    : uploadState || (stagedFile ? 'READY_TO_UPLOAD' : 'NOT_UPLOADED');

  const statusMeta = getDocStatusBadgeMeta(
    uploadState === 'UPLOADING' || uploadState === 'ERROR' || uploadState === 'UPLOADED'
      ? uploadState
      : adminStatus
  );
  const StatusIcon = statusMeta.Icon;

  const hasFileInfo = isPersisted
    ? Number(persistedDoc.version || 0) > 0 && Boolean(persistedDoc.original_filename)
    : Boolean(stagedFile);

  const displayFilename = isPersisted
    ? persistedDoc.original_filename
    : stagedFile?.name || '';
  const displaySize = isPersisted
    ? formatFileSize(persistedDoc.file_size_bytes)
    : formatFileSize(stagedFile?.size);

  const handlePickedFile = async (file) => {
    setLocalError('');
    if (!file || disabled) return;
    const err = await validateClientPdf(file, maxMb);
    if (err) {
      setLocalError(err);
      return;
    }
    if (onUploadImmediate) {
      onUploadImmediate(documentType, file);
    } else if (onSelectFile) {
      onSelectFile(documentType, file);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (disabled) return;
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) handlePickedFile(dropped);
  };

  const errorText = uploadError || localError;
  const showStatusBadge = isPersisted || adminStatus !== 'NOT_UPLOADED';

  const canUploadOrReplace =
    !disabled &&
    adminStatus !== 'ADMIN_APPROVED' &&
    adminStatus !== 'NOT_REQUIRED';

  const versionsList = Array.isArray(persistedDoc?.versions) ? persistedDoc.versions : [];

  return (
    <div className={`pdf-upload-card tone-${statusMeta.tone}`}>
      <div className="puc-header">
        <div className="puc-title-block">
          <div className="puc-title-row">
            <span className="puc-name">{label}</span>
            {laterStage && (
              <span className="puc-req-tag is-later">Issued Later</span>
            )}
          </div>
          <p className="puc-desc">{shortDesc}</p>
        </div>

        {showStatusBadge && (
          <span className={`doc-ver-badge tone-${statusMeta.tone}`}>
            <StatusIcon size={13} />
            <span>{statusMeta.label}</span>
          </span>
        )}
      </div>

      {/* Persisted Review Comment / Action Needed Note (without exposing internal staff identities) */}
      {isPersisted && persistedDoc.admin_comment && (
        <div className={`puc-admin-comment ${adminStatus === 'REJECTED' ? 'is-rejected' : ''}`}>
          <strong>
            {adminStatus === 'REJECTED' ? 'Update Needed:' : 'Review Note:'}
          </strong>{' '}
          {persistedDoc.admin_comment}
        </div>
      )}

      {/* Uploaded / Staged File Info Row */}
      {hasFileInfo && (
        <div className="puc-file-pill">
          <div className="puc-file-meta">
            <FileText size={16} className="puc-file-ico" />
            <div>
              <div className="puc-filename">
                {displayFilename}
              </div>
              <div className="puc-filesize">
                {displaySize}
                {isPersisted && persistedDoc.uploaded_at && (
                  <span> • Uploaded {new Date(persistedDoc.uploaded_at).toLocaleString()}</span>
                )}
              </div>
            </div>
          </div>

          <div className="puc-file-actions">
            {isPersisted && Number(persistedDoc.id) > 0 && (
              <>
                <button
                  type="button"
                  className="btn-outline btn-xs"
                  onClick={() => onPreviewDoc && onPreviewDoc(persistedDoc)}
                  title="Preview PDF"
                >
                  <Eye size={13} />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  className="btn-outline btn-xs"
                  onClick={() => onDownloadDoc && onDownloadDoc(persistedDoc)}
                  title="Download PDF"
                >
                  <Download size={13} />
                </button>
              </>
            )}

            {!isPersisted && onRemoveFile && !disabled && (
              <button
                type="button"
                className="btn-outline-danger btn-xs"
                onClick={() => onRemoveFile(documentType)}
                title="Remove file before submission"
              >
                <Trash2 size={13} />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Upload Progress Bar */}
      {uploadProgress !== null && uploadProgress !== undefined && (
        <div className="puc-progress-wrap" aria-label="Upload progress">
          <div className="puc-progress-track">
            <div className="puc-progress-fill" style={{ width: `${Math.min(100, Math.max(0, uploadProgress))}%` }} />
          </div>
          <span className="puc-progress-pct">{uploadProgress}%</span>
        </div>
      )}

      {/* Drag and Drop / Upload PDF Control */}
      {canUploadOrReplace && (
        <div
          className={`puc-dropzone ${dragActive ? 'is-drag-active' : ''} ${hasFileInfo ? 'is-compact' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!disabled) setDragActive(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragActive(false);
          }}
          onDrop={handleDrop}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) handlePickedFile(f);
            }}
          />
          <div className="puc-dropzone-inner">
            <span className="puc-drop-hint">
              {hasFileInfo
                ? (adminStatus === 'REJECTED'
                    ? 'Drop updated PDF or upload replacement'
                    : 'Drop a new PDF to replace')
                : 'Drop PDF here or choose file'}
            </span>
            <button
              type="button"
              className="btn-secondary btn-xs puc-upload-btn"
              disabled={disabled}
              onClick={() => inputRef.current && inputRef.current.click()}
            >
              {hasFileInfo ? <RefreshCw size={13} /> : <UploadCloud size={13} />}
              <span>
                {hasFileInfo
                  ? (adminStatus === 'REJECTED' ? 'Upload Replacement PDF' : 'Replace PDF')
                  : 'Upload PDF'}
              </span>
            </button>
          </div>
        </div>
      )}

      {errorText && <div className="puc-error-msg">{errorText}</div>}

      {/* Previous Version History (Preserved for Admin & Shipper Audit Trail) */}
      {isPersisted && versionsList.length > 1 && (
        <div className="puc-history-section">
          <button
            type="button"
            className="puc-history-toggle"
            onClick={() => setShowHistory((p) => !p)}
          >
            <History size={13} />
            <span>{showHistory ? 'Hide Version History' : `View Previous Versions (${versionsList.length})`}</span>
          </button>
          {showHistory && (
            <ul className="puc-history-list">
              {versionsList.map((v) => (
                <li key={v.id} className="puc-history-item">
                  <div>
                    <span className="puc-ver-pill">v{v.version}</span>{' '}
                    <strong>{v.original_filename}</strong> ({formatFileSize(v.file_size_bytes)})
                    <div className="text-muted text-xs">
                      Status: {v.admin_status}
                      {v.admin_comment ? ` • "${v.admin_comment}"` : ''}
                      {v.uploaded_at ? ` • ${new Date(v.uploaded_at).toLocaleString()}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-outline btn-xs"
                    onClick={() => onDownloadDoc && onDownloadDoc(v)}
                  >
                    <Download size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
