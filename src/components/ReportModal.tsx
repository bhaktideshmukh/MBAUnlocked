'use client';

import { useEffect, useState, useRef } from 'react';
import { X, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  REPORT_CATEGORIES,
  REPORT_MESSAGE_MAX_LENGTH,
  validateReportInput,
} from '@/lib/validation';
import { extractApiErrorMessage } from '@/lib/api-error-client';
import styles from './ReportModal.module.css';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  transcriptId: string;
  collegeId: string;
  collegeName?: string;
}

export default function ReportModal({
  open,
  onClose,
  transcriptId,
  collegeId,
  collegeName,
}: ReportModalProps) {
  const [category, setCategory] = useState('');
  const [message, setMessage] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => categoryRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitting]);

  if (!open) return null;

  const resetAndClose = () => {
    setCategory('');
    setMessage('');
    setReporterEmail('');
    setFieldErrors({});
    setFormError('');
    setSubmittedId(null);
    onClose();
  };

  const submitPayload = async () => {
    setFormError('');
    setFieldErrors({});

    const payload = {
      transcriptId,
      collegeId,
      category,
      message,
      reporterEmail,
    };

    const clientCheck = validateReportInput(payload);
    if (!clientCheck.valid) {
      setFieldErrors(clientCheck.fieldErrors);
      setFormError(clientCheck.formError || 'Please fix the highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) {
        const nestedFieldErrors = data?.error?.fieldErrors || data?.fieldErrors;
        if (nestedFieldErrors && typeof nestedFieldErrors === 'object') {
          setFieldErrors(nestedFieldErrors);
        }
        setFormError(
          extractApiErrorMessage(data, 'Could not save your report right now. Please try again.')
        );
        return;
      }

      setSubmittedId(data.id);
    } catch {
      setFormError('Network error while submitting your report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitPayload();
  };

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`report-title-${transcriptId}`}
      >
        <div className={styles.header}>
          <div>
            <h3 id={`report-title-${transcriptId}`}>Report / suggest a correction</h3>
            <p className={styles.subtitle}>
              {collegeName ? `${collegeName} transcript` : 'Transcript'} — help us keep data accurate.
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={submittedId ? resetAndClose : onClose}
            aria-label="Close report dialog"
            disabled={submitting}
          >
            <X size={20} />
          </button>
        </div>

        {submittedId ? (
          <div className={styles.successBox}>
            <CheckCircle2 size={36} color="#4ade80" />
            <h4>Report saved for review</h4>
            <p>
              Thank you! Your report has been saved and queued for review by our team.
            </p>
            <p style={{ fontSize: '0.78rem' }}>Reference ID: <code>{submittedId}</code></p>
            <button type="button" className="btn btn-primary" onClick={resetAndClose} style={{ marginTop: '0.5rem' }}>
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className={styles.form}>
            {formError && (
              <div className={styles.bannerError} role="alert">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <AlertCircle size={16} />
                  <span>{formError}</span>
                </div>
              </div>
            )}

            <div className={styles.field}>
              <label htmlFor={`report-cat-${transcriptId}`}>
                Reason category <span style={{ color: 'var(--accent-secondary)' }}>*</span>
              </label>
              <select
                ref={categoryRef}
                id={`report-cat-${transcriptId}`}
                name="category"
                className={`input-field ${fieldErrors.category ? styles.inputError : ''}`}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  if (fieldErrors.category) {
                    setFieldErrors((prev) => ({ ...prev, category: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.category)}
                aria-describedby={fieldErrors.category ? `report-cat-err-${transcriptId}` : undefined}
              >
                <option value="">Select a reason</option>
                {REPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {fieldErrors.category && (
                <p id={`report-cat-err-${transcriptId}`} className={styles.fieldError} role="alert">
                  {fieldErrors.category}
                </p>
              )}
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor={`report-msg-${transcriptId}`}>
                  Details / suggested correction <span style={{ color: 'var(--accent-secondary)' }}>*</span>
                </label>
                <span className={styles.counter}>
                  {message.length}/{REPORT_MESSAGE_MAX_LENGTH}
                </span>
              </div>
              <textarea
                id={`report-msg-${transcriptId}`}
                name="message"
                rows={4}
                maxLength={REPORT_MESSAGE_MAX_LENGTH}
                className={`input-field ${fieldErrors.message ? styles.inputError : ''}`}
                placeholder="Tell us what is wrong or what should be updated (at least 10 characters)..."
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (fieldErrors.message) {
                    setFieldErrors((prev) => ({ ...prev, message: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.message)}
                aria-describedby={fieldErrors.message ? `report-msg-err-${transcriptId}` : undefined}
                style={{ resize: 'vertical' }}
              />
              {fieldErrors.message && (
                <p id={`report-msg-err-${transcriptId}`} className={styles.fieldError} role="alert">
                  {fieldErrors.message}
                </p>
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor={`report-email-${transcriptId}`}>Your email (optional)</label>
              <input
                id={`report-email-${transcriptId}`}
                type="email"
                name="reporterEmail"
                className={`input-field ${fieldErrors.reporterEmail ? styles.inputError : ''}`}
                placeholder="you@example.com"
                value={reporterEmail}
                onChange={(e) => {
                  setReporterEmail(e.target.value);
                  if (fieldErrors.reporterEmail) {
                    setFieldErrors((prev) => ({ ...prev, reporterEmail: '' }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.reporterEmail)}
                aria-describedby={`report-email-hint-${transcriptId}`}
              />
              <p id={`report-email-hint-${transcriptId}`} className={styles.hint}>
                Never displayed publicly. Only used if we need to follow up on this correction.
              </p>
              {fieldErrors.reporterEmail && (
                <p className={styles.fieldError} role="alert">
                  {fieldErrors.reporterEmail}
                </p>
              )}
            </div>

            <p className={styles.hint}>
              Reports are <strong>not strictly anonymous</strong>: your IP address is stored to enforce
              a daily rate limit of 10 reports per IP, and your email (if provided) is stored privately.
              See our{' '}
              <a href="/moderation" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                Moderation
              </a>{' '}
              and{' '}
              <a href="/privacy" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                Privacy Notice
              </a>
              .
            </p>

            <div className={styles.actions}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Sending...
                  </>
                ) : formError && !Object.keys(fieldErrors).length ? (
                  'Retry Report'
                ) : (
                  'Submit Report'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
