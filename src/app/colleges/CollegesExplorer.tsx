'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, ChevronRight, MapPin, Search, X, Calendar, FileText } from 'lucide-react';
import {
  filterAndSortColleges,
  type CollegeSortOption,
  type CollegeWithStats,
} from '@/lib/college-filters';
import styles from './colleges.module.css';

export default function CollegesExplorer({ colleges }: { colleges: CollegeWithStats[] }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<CollegeSortOption>('count');

  const maxCount = useMemo(
    () => Math.max(1, ...colleges.map((c) => c.transcriptCount)),
    [colleges]
  );

  const visibleColleges = useMemo(
    () => filterAndSortColleges(colleges, searchQuery, sortBy),
    [colleges, searchQuery, sortBy]
  );

  const totalTranscripts = useMemo(
    () => colleges.reduce((sum, c) => sum + c.transcriptCount, 0),
    [colleges]
  );

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Select Your College</h1>
        <p className={styles.subtitle}>
          Browse {colleges.length} Colleges &amp; Admission Routes and {totalTranscripts} real interview transcripts.
        </p>
      </div>

      <div className={styles.controls}>
        <div className={styles.searchWrapper}>
          <Search size={18} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by college name or city..."
            aria-label="Search colleges by name or city"
            className={`input-field ${styles.searchInput}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className={styles.clearInlineBtn}
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className={styles.sortWrapper}>
          <label htmlFor="college-sort" className={styles.sortLabel}>
            Sort by
          </label>
          <select
            id="college-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CollegeSortOption)}
            className={`input-field ${styles.sortSelect}`}
          >
            <option value="count">Most transcripts</option>
            <option value="name">Name (A–Z)</option>
            <option value="season">Latest season</option>
          </select>
        </div>
      </div>

      <div className={styles.resultMeta} aria-live="polite">
        Showing {visibleColleges.length} of {colleges.length} colleges
      </div>

      {visibleColleges.length === 0 ? (
        <div className={styles.emptyState}>
          <p>
            No colleges match <strong>&ldquo;{searchQuery.trim()}&rdquo;</strong>.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSearchQuery('')}
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className={styles.grid}>
          {visibleColleges.map((college) => {
            const fillPct =
              college.transcriptCount > 0
                ? Math.max(6, Math.round((college.transcriptCount / maxCount) * 100))
                : 0;
            const isLow = college.transcriptCount < 10;

            return (
              <Link
                href={`/colleges/${college.id}`}
                key={college.id}
                className={`${styles.card} ${isLow ? styles.cardLow : ''}`}
              >
                <div className={styles.cardTop}>
                  <div className={styles.cardIcon}>
                    <Building2 size={26} aria-hidden="true" />
                  </div>
                  <div className={styles.cardContent}>
                    <h2>{college.name}</h2>
                    <p className={styles.cityRow}>
                      <MapPin size={13} aria-hidden="true" /> {college.city}
                    </p>
                  </div>
                  <ChevronRight className={styles.cardArrow} aria-hidden="true" />
                </div>

                <div className={styles.statsRow}>
                  <span
                    className={`${styles.countBadge} ${
                      college.transcriptCount >= 25
                        ? styles.countHigh
                        : college.transcriptCount >= 10
                        ? styles.countMid
                        : styles.countLow
                    }`}
                  >
                    <FileText size={13} aria-hidden="true" />
                    {college.transcriptCount}{' '}
                    {college.transcriptCount === 1 ? 'transcript' : 'transcripts'}
                  </span>

                  <span className={styles.seasonBadge}>
                    <Calendar size={13} aria-hidden="true" />
                    {college.latestSeason ? `Latest: ${college.latestSeason}` : 'No dated season'}
                  </span>
                </div>

                <div
                  className={styles.volumeBarTrack}
                  aria-hidden="true"
                  title={`${college.transcriptCount} transcripts`}
                >
                  <div
                    className={styles.volumeBarFill}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
