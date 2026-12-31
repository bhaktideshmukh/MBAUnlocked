'use client';

import { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import styles from './colleges.module.css';

export default function CollegesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Colleges page error:', error);
  }, [error]);

  return (
    <div className={styles.container}>
      <div className={styles.errorState} role="alert">
        <AlertTriangle size={36} color="#f87171" aria-hidden="true" />
        <h2>Could not load colleges</h2>
        <p>We ran into a temporary issue fetching live college data. Please try again.</p>
        <button type="button" className="btn btn-primary" onClick={() => reset()}>
          <RotateCcw size={16} aria-hidden="true" /> Retry
        </button>
      </div>
    </div>
  );
}
