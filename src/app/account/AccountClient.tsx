'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2, AlertTriangle, ExternalLink } from 'lucide-react';
import styles from '@/components/LegalPage.module.css';
import type { AccountDeletionMode } from '@/lib/account-service';
import { extractApiErrorMessage } from '@/lib/api-error-client';

export interface AccountTranscriptSummary {
  id: string;
  collegeId: string;
  collegeName: string;
  dateLabel: string;
  verdictLabel: string;
  statusLabel: string;
  preview: string;
}

export default function AccountClient({
  user,
  transcripts,
}: {
  user: { name: string; email: string; joinedLabel: string };
  transcripts: AccountTranscriptSummary[];
}) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mode, setMode] = useState<AccountDeletionMode | ''>('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode !== 'account-only' && mode !== 'account-and-transcripts') {
      setError('Please choose whether to keep transcripts anonymised or delete them too.');
      return;
    }

    if (!password) {
      setError('Please re-enter your password to confirm deletion.');
      return;
    }

    setDeleting(true);
    try {
      const res = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          extractApiErrorMessage(data, 'Could not delete your account right now. Please try again.')
        );
        return;
      }

      router.push('/?deleted=1');
      router.refresh();
    } catch {
      setError('Network error while deleting your account. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1>Your Account</h1>
        <p className={styles.lead}>
          Manage your profile, view transcripts linked to your account, or delete your data.
        </p>
      </header>

      <section className={styles.section}>
        <h2>Profile</h2>
        <p>
          <strong>Name:</strong> {user.name}
        </p>
        <p>
          <strong>Email:</strong> {user.email}
        </p>
        <p>
          <strong>Joined:</strong> {user.joinedLabel}
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleLogout}
          disabled={loggingOut}
          style={{ marginTop: '0.5rem' }}
        >
          {loggingOut ? <Loader2 size={16} className="spin" /> : 'Log out'}
        </button>
      </section>

      <section className={styles.section}>
        <h2>Your Linked Submissions ({transcripts.length})</h2>
        <p>
          Only non-anonymous transcripts submitted while signed in are linked to your account.
          Your account ID is never shown publicly. Anonymous submissions stay unlinked—to request
          removal of those, use the report button on the transcript or contact us on{' '}
          <Link href="/privacy">Privacy Notice</Link>.
        </p>

        {transcripts.length === 0 ? (
          <p style={{ marginTop: '0.75rem' }}>
            You have no linked transcript submissions yet.{' '}
            <Link href="/add-experience">Share an experience</Link>.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.85rem' }}>
            {transcripts.map((t) => (
              <div key={t.id} className={styles.submissionItem}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p style={{ color: 'var(--foreground)', fontWeight: 500, margin: '0 0 0.2rem' }}>
                    {t.collegeName} &bull; {t.dateLabel} &bull; Verdict: {t.verdictLabel} &bull;{' '}
                    <span style={{ color: t.statusLabel === 'Approved' ? '#4ade80' : '#facc15' }}>
                      {t.statusLabel}
                    </span>
                  </p>
                  <p style={{ fontSize: '0.84rem', margin: 0 }}>{t.preview}</p>
                </div>
                <Link
                  href={`/colleges/${t.collegeId}/transcripts`}
                  className="btn btn-secondary"
                  style={{ padding: '0.45rem 0.8rem', fontSize: '0.82rem' }}
                >
                  View <ExternalLink size={13} aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={styles.dangerCard}>
        <h2>Delete My Account &amp; Data</h2>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '0.85rem' }}>
          Account deletion is permanent and immediately invalidates your active session token.
          What happens to each table:
        </p>
        <ul style={{ paddingLeft: '1.3rem', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1rem', fontSize: '0.9rem' }}>
          <li><strong>User account:</strong> permanently deleted.</li>
          <li><strong>Linked transcripts (+ Q&amp;A):</strong> either unlinked &amp; anonymised (option a) or permanently deleted (option b).</li>
          <li><strong>Reports matching your email:</strong> your optional reporter email is cleared; the report record itself stays for moderation integrity.</li>
          <li><strong>AI cache &amp; rate limits:</strong> contain only SHA-256 hashes or IP keys (no account ID or email) and cannot be mapped to your account.</li>
        </ul>

        {!dialogOpen ? (
          <button
            type="button"
            className={`btn ${styles.btnDanger}`}
            onClick={() => {
              setDialogOpen(true);
              setMode('');
              setPassword('');
              setError('');
            }}
          >
            <Trash2 size={16} aria-hidden="true" /> Delete my data
          </button>
        ) : (
          <form
            onSubmit={handleDelete}
            style={{
              borderTop: '1px solid rgba(239, 68, 68, 0.35)',
              paddingTop: '1.15rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.9rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fca5a5', fontSize: '0.92rem' }}>
              <AlertTriangle size={17} aria-hidden="true" />
              <strong>Confirm permanent deletion (choose one option explicitly):</strong>
            </div>

            {error && (
              <div className={styles.errorBox} role="alert">
                {error}
              </div>
            )}

            <label
              className={`${styles.radioOption} ${
                mode === 'account-only' ? styles.radioOptionSelected : ''
              }`}
            >
              <input
                type="radio"
                name="deleteMode"
                value="account-only"
                checked={mode === 'account-only'}
                onChange={() => setMode('account-only')}
              />
              <span>
                <strong>(a) Delete account only</strong>
                <br />
                <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  Delete my login account and clear my email from reports. My linked transcripts stay
                  public, unlinked from my account, and anonymised (contact link removed).
                </span>
              </span>
            </label>

            <label
              className={`${styles.radioOption} ${
                mode === 'account-and-transcripts' ? styles.radioOptionSelected : ''
              }`}
            >
              <input
                type="radio"
                name="deleteMode"
                value="account-and-transcripts"
                checked={mode === 'account-and-transcripts'}
                onChange={() => setMode('account-and-transcripts')}
              />
              <span>
                <strong>(b) Delete account AND my linked transcripts (+ their Q&amp;A)</strong>
                <br />
                <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  Permanently remove my login account, clear my email from reports, and delete all{' '}
                  {transcripts.length} linked {transcripts.length === 1 ? 'transcript' : 'transcripts'}.
                </span>
              </span>
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label htmlFor="delete-password" style={{ fontSize: '0.88rem', color: 'var(--foreground)' }}>
                Re-enter your password to confirm
              </label>
              <input
                id="delete-password"
                type="password"
                className="input-field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Your current password"
              />
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDialogOpen(false)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`btn ${styles.btnDanger}`}
                disabled={deleting}
              >
                {deleting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Deleting...
                  </>
                ) : (
                  'Permanently delete'
                )}
              </button>
            </div>
          </form>
        )}
      </section>

      <div className={styles.crossLinks}>
        <Link href="/privacy">Privacy Notice</Link>
        <Link href="/terms">Terms of Use</Link>
        <Link href="/moderation">Moderation &amp; Reporting</Link>
      </div>
    </div>
  );
}
