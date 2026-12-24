import React from 'react';
import { CheckCircle2, AlertTriangle, Clock, XCircle } from 'lucide-react';

export default function DocumentVerificationProgress({ summary, compact = false }) {
  if (!summary || !Array.isArray(summary.progress_stages)) return null;

  return (
    <div className={`doc-progress-tracker ${compact ? 'is-compact' : ''}`}>
      <div className="dpt-steps-row" role="list" aria-label="Document and booking verification progress">
        {summary.progress_stages.map((st, idx) => {
          const isWarn = Boolean(st.is_warning && st.active);
          const isRej = Boolean(st.is_rejected);
          const stateCls = isRej
            ? 'is-rejected'
            : isWarn
            ? 'is-warning'
            : st.active
            ? 'is-active'
            : st.completed
            ? 'is-completed'
            : 'is-pending';

          return (
            <React.Fragment key={st.key}>
              <div className={`dpt-step ${stateCls}`} role="listitem">
                <span className="dpt-step-icon">
                  {isRej ? (
                    <XCircle size={13} />
                  ) : isWarn ? (
                    <AlertTriangle size={13} />
                  ) : st.completed ? (
                    <CheckCircle2 size={13} />
                  ) : (
                    <Clock size={13} />
                  )}
                </span>
                <span className="dpt-step-label">{st.label}</span>
              </div>
              {idx < summary.progress_stages.length - 1 && (
                <div className={`dpt-connector ${st.completed ? 'is-done' : ''}`} />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {!compact && summary.action_message && (
        <div
          className={`dpt-action-msg ${
            summary.rejected_count > 0 || summary.missing_expected_count > 0
              ? 'tone-warning'
              : summary.document_verification_status === 'DOCUMENTS_APPROVED'
              ? 'tone-approved'
              : 'tone-info'
          }`}
        >
          {summary.action_message}
        </div>
      )}
    </div>
  );
}
