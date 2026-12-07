import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';

function CancelShipmentModalContent({
  shipment,
  mode = 'cancel',
  isAdmin = false,
  loading = false,
  error = '',
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState('');
  const isReject = mode === 'reject';

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setValidationError(
        isReject
          ? 'Please write a rejection reason or message before confirming.'
          : 'Please write a cancellation reason or message before confirming.'
      );
      return;
    }
    setValidationError('');
    await onConfirm(trimmed);
  };

  const activeError = validationError || error;

  const modalTitle = isReject
    ? 'Reject Shipment Request'
    : isAdmin
      ? 'Cancel Shipment (Admin)'
      : 'Cancel Consignment';

  const fieldLabel = isReject ? 'Rejection Reason / Message' : 'Cancellation Reason / Message';

  const placeholderText = isReject
    ? 'Enter reason for rejecting this booking (e.g., Capacity constraints, unserviceable cargo, documentation issue)...'
    : isAdmin
      ? 'Enter official reason (e.g., Vessel schedule disruption, customs hold, shipper request)...'
      : 'Enter your reason for cancelling this shipment...';

  const keepLabel = isReject ? 'Keep Pending' : 'Keep Shipment';
  const confirmLabel = isReject
    ? (loading ? 'Rejecting...' : 'Confirm Rejection')
    : (loading ? 'Cancelling...' : 'Confirm Cancellation');

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (!loading && e.target.classList.contains('modal-backdrop')) {
          onClose();
        }
      }}
    >
      <div className="modal-dialog modal-dialog-compact" role="dialog" aria-modal="true" aria-labelledby="cancel-modal-title">
        <div className="modal-header">
          <div>
            <h3 id="cancel-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#B91C1C' }}>
              <AlertTriangle size={18} />
              <span>{modalTitle}</span>
            </h3>
            <div className="modal-subtitle">
              Booking ID:{' '}
              <span className="font-mono font-bold text-navy">{shipment.booking_id}</span>
              {shipment.origin && shipment.destination && (
                <span>
                  {' '}
                  • {shipment.origin} → {shipment.destination}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => !loading && onClose()}
            disabled={loading}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          {activeError && <div className="alert-banner alert-danger">{activeError}</div>}

          <div className="form-group mb-0">
            <label htmlFor="cancel-reason-input">
              {fieldLabel} <span style={{ color: '#DC2626' }}>*</span>
            </label>
            <textarea
              id="cancel-reason-input"
              className="input-field dispatch-remarks-input"
              rows={3}
              placeholder={placeholderText}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (validationError && e.target.value.trim()) {
                  setValidationError('');
                }
              }}
              disabled={loading}
              autoFocus
            />
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={loading}
            >
              {keepLabel}
            </button>
            <button
              type="submit"
              className="btn-danger"
              disabled={loading || !reason.trim()}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CancelShipmentModal({
  isOpen,
  shipment,
  mode = 'cancel',
  isAdmin = false,
  loading = false,
  error = '',
  onClose,
  onConfirm,
}) {
  if (!isOpen || !shipment) return null;

  return (
    <CancelShipmentModalContent
      key={`${mode}-${shipment.booking_id}`}
      shipment={shipment}
      mode={mode}
      isAdmin={isAdmin}
      loading={loading}
      error={error}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
