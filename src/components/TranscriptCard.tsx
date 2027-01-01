'use client';

import { useState, useId } from 'react';
import {
  User,
  Calendar,
  CheckCircle,
  XCircle,
  Clock,
  ChevronDown,
  ChevronUp,
  Link as LinkIcon,
  Flag,
} from 'lucide-react';
import styles from '@/app/colleges/[collegeId]/transcripts/transcripts.module.css';
import {
  formatNotShared,
  formatPercentile,
  formatWorkEx,
  formatVerdict,
  getDateLabels,
  getSafeExternalHref,
} from '@/lib/format';
import { formatSourceLabel } from '@/lib/moderation';
import SafeMarkdown from './SafeMarkdown';
import ReportModal from './ReportModal';

export interface TranscriptCardData {
  id: string;
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  companyName?: string | null;
  hasMasters?: boolean;
  panelSize: number;
  date: string | Date;
  createdAt?: string | Date | null;
  verdict: string;
  anonymous?: boolean;
  contactInfo?: string | null;
  fullText?: string | null;
  sourceType?: string | null;
  interviewSeason?: string | null;
  interviewYear?: number | null;
  questions?: { id?: string; q: string; a: string }[];
}

export default function TranscriptCard({
  t,
  highlight = false,
  collegeName,
}: {
  t: TranscriptCardData;
  highlight?: boolean;
  collegeName?: string;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const contentId = useId();

  const linkHref = !t.anonymous ? getSafeExternalHref(t.contactInfo) : null;
  const percentileLabel = formatPercentile(t.catPercentile);
  const categoryLabel = formatNotShared(t.category);
  const gradFieldLabel =
    t.gradField?.trim().toLowerCase() === 'other'
      ? 'Not shared'
      : formatNotShared(t.gradField);
  const genderLabel = formatNotShared(t.gender);
  const workExLabel = formatWorkEx(t.workExperience);
  const companyLabel = t.companyName && t.companyName.trim().toLowerCase() !== 'na'
    ? t.companyName.trim()
    : null;
  const verdictLabel = formatVerdict(t.verdict);
  const verdictAttr =
    t.verdict === 'Converted' || t.verdict === 'Waitlisted' || t.verdict === 'Rejected'
      ? t.verdict
      : 'Unknown';

  const { seasonYear, interviewDateLabel, submittedDateLabel } = getDateLabels(
    t.date,
    t.createdAt
  );

  const hasContent = Boolean(t.fullText || (t.questions && t.questions.length > 0));
  const showPercentile = percentileLabel !== 'Not shared';
  const showVerdict = verdictAttr !== 'Unknown';
  const profileParts: string[] = [];
  if (categoryLabel !== 'Not shared') profileParts.push(categoryLabel);
  if (gradFieldLabel !== 'Not shared') {
    profileParts.push(t.hasMasters ? `${gradFieldLabel} (Master's)` : gradFieldLabel);
  } else if (t.hasMasters) {
    profileParts.push("Master's");
  }
  if (genderLabel !== 'Not shared') profileParts.push(genderLabel);
  if (workExLabel !== 'Not shared') {
    profileParts.push(`Work Ex: ${workExLabel}${companyLabel ? ` (${companyLabel})` : ''}`);
  } else if (companyLabel) {
    profileParts.push(companyLabel);
  }

  return (
    <article className={`${styles.card} ${highlight ? styles.cardHighlight : ''}`}>
      <div className={styles.cardHeader}>
        <div className={styles.profileInfo}>
          <User size={24} className={styles.userIcon} aria-hidden="true" />
          <div>
            <h3>
              {t.anonymous ? (
                'Anonymous'
              ) : linkHref ? (
                <a
                  href={linkHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: 'var(--accent-primary)',
                    textDecoration: 'underline',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  Candidate Profile <LinkIcon size={14} aria-hidden="true" />
                </a>
              ) : (
                'Candidate'
              )}
              {showPercentile && (
                <>
                  <span style={{ margin: '0 8px', color: 'var(--text-muted)' }}>•</span>
                  {percentileLabel}
                </>
              )}
            </h3>
            {profileParts.length > 0 && <p>{profileParts.join(' • ')}</p>}
          </div>
        </div>

        {showVerdict && (
          <div className={styles.headerActions}>
            <div className={styles.verdictBadge} data-verdict={verdictAttr}>
              {verdictAttr === 'Converted' && <CheckCircle size={16} aria-hidden="true" />}
              {verdictAttr === 'Waitlisted' && <Clock size={16} aria-hidden="true" />}
              {verdictAttr === 'Rejected' && <XCircle size={16} aria-hidden="true" />}
              <span>Verdict: {verdictLabel}</span>
            </div>
          </div>
        )}
      </div>

      <div className={styles.meta}>
        <span>Source: {formatSourceLabel(t.sourceType)}</span>
        {interviewDateLabel && seasonYear !== null ? (
          <span>
            <Calendar size={14} aria-hidden="true" /> Interview: {interviewDateLabel} ({seasonYear} season)
          </span>
        ) : (
          <span>
            <Calendar size={14} aria-hidden="true" /> Interview date: Not shared
          </span>
        )}
        {submittedDateLabel && (
          <span>Submitted: {submittedDateLabel}</span>
        )}
      </div>

      <div className={styles.cardFooter}>
        {hasContent ? (
          <button
            type="button"
            className={`btn btn-secondary ${styles.toggleBtn}`}
            aria-expanded={isExpanded}
            aria-controls={contentId}
            onClick={() => setIsExpanded((prev) => !prev)}
          >
            {isExpanded ? (
              <>
                <ChevronUp size={18} aria-hidden="true" /> Hide transcript
              </>
            ) : (
              <>
                <ChevronDown size={18} aria-hidden="true" /> Show full transcript
              </>
            )}
          </button>
        ) : (
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            No transcript body available.
          </span>
        )}

        <button
          type="button"
          className={styles.reportLink}
          onClick={() => setReportOpen(true)}
        >
          <Flag size={14} aria-hidden="true" /> Report / suggest a correction
        </button>
      </div>

      {isExpanded && hasContent && (
        <div id={contentId} className={styles.qaSection}>
          {t.fullText && (
            <div className={styles.fullTextContainer}>
              <SafeMarkdown content={t.fullText} />
            </div>
          )}
          {!t.fullText &&
            t.questions &&
            t.questions.map((q, idx) => (
              <div key={q.id || idx} className={styles.qaItem}>
                <p className={styles.question}>
                  <strong>Q:</strong> <SafeMarkdown content={q.q} inline />
                </p>
                <p className={styles.answer}>
                  <strong>A:</strong> <SafeMarkdown content={q.a} inline />
                </p>
              </div>
            ))}
        </div>
      )}

      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        transcriptId={t.id}
        collegeId={t.collegeId}
        collegeName={collegeName}
      />
    </article>
  );
}
