import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/LegalPage.module.css';
import { CONTACT_LINKEDIN_URL, PRIVACY_LAST_UPDATED } from '@/lib/privacy';

export const metadata: Metadata = {
  title: 'Moderation & Reporting | MBAUnlocked',
  description:
    'How MBAUnlocked handles community transcripts, corrections, privacy concerns, and takedown reports.',
  openGraph: {
    title: 'Moderation & Reporting | MBAUnlocked',
    description:
      'How MBAUnlocked handles community transcripts, corrections, privacy concerns, and takedown reports.',
    type: 'website',
  },
};

export default function ModerationPage() {
  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1>Moderation &amp; Reporting</h1>
        <p className={styles.updated}>Last updated: {PRIVACY_LAST_UPDATED}</p>
        <p className={styles.lead}>
          How transcripts appear on MBAUnlocked today, what happens when you report an issue,
          and what information is stored with a report.
        </p>
      </header>

      <section className={styles.section}>
        <h2>1. How transcripts are published</h2>
        <p>
          MBAUnlocked hosts community-submitted experiences and sourced public posts. All new
          submissions and newly imported posts enter a{' '}
          <strong>review queue before appearing publicly</strong>. A maintainer checks them
          for obvious issues such as missing redactions, wrong college tagging, or spam before
          approving them for display.
        </p>
        <p>
          However, peer-shared transcripts are <strong>not independently fact-checked</strong>{' '}
          against official records, and occasional misclassifications or formatting issues can
          still exist (including in older imported posts). Treat individual transcripts as
          peer-shared notes rather than official records.
        </p>
      </section>

      <section className={styles.section}>
        <h2>2. Reporting an issue or requesting a takedown</h2>
        <p>
          Every transcript card includes a{' '}
          <strong>&ldquo;Report / suggest a correction&rdquo;</strong> button. You can report:
        </p>
        <ul>
          <li>Wrong college or admission route</li>
          <li>Incorrect details (percentile, verdict, background, dates)</li>
          <li>Formatting issues</li>
          <li>Duplicate transcripts</li>
          <li>Privacy or personal-information concerns (PII)</li>
          <li>Other inaccuracies or concerns</li>
        </ul>
        <p>
          Submitted reports are queued for review by the maintainer so content can be corrected
          or taken down when appropriate.
        </p>
      </section>

      <section className={styles.section}>
        <h2>3. What is stored when you submit a report</h2>
        <p>
          Reports are <strong>not strictly anonymous</strong>. When you submit a report, we
          store:
        </p>
        <ul>
          <li>The referenced college ID and transcript ID</li>
          <li>Your selected reason category and message text</li>
          <li>Your optional email address (never displayed publicly)</li>
          <li>
            Your IP address in our rate-limit records to enforce a daily limit of 10 reports per
            IP address
          </li>
        </ul>
        <p>
          See our <Link href="/privacy">Privacy Notice</Link> for full details on data handling
          and deletion rights.
        </p>
      </section>

      <section className={styles.section}>
        <h2>4. Urgent contact</h2>
        <p>
          For urgent takedown or personal-data removal requests, you can also contact the
          maintainer directly via{' '}
          <a href={CONTACT_LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
            Bhakti Deshmukh on LinkedIn
          </a>
          .
        </p>
      </section>

      <div className={styles.crossLinks}>
        <Link href="/privacy">Privacy Notice</Link>
        <Link href="/terms">Terms of Use</Link>
      </div>
    </div>
  );
}
