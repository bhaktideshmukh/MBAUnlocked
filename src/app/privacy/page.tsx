import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/LegalPage.module.css';
import {
  CONTACT_LINKEDIN_URL,
  GOOGLE_GEMINI_TERMS_URL,
  GOOGLE_PRIVACY_POLICY_URL,
  GOOGLE_TERMS_URL,
  PRIVACY_LAST_UPDATED,
  VOYAGE_PRIVACY_POLICY_URL,
  VOYAGE_TERMS_URL,
} from '@/lib/privacy';

export const metadata: Metadata = {
  title: 'Privacy Notice | MBAUnlocked',
  description:
    'Plain-language summary of what MBAUnlocked collects, what is public vs private, how Google Gemini is used, and how to access, correct, or delete your data.',
  openGraph: {
    title: 'Privacy Notice | MBAUnlocked',
    description:
      'Plain-language summary of what MBAUnlocked collects, what is public vs private, how Google Gemini is used, and how to access, correct, or delete your data.',
    type: 'website',
  },
};

export default function PrivacyPage() {
  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1>Privacy Notice</h1>
        <p className={styles.updated}>Last updated: {PRIVACY_LAST_UPDATED}</p>
        <p className={styles.lead}>
          This notice explains in plain language what MBAUnlocked collects, why we collect it,
          what appears publicly, which third-party services process your inputs, and how you
          can ask for corrections or deletion.
        </p>
      </header>

      <section className={styles.section}>
        <h2>1. Who this covers and why we collect data</h2>
        <p>
          MBAUnlocked is built for MBA aspirants in India to browse interview transcripts,
          share their own experiences, generate mock interview questions, and report issues.
          We only collect data needed to operate those features:
        </p>
        <ul>
          <li>
            <strong>Accounts:</strong> name, email address, and a securely hashed password
            (never stored as plaintext) to let you sign in and manage linked submissions.
          </li>
          <li>
            <strong>Submitted transcripts:</strong> college/admission route, interview date,
            panel size, verdict, academic/work profile fields, transcript text, and optional
            contact link.
          </li>
          <li>
            <strong>AI Mock Questions:</strong> profile details, Statement of Purpose (SOP) text,
            and resume/CV text you choose to paste or upload, plus your IP address for rate limiting.
          </li>
          <li>
            <strong>Reports / corrections:</strong> reason category, message, optional reporter
            email, referenced college/transcript, and your IP address for rate limiting.
          </li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>2. Public vs private data</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Field / Table</th>
                <th>Visibility</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Transcript text, Q&amp;A, college, interview date, verdict, category, grad field, gender, CAT percentile, work ex, company</td>
                <td><strong>Public</strong></td>
                <td>Displayed on college transcript pages to help aspirants prepare.</td>
              </tr>
              <tr>
                <td>Contact info (LinkedIn/email) on a transcript</td>
                <td><strong>Public if you uncheck anonymous</strong></td>
                <td>Hidden and not saved when you choose &ldquo;Share anonymously&rdquo;.</td>
              </tr>
              <tr>
                <td>Account link on a transcript</td>
                <td><strong>Private</strong></td>
                <td>Never displayed publicly; only attached when signed in and not anonymous.</td>
              </tr>
              <tr>
                <td>Account name, email, password hash</td>
                <td><strong>Private</strong></td>
                <td>Used only for authentication and your own Account page.</td>
              </tr>
              <tr>
                <td>Report details &amp; optional email address</td>
                <td><strong>Private</strong></td>
                <td>Never shown publicly. Used only to review reports and follow up if needed.</td>
              </tr>
              <tr>
                <td>IP address in rate-limit records</td>
                <td><strong>Private</strong></td>
                <td>Stored to enforce daily limits on AI Mock Questions, reports, and account deletion.</td>
              </tr>
              <tr>
                <td>AI question cache table</td>
                <td><strong>Private</strong></td>
                <td>Stores a one-way cryptographic hash of your AI form inputs, target college, and the generated questions. Raw SOP/CV text is not stored in this cache table.</td>
              </tr>
              <tr>
                <td>Query-embedding cache table</td>
                <td><strong>Private</strong></td>
                <td>Stores a one-way hash (scoped to embedding provider, model, dimension, and normalized query terms) and its numeric search vector only. No raw profile, SOP, or CV text is stored.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className={styles.callout}>
          <strong>Reports are not strictly anonymous:</strong> your IP address is stored in our
          rate-limit records to prevent abuse, and your email is stored if you optionally provide
          one.
        </div>
      </section>

      <section className={styles.section}>
        <h2>3. AI Mock Questions, Voyage AI &amp; Google Gemini</h2>
        <p>
          When you submit the AI Mock Questions form with consent, two third-party AI services
          may process your inputs:
        </p>
        <ul>
          <li>
            <strong>Voyage AI (semantic search embeddings):</strong> when grounded retrieval is
            enabled, a compact normalized query built from your target college, structured profile
            facets (such as graduation field, stream, work-experience band, and company), and
            short keyword extracts from your SOP/CV is sent to <strong>Voyage AI</strong> to
            generate a numeric vector for finding relevant past interview excerpts. We cache only
            a one-way hash and the numeric vector (no raw query text) to limit repeat calls.
          </li>
          <li>
            <strong>Google Gemini (question generation):</strong> the profile fields, SOP text,
            and resume/CV text you enter (along with relevant past approved transcript excerpts
            for the selected college, when available) are sent to <strong>Google Gemini</strong>{' '}
            to generate mock interview questions.
          </li>
        </ul>
        <p>
          We do not log raw profile, SOP, CV, query, or generated-question text in application
          logs (logs record operational metadata such as IDs, token estimates, latency, model
          names, and retrieval mode only). Do not paste confidential employer documents, government
          IDs, phone numbers, or other people&rsquo;s personal information.
        </p>
        <p>
          MBAUnlocked does not control how third-party AI providers retain or handle API requests.
          Please review their terms and privacy policies directly:
        </p>
        <ul>
          <li>
            <a href={GOOGLE_GEMINI_TERMS_URL} target="_blank" rel="noopener noreferrer">
              Google Gemini API Terms of Service
            </a>
          </li>
          <li>
            <a href={GOOGLE_PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
              Google Privacy Policy
            </a>
          </li>
          <li>
            <a href={GOOGLE_TERMS_URL} target="_blank" rel="noopener noreferrer">
              Google Terms of Service
            </a>
          </li>
          <li>
            <a href={VOYAGE_PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
              Voyage AI Privacy Policy
            </a>
          </li>
          <li>
            <a href={VOYAGE_TERMS_URL} target="_blank" rel="noopener noreferrer">
              Voyage AI Terms of Service
            </a>
          </li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>4. Cookies &amp; retention</h2>
        <p>
          When you sign in, we set a single secure sign-in cookie to keep you logged in. We do
          not set third-party advertising cookies.
        </p>
        <p>
          Rate-limit records are typically deleted within <strong>48 hours</strong>,
          query-embedding cache table rows expire and are typically deleted within{' '}
          <strong>7 days</strong>, and AI question cache table rows are typically deleted within{' '}
          <strong>14 days</strong>, via periodic best-effort cleanup (exact timing depends on site
          traffic). Transcripts, accounts, and moderation reports have no automated purge schedule
          and remain stored until deleted through your Account page or manually removed following
          a request.
        </p>
      </section>

      <section className={styles.section}>
        <h2>5. Your rights, consent withdrawal &amp; deletion</h2>
        <p>
          As a user in India, you may request access to, correction of, or deletion of personal
          data we hold about you, and you may withdraw consent for future processing (for example,
          by not using the AI feature or by deleting your account).
        </p>
        <ul>
          <li>
            <strong>Account holders:</strong> visit your <Link href="/account">Account page</Link>{' '}
            to view submissions linked to your account and permanently delete either (a) your
            account only (unlinking and anonymising linked transcripts) or (b) your account and
            your linked transcripts (plus their Q&amp;A). Deleting your account also clears your
            email from matching report records and invalidates your active sign-in session.
          </li>
          <li>
            <strong>Anonymous or unlinked transcripts:</strong> anonymous submissions are not
            linked to any account. To request correction or removal, use the{' '}
            <strong>&ldquo;Report / suggest a correction&rdquo;</strong> button on the transcript
            card or contact us below.
          </li>
          <li>
            <strong>Data we cannot tie to an account:</strong> the AI cache table stores only a
            one-way hash and generated questions, and rate-limit records store only an IP address
            (which may be shared across networks).
          </li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>6. Grievance, takedown &amp; contact</h2>
        <p>
          For privacy questions, grievance redressal, data access/deletion requests, or urgent
          takedown requests involving personal information, reach out directly to the maintainer
          via LinkedIn:{' '}
          <a href={CONTACT_LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
            Bhakti Deshmukh on LinkedIn
          </a>
          . You can also flag any specific transcript using its{' '}
          <strong>&ldquo;Report / suggest a correction&rdquo;</strong> form.
        </p>
      </section>

      <div className={styles.crossLinks}>
        <Link href="/terms">Terms of Use</Link>
        <Link href="/moderation">Moderation &amp; Reporting</Link>
        <Link href="/account">Account &amp; Data Deletion</Link>
      </div>
    </div>
  );
}
