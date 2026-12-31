import styles from './colleges.module.css';

export default function CollegesLoading() {
  return (
    <div className={styles.container} aria-busy="true" aria-label="Loading colleges">
      <div className={styles.header}>
        <div className="skeleton" style={{ height: '44px', width: '320px', maxWidth: '100%', margin: '0 auto 1rem' }} />
        <div className="skeleton" style={{ height: '22px', width: '420px', maxWidth: '100%', margin: '0 auto' }} />
      </div>
      <div className={styles.grid}>
        {Array.from({ length: 9 }).map((_, idx) => (
          <div key={idx} className={`skeleton ${styles.skeletonCard}`} />
        ))}
      </div>
    </div>
  );
}
