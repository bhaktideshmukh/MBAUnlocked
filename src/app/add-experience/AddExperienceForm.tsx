'use client';

import { useMemo, useState } from 'react';
import { COLLEGES, CATEGORIES, GENDERS } from '@/lib/data';
import { formatCategoryOptionLabel } from '@/lib/format';
import { detectContactPatterns } from '@/lib/privacy';
import {
  getTodayInIst,
  MIN_INTERVIEW_YEAR,
  PANEL_SIZE_MAX,
  PANEL_SIZE_MIN,
  validateExperienceSubmission,
} from '@/lib/validation';
import styles from './addexperience.module.css';
import { Share2, Loader2, AlertCircle, AlertTriangle, Info } from 'lucide-react';
import Link from 'next/link';
import { addExperienceAction } from './actions';

const PANEL_SIZE_OPTIONS = Array.from(
  { length: PANEL_SIZE_MAX - PANEL_SIZE_MIN + 1 },
  (_, i) => String(PANEL_SIZE_MIN + i)
);

export default function AddExperienceForm({ initialCollegeId = '' }: { initialCollegeId?: string }) {
  const validInitialCollege = COLLEGES.some((c) => c.id === initialCollegeId)
    ? initialCollegeId
    : '';

  const [formData, setFormData] = useState({
    name: '',
    collegeId: validInitialCollege,
    category: '',
    gradField: '',
    gender: '',
    catPercentile: '',
    contactInfo: '',
    anonymous: false,
    hasMasters: false,
    companyName: '',
    verdict: 'Unknown',
    panelSize: '',
    date: '',
    workExperience: '',
    fullText: '',
    consent: false,
  });

  const contactWarning = useMemo(
    () => detectContactPatterns(formData.fullText),
    [formData.fullText]
  );

  const [submitted, setSubmitted] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const maxDateStr = getTodayInIst().dateStr;

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target as HTMLInputElement;
    const checked = (e.target as HTMLInputElement).checked;

    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));

    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});

    const clientCheck = validateExperienceSubmission(formData);
    if (!clientCheck.valid) {
      setFieldErrors(clientCheck.fieldErrors);
      setError(clientCheck.formError || 'Please fix the highlighted fields before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await addExperienceAction(formData, []);
      if (result.error) {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setError(result.error);
      } else {
        setSubmittedId(result.id || null);
        setSubmitted(true);
      }
    } catch {
      setError('Submission failed due to a network error. Please try again. Your entries are still here.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className={styles.container}>
        <div className={styles.successCard}>
          <h2>Thanks — under review</h2>
          <p>
            Your experience has been received and queued for review. It will appear publicly once
            approved so personal details and formatting are checked first.
          </p>
          {submittedId && (
            <p style={{ fontSize: '0.85rem', marginTop: '0.5rem' }}>
              Reference ID: <code>{submittedId}</code>
            </p>
          )}
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap', marginTop: '1.5rem' }}>
            {formData.collegeId && (
              <Link href={`/colleges/${formData.collegeId}/transcripts`} className="btn btn-primary">
                View College Transcripts
              </Link>
            )}
            <Link href="/colleges" className="btn btn-secondary">
              Browse All Colleges
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1>Share Your Experience</h1>
        <p>Give back to the community by sharing your MBA interview transcript.</p>
      </div>

      {error && (
        <div className={styles.formErrorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className={styles.formContainer}>
        {/* Personal Details Section */}
        <section className={styles.formSection}>
          <div className={styles.sectionHeader}>
            <h3>1. Personal Details (Optional)</h3>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                name="anonymous"
                checked={formData.anonymous}
                onChange={handleChange}
              />
              Share anonymously (hide name &amp; contact info)
            </label>
          </div>

          {!formData.anonymous && (
            <div className={styles.grid}>
              <div className={styles.formGroup}>
                <label htmlFor="exp-name">Name</label>
                <input
                  id="exp-name"
                  type="text"
                  name="name"
                  className="input-field"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="Optional"
                />
              </div>
              <div className={styles.formGroup}>
                <label htmlFor="exp-contact">Contact Info (LinkedIn/Email)</label>
                <input
                  id="exp-contact"
                  type="text"
                  name="contactInfo"
                  className="input-field"
                  value={formData.contactInfo}
                  onChange={handleChange}
                  placeholder="linkedin.com/in/your-profile"
                />
              </div>
            </div>
          )}

          <div className={styles.grid}>
            <div className={styles.formGroup}>
              <label htmlFor="exp-category">Category</label>
              <select
                id="exp-category"
                name="category"
                className="input-field"
                value={formData.category}
                onChange={handleChange}
              >
                <option value="">Select Category</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {formatCategoryOptionLabel(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="exp-gender">Gender</label>
              <select
                id="exp-gender"
                name="gender"
                className="input-field"
                value={formData.gender}
                onChange={handleChange}
              >
                <option value="">Select Gender</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {formatCategoryOptionLabel(g)}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="exp-percentile">CAT Percentile (0–100)</label>
              <input
                id="exp-percentile"
                type="text"
                inputMode="decimal"
                name="catPercentile"
                className={`input-field ${fieldErrors.catPercentile ? styles.inputError : ''}`}
                value={formData.catPercentile}
                onChange={handleChange}
                placeholder="e.g. 99.5 (optional)"
                aria-invalid={Boolean(fieldErrors.catPercentile)}
                aria-describedby={fieldErrors.catPercentile ? 'err-catPercentile' : undefined}
              />
              {fieldErrors.catPercentile && (
                <p id="err-catPercentile" className={styles.fieldError} role="alert">
                  {fieldErrors.catPercentile}
                </p>
              )}
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="exp-gradField">Graduation Field</label>
              <input
                id="exp-gradField"
                type="text"
                name="gradField"
                className="input-field"
                value={formData.gradField}
                onChange={handleChange}
                placeholder="e.g. BE in Computer Science"
              />
            </div>
            <div className={styles.formGroup} style={{ justifyContent: 'center' }}>
              <label className={styles.checkboxLabel} style={{ cursor: 'pointer', marginTop: 'auto', marginBottom: '0.25rem' }}>
                <input
                  type="checkbox"
                  name="hasMasters"
                  checked={formData.hasMasters}
                  onChange={handleChange}
                />
                Pursued / Have Master&apos;s Degree
              </label>
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="exp-workEx">Work Experience (Months, 0 if fresher)</label>
              <input
                id="exp-workEx"
                type="text"
                inputMode="numeric"
                name="workExperience"
                className={`input-field ${fieldErrors.workExperience ? styles.inputError : ''}`}
                value={formData.workExperience}
                onChange={handleChange}
                placeholder="e.g. 0 for Fresher, or 24"
                aria-invalid={Boolean(fieldErrors.workExperience)}
                aria-describedby={fieldErrors.workExperience ? 'err-workExperience' : undefined}
              />
              {fieldErrors.workExperience && (
                <p id="err-workExperience" className={styles.fieldError} role="alert">
                  {fieldErrors.workExperience}
                </p>
              )}
            </div>
            <div className={styles.formGroup}>
              <label htmlFor="exp-company">Company Name</label>
              <input
                id="exp-company"
                type="text"
                name="companyName"
                className="input-field"
                value={formData.companyName}
                onChange={handleChange}
                placeholder="e.g. TCS, Amazon (optional)"
              />
            </div>
          </div>
        </section>

        {/* Interview Details Section */}
        <section className={styles.formSection}>
          <div className={styles.sectionHeader}>
            <h3>2. Interview Details</h3>
          </div>
          <div className={styles.grid}>
            <div className={styles.formGroup}>
              <label htmlFor="exp-collegeId">
                College <span style={{ color: 'var(--accent-secondary)' }}>*</span>
              </label>
              <select
                id="exp-collegeId"
                name="collegeId"
                className={`input-field ${fieldErrors.collegeId ? styles.inputError : ''}`}
                value={formData.collegeId}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.collegeId)}
                aria-describedby={fieldErrors.collegeId ? 'err-collegeId' : undefined}
              >
                <option value="">Select College</option>
                {COLLEGES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {fieldErrors.collegeId && (
                <p id="err-collegeId" className={styles.fieldError} role="alert">
                  {fieldErrors.collegeId}
                </p>
              )}
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="exp-verdict">Verdict</label>
              <select
                id="exp-verdict"
                name="verdict"
                className={`input-field ${fieldErrors.verdict ? styles.inputError : ''}`}
                value={formData.verdict}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.verdict)}
              >
                <option value="Converted">Converted</option>
                <option value="Waitlisted">Waitlisted</option>
                <option value="Rejected">Rejected</option>
                <option value="Unknown">Still Waiting</option>
              </select>
              {fieldErrors.verdict && (
                <p className={styles.fieldError} role="alert">
                  {fieldErrors.verdict}
                </p>
              )}
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="exp-panelSize">
                Panel Size <span style={{ color: 'var(--accent-secondary)' }}>*</span>
              </label>
              <select
                id="exp-panelSize"
                name="panelSize"
                className={`input-field ${fieldErrors.panelSize ? styles.inputError : ''}`}
                value={formData.panelSize}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.panelSize)}
                aria-describedby={fieldErrors.panelSize ? 'err-panelSize' : undefined}
              >
                <option value="">Select panel size</option>
                <option value="not-sure">Not sure</option>
                {PANEL_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n} {n === '1' ? 'interviewer' : 'interviewers'}
                  </option>
                ))}
              </select>
              {fieldErrors.panelSize && (
                <p id="err-panelSize" className={styles.fieldError} role="alert">
                  {fieldErrors.panelSize}
                </p>
              )}
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="exp-date">
                Interview Date <span style={{ color: 'var(--accent-secondary)' }}>*</span>
              </label>
              <input
                id="exp-date"
                type="date"
                name="date"
                min={`${MIN_INTERVIEW_YEAR}-01-01`}
                max={maxDateStr}
                className={`input-field ${fieldErrors.date ? styles.inputError : ''}`}
                value={formData.date}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.date)}
                aria-describedby={fieldErrors.date ? 'err-date' : 'hint-date'}
              />
              {fieldErrors.date ? (
                <p id="err-date" className={styles.fieldError} role="alert">
                  {fieldErrors.date}
                </p>
              ) : (
                <p id="hint-date" className={styles.fieldHint}>
                  Actual interview date ({MIN_INTERVIEW_YEAR} to today).
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Full Text Transcript Section */}
        <section className={styles.formSection}>
          <div className={styles.sectionHeader}>
            <h3>
              3. Full Transcript <span style={{ color: 'var(--accent-secondary)' }}>*</span>
            </h3>
            <p className={styles.sectionHint}>
              Share your complete interview experience as a story. Paste it exactly as it happened.
            </p>
          </div>

          <details className={styles.transcriptGuide}>
            <summary className={styles.guideSummary}>View Sample Transcript Format</summary>
            <div className={styles.guideContent}>
              <p>
                A helpful transcript includes your academic profile, the interview panel, the questions and answers, and the final verdict:
              </p>
              <pre className={styles.sampleTranscriptText}>
{`IIM Ahmedabad Feb-15 2025 Transcript

Profile: B.Tech Mechanical Engineering, Male, CAT 99.77, 5 months work ex
Location: New Delhi | Timing: 1:15 PM
AWT: AI progress in healthcare vs unemployment.

Panel: 2 panelists (1M, 1F)

F: Tell me in brief about your company.
Me: Explained my role as a backend engineer.

M: Why MBA after Mechanical Engineering?
Me: Discussed my shift toward analytics and product strategy.

Verdict: Awaited.`}
              </pre>
            </div>
          </details>

          <div className={styles.qaList}>
            <textarea
              id="exp-fullText"
              name="fullText"
              className={`${styles.textarea} ${fieldErrors.fullText ? styles.inputError : ''}`}
              placeholder="Start typing your interview experience (at least 20 characters)..."
              value={formData.fullText}
              onChange={handleChange}
              rows={12}
              style={{ padding: '1rem' }}
              aria-invalid={Boolean(fieldErrors.fullText)}
              aria-describedby={fieldErrors.fullText ? 'err-fullText' : undefined}
            />
            {fieldErrors.fullText && (
              <p id="err-fullText" className={styles.fieldError} role="alert">
                {fieldErrors.fullText}
              </p>
            )}
          </div>

          {contactWarning.hasEmail || contactWarning.hasPhone ? (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.6rem',
                padding: '0.85rem 1rem',
                marginTop: '1rem',
                borderRadius: 'var(--radius-md)',
                background: 'rgba(234, 179, 8, 0.12)',
                border: '1px solid rgba(234, 179, 8, 0.45)',
                color: '#fde68a',
                fontSize: '0.85rem',
                lineHeight: 1.5,
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} aria-hidden="true" />
              <div>
                <strong>Possible personal contact info detected:</strong> Your transcript appears to
                contain{' '}
                {contactWarning.hasEmail && contactWarning.hasPhone
                  ? 'an email address and a phone number'
                  : contactWarning.hasEmail
                  ? 'an email address'
                  : 'a phone number'}
                . Please remove personal identifiers before publishing.
              </div>
            </div>
          ) : null}
        </section>

        {/* Public vs Private & Consent Section */}
        <section className={styles.formSection}>
          <div className={styles.sectionHeader}>
            <h3>4. Privacy &amp; Consent</h3>
          </div>

          <div
            style={{
              background: 'rgba(139, 92, 246, 0.08)',
              border: '1px solid rgba(139, 92, 246, 0.28)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem 1.15rem',
              marginBottom: '1.15rem',
              fontSize: '0.87rem',
              color: 'var(--text-muted)',
              lineHeight: 1.6,
              display: 'flex',
              gap: '0.6rem',
            }}
          >
            <Info size={18} style={{ flexShrink: 0, color: 'var(--accent-primary)', marginTop: '0.15rem' }} aria-hidden="true" />
            <div>
              <p style={{ margin: '0 0 0.45rem', color: 'var(--foreground)' }}>
                <strong>What is public vs private:</strong>
              </p>
              <ul style={{ paddingLeft: '1.2rem', margin: '0 0 0.5rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <li>
                  <strong>Public:</strong> college, interview date, verdict, category, grad field, gender, CAT percentile, work experience, company, and transcript text (plus contact info only if you leave &ldquo;Share anonymously&rdquo; unchecked).
                </li>
                <li>
                  <strong>Private:</strong> your account ID (linked only when signed in and <em>not</em> sharing anonymously; never shown publicly).
                </li>
              </ul>
              <p style={{ margin: '0 0 0.4rem' }}>
                <strong>Review before publishing:</strong> All new submissions enter a review queue
                and do not appear publicly until an administrator approves them (to check for
                missing redactions, wrong college tagging, or spam).
              </p>
              <p style={{ margin: '0 0 0.4rem' }}>
                <strong>Redaction reminder:</strong> Please remove phone numbers, email addresses, roll numbers, full names of interviewers/candidates, and confidential employer details.
              </p>
              <p style={{ margin: 0 }}>
                See our{' '}
                <Link href="/privacy" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Privacy Notice
                </Link>
                ,{' '}
                <Link href="/terms" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Terms of Use
                </Link>
                , and{' '}
                <Link href="/moderation" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                  Moderation Policy
                </Link>
                .
              </p>
            </div>
          </div>

          <label
            htmlFor="exp-consent"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              fontSize: '0.9rem',
              color: 'var(--foreground)',
              cursor: 'pointer',
              lineHeight: 1.5,
            }}
          >
            <input
              id="exp-consent"
              type="checkbox"
              name="consent"
              checked={formData.consent}
              onChange={handleChange}
              aria-invalid={Boolean(fieldErrors.consent)}
              aria-describedby={fieldErrors.consent ? 'err-consent' : undefined}
              style={{ marginTop: '0.2rem' }}
            />
            <span>
              I confirm this is my own interview experience (or I have permission to share it), personal identifiers have been removed, and I consent to publishing it publicly on MBAUnlocked.{' '}
              <span style={{ color: 'var(--accent-secondary)' }}>*</span>
            </span>
          </label>
          {fieldErrors.consent && (
            <p id="err-consent" className={styles.fieldError} role="alert" style={{ marginTop: '0.45rem' }}>
              {fieldErrors.consent}
            </p>
          )}
        </section>

        <div className={styles.submitSection}>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!formData.consent || submitting}
            aria-disabled={!formData.consent || submitting}
          >
            {submitting ? (
              <>
                <Loader2 size={18} className="spin" /> Submitting...
              </>
            ) : (
              <>
                Submit Transcript <Share2 size={18} aria-hidden="true" />
              </>
            )}
          </button>
          {!formData.consent && (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.6rem' }}>
              Tick the consent checkbox above to enable submission.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
