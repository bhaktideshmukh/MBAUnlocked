'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, ArrowLeft } from 'lucide-react';
import styles from './transcripts.module.css';

export default function TranscriptsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Transcripts page error:', error);
  }, [error]);

  return (
    <div className={styles.container}>
      <div className={styles.errorState} role="alert">
        <AlertTriangle size={36} color="#f87171" aria-hidden="true" />
        <h2>Could not load transcripts</h2>
        <p>Something went wrong while fetching interview transcripts. Please retry.</p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={() => reset()}>
            <RotateCcw size={16} aria-hidden="true" /> Retry
          </button>
          <Link href="/colleges" className="btn btn-secondary">
            <ArrowLeft size={16} aria-hidden="true" /> All Colleges
          </Link>
        </div>
      </div>
    </div>
  );
}
