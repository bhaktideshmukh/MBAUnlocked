'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Search, X, RotateCcw } from 'lucide-react';
import TranscriptCard from '@/components/TranscriptCard';
import {
  computeAvailableTranscriptFilters,
  filterTranscripts,
  type SerializedTranscript,
} from '@/lib/college-filters';
import styles from './transcripts.module.css';

export interface ScoredSerializedTranscript {
  transcript: SerializedTranscript;
  score: number;
}

export default function TranscriptsExplorer({
  collegeId,
  collegeName,
  items,
  hasProfile,
}: {
  collegeId: string;
  collegeName: string;
  items: ScoredSerializedTranscript[];
  hasProfile: boolean;
}) {
  const [keyword, setKeyword] = useState('');
  const [season, setSeason] = useState('');
  const [verdict, setVerdict] = useState('');
  const [gradField, setGradField] = useState('');
  const [workEx, setWorkEx] = useState('');

  const allTranscripts = useMemo(() => items.map((i) => i.transcript), [items]);
  const available = useMemo(
    () => computeAvailableTranscriptFilters(allTranscripts),
    [allTranscripts]
  );

  const hasAnyFilterControl =
    available.seasons.length > 0 ||
    available.verdicts.length > 0 ||
    available.gradFields.length > 0 ||
    available.workExBuckets.length > 0;

  const hasActiveFilters = Boolean(
    keyword.trim() || season || verdict || gradField || workEx
  );

  const filteredItems = useMemo(() => {
    const allowedIds = new Set(
      filterTranscripts(allTranscripts, { keyword, season, verdict, gradField, workEx }).map(
        (t) => t.id
      )
    );
    return items.filter((item) => allowedIds.has(item.transcript.id));
  }, [items, allTranscripts, keyword, season, verdict, gradField, workEx]);

  const exactMatches = useMemo(
    () => filteredItems.filter((i) => i.score >= 30).map((i) => i.transcript),
    [filteredItems]
  );
  const similarMatches = useMemo(
    () =>
      filteredItems
        .filter((i) => i.score > 0 && i.score < 30)
        .map((i) => i.transcript),
    [filteredItems]
  );
  const allOther = useMemo(
    () => filteredItems.filter((i) => i.score === 0).map((i) => i.transcript),
    [filteredItems]
  );

  const clearFilters = () => {
    setKeyword('');
    setSeason('');
    setVerdict('');
    setGradField('');
    setWorkEx('');
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <Link href={`/colleges/${collegeId}`} className={styles.backLink}>
          <ArrowLeft size={18} aria-hidden="true" /> Back to {collegeName}
        </Link>
        <h1>{collegeName} Transcripts</h1>
        <p>
          {hasProfile
            ? 'Showing matched results for your profile.'
            : 'Real interview experiences shared by candidates.'}
        </p>
      </header>

      {items.length > 0 && (
        <section className={styles.filterBar} aria-label="Search and filter transcripts">
          <div className={styles.searchRow}>
            <div className={styles.searchWrapper}>
              <Search size={17} className={styles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Search title, questions, answers, or company..."
                aria-label="Search transcripts by keyword"
                className={`input-field ${styles.searchInput}`}
              />
              {keyword && (
                <button
                  type="button"
                  className={styles.clearInlineBtn}
                  onClick={() => setKeyword('')}
                  aria-label="Clear keyword search"
                >
                  <X size={15} />
                </button>
              )}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                className={`btn btn-secondary ${styles.resetBtn}`}
                onClick={clearFilters}
              >
                <RotateCcw size={14} aria-hidden="true" /> Clear filters
              </button>
            )}
          </div>

          {hasAnyFilterControl && (
            <div className={styles.filterGrid}>
              {available.seasons.length > 0 && (
                <div className={styles.filterField}>
                  <label htmlFor="filter-season">Season / Year</label>
                  <select
                    id="filter-season"
                    className="input-field"
                    value={season}
                    onChange={(e) => setSeason(e.target.value)}
                  >
                    <option value="">All seasons</option>
                    {available.seasons.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {available.verdicts.length > 0 && (
                <div className={styles.filterField}>
                  <label htmlFor="filter-verdict">Verdict</label>
                  <select
                    id="filter-verdict"
                    className="input-field"
                    value={verdict}
                    onChange={(e) => setVerdict(e.target.value)}
                  >
                    <option value="">All verdicts</option>
                    {available.verdicts.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {available.gradFields.length > 0 && (
                <div className={styles.filterField}>
                  <label htmlFor="filter-grad">Background</label>
                  <select
                    id="filter-grad"
                    className="input-field"
                    value={gradField}
                    onChange={(e) => setGradField(e.target.value)}
                  >
                    <option value="">All backgrounds</option>
                    {available.gradFields.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {available.workExBuckets.length > 0 && (
                <div className={styles.filterField}>
                  <label htmlFor="filter-workex">Work Experience</label>
                  <select
                    id="filter-workex"
                    className="input-field"
                    value={workEx}
                    onChange={(e) => setWorkEx(e.target.value)}
                  >
                    <option value="">All experience levels</option>
                    {available.workExBuckets.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <p className={styles.resultCount} aria-live="polite">
            Showing {filteredItems.length} of {items.length}{' '}
            {items.length === 1 ? 'transcript' : 'transcripts'}
          </p>
        </section>
      )}

      <div className={styles.feed}>
        {items.length === 0 ? (
          <div className={styles.empty}>
            <p>No transcripts available for {collegeName} yet. Be the first to add one!</p>
            <Link href={`/add-experience?collegeId=${collegeId}`} className="btn btn-primary" style={{ marginTop: '1rem' }}>
              Share Experience
            </Link>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className={styles.empty}>
            <p>No transcripts match your current search or filters.</p>
            <button type="button" className="btn btn-secondary" onClick={clearFilters} style={{ marginTop: '1rem' }}>
              Clear search &amp; filters
            </button>
          </div>
        ) : (
          <>
            {hasProfile && exactMatches.length > 0 && (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>Exact Matches</h2>
                {exactMatches.map((t) => (
                  <TranscriptCard key={t.id} t={t} highlight={true} collegeName={collegeName} />
                ))}
              </section>
            )}

            {hasProfile && similarMatches.length > 0 && (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>Similar Profiles</h2>
                {similarMatches.map((t) => (
                  <TranscriptCard key={t.id} t={t} highlight={false} collegeName={collegeName} />
                ))}
              </section>
            )}

            {(!hasProfile ||
              (exactMatches.length === 0 && similarMatches.length === 0) ||
              allOther.length > 0) && (
              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>
                  {hasProfile ? 'Other Transcripts' : 'All Transcripts'}
                </h2>
                {allOther.map((t) => (
                  <TranscriptCard key={t.id} t={t} highlight={false} collegeName={collegeName} />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
