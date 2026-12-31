import styles from './transcripts.module.css';

export default function TranscriptsLoading() {
  return (
    <div className={styles.container} aria-busy="true" aria-label="Loading transcripts">
      <div className={styles.header}>
        <div className="skeleton" style={{ height: '20px', width: '140px', margin: '0 auto 1.25rem' }} />
        <div className="skeleton" style={{ height: '40px', width: '320px', maxWidth: '100%', margin: '0 auto 0.75rem' }} />
        <div className="skeleton" style={{ height: '20px', width: '260px', maxWidth: '100%', margin: '0 auto' }} />
      </div>
      <div className="skeleton" style={{ height: '120px', marginBottom: '2rem', border: '1px solid var(--border-color)' }} />
      <div className={styles.section}>
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className={`skeleton ${styles.skeletonCard}`} />
        ))}
      </div>
    </div>
  );
}
