import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/LegalPage.module.css';
import { CONTACT_LINKEDIN_URL, PRIVACY_LAST_UPDATED } from '@/lib/privacy';

export const metadata: Metadata = {
  title: 'Terms of Use | MBAUnlocked',
  description:
    'Plain-language terms for browsing transcripts, sharing interview experiences, using AI Mock Questions, and reporting issues on MBAUnlocked.',
  openGraph: {
    title: 'Terms of Use | MBAUnlocked',
    description:
      'Plain-language terms for browsing transcripts, sharing interview experiences, using AI Mock Questions, and reporting issues on MBAUnlocked.',
    type: 'website',
  },
};

export default function TermsPage() {
  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1>Terms of Use</h1>
        <p className={styles.updated}>Last updated: {PRIVACY_LAST_UPDATED}</p>
        <p className={styles.lead}>
          By using MBAUnlocked, you agree to these plain-language rules covering community
          transcripts, mock interview questions, and acceptable use.
        </p>
      </header>

      <section className={styles.section}>
        <h2>1. What MBAUnlocked provides</h2>
        <p>
          MBAUnlocked collects real interview transcripts shared by aspirants and public
          community posts, alongside an AI Mock Questions tool powered by Google Gemini. New
          submissions and newly imported posts are{' '}
          <strong>reviewed before appearing publicly</strong>, but transcripts are peer-shared
          accounts and are <strong>not independently fact-checked</strong> as official records.
          Generated mock questions are practice prompts—not guarantees of what an interview
          panel will ask.
        </p>
      </section>

      <section className={styles.section}>
        <h2>2. Sharing interview experiences</h2>
        <ul>
          <li>
            Only submit your own interview experience or content you have explicit permission
            to share.
          </li>
          <li>
            Remove personal identifiers (phone numbers, email addresses, roll numbers, full
            names of interviewers or other candidates, and confidential employer details) before
            submitting.
          </li>
          <li>
            By submitting a transcript, you allow MBAUnlocked to review it and, once approved,
            display it publicly to help other MBA aspirants prepare. Do not submit illegal,
            defamatory, or harassing material.
          </li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>3. AI Mock Questions</h2>
        <p>
          To generate questions, your profile inputs, SOP text, and CV text are sent to Google
          Gemini only after you tick the consent checkbox. Usage is limited to{' '}
          <strong>3 AI-generated sets per IP address per 24 hours when signed out</strong>, or{' '}
          <strong>5 per account per 24 hours when signed in</strong>. Cached repeats and generic
          sample fallback responses do not consume your quota. When your limit is reached (or the
          AI service is unavailable), generic sample questions are shown instead. Do not upload
          sensitive third-party or confidential company documents.
        </p>
      </section>

      <section className={styles.section}>
        <h2>4. Accounts &amp; abuse prevention</h2>
        <p>
          Keep your account credentials secure. Do not attempt to scrape, disrupt, bypass rate
          limits, submit abusive reports, or misuse forms. We may remove content or restrict
          access that violates these terms or harms other users.
        </p>
      </section>

      <section className={styles.section}>
        <h2>5. Content removal &amp; contact</h2>
        <p>
          If a transcript contains your personal information, is misattributed, or violates these
          terms, use the <strong>&ldquo;Report / suggest a correction&rdquo;</strong> link on
          that transcript or message the maintainer via{' '}
          <a href={CONTACT_LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
            LinkedIn
          </a>
          .
        </p>
      </section>

      <div className={styles.crossLinks}>
        <Link href="/privacy">Privacy Notice</Link>
        <Link href="/moderation">Moderation &amp; Reporting</Link>
      </div>
    </div>
  );
}
