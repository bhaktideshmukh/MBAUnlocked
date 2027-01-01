'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { COLLEGES } from '@/lib/data';
import { extractApiErrorMessage } from '@/lib/api-error-client';
import { formatSourceLabel } from '@/lib/moderation';
import styles from '@/components/LegalPage.module.css';

export interface PendingTranscriptItem {
  id: string;
  collegeId: string;
  sourceType: string;
  catPercentile: string;
  gradField: string;
  verdict: string;
  date: string;
  fullText: string | null;
  duplicateCandidateIds: string[];
}

export interface OpenReportItem {
  id: string;
  transcriptId: string | null;
  collegeId: string;
  category: string;
  message: string;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  targetType: string;
  targetId: string;
  action: string;
  actorUserId: string;
  reason: string | null;
  createdAt: string;
}

export default function AdminModerationClient({
  pendingTranscripts: initialPending,
  openReports: initialReports,
  recentLogs,
}: {
  pendingTranscripts: PendingTranscriptItem[];
  openReports: OpenReportItem[];
  recentLogs: AuditLogItem[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(initialPending);
  const [reports, setReports] = useState(initialReports);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCollegeId, setEditCollegeId] = useState('');
  const [editVerdict, setEditVerdict] = useState('');
  const [editText, setEditText] = useState('');
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [takedownId, setTakedownId] = useState('');
  const [takedownReason, setTakedownReason] = useState('');

  const callAction = async (key: string, payload: Record<string, unknown>, onSuccess: () => void) => {
    setError('');
    setNotice('');
    setBusyId(key);
    try {
      const res = await fetch('/api/admin/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(extractApiErrorMessage(data, 'Action failed.'));
        return;
      }
      onSuccess();
      setNotice(`Action ${data.action} completed for ${data.targetId}.`);
      router.refresh();
    } catch {
      setError('Network error while executing moderation action.');
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (item: PendingTranscriptItem) => {
    setEditingId(item.id);
    setEditCollegeId(item.collegeId);
    setEditVerdict(item.verdict);
    setEditText(item.fullText || '');
  };

  return (
    <div className={styles.container} style={{ maxWidth: '980px' }}>
      <header className={styles.header}>
        <h1>Admin Moderation Queue</h1>
        <p className={styles.lead}>
          {pending.length} pending transcript(s) &bull; {reports.length} open report(s)
        </p>
      </header>

      {error && (
        <div className={styles.errorBox} role="alert" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}
      {notice && (
        <div className={styles.callout} role="status" style={{ marginBottom: '1rem' }}>
          {notice}
        </div>
      )}

      {/* Pending transcripts */}
      <section className={styles.section}>
        <h2>Pending Transcripts ({pending.length})</h2>
        {pending.length === 0 ? (
          <p>Queue is clear.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {pending.map((item) => {
              const reason = reasonDrafts[item.id] ?? '';
              const isEditing = editingId === item.id;

              return (
                <div
                  key={item.id}
                  style={{
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1.15rem',
                    background: 'var(--surface-2)',
                  }}
                >
                  <p style={{ color: 'var(--foreground)', fontWeight: 600, marginBottom: '0.35rem' }}>
                    {item.collegeId} &bull; {formatSourceLabel(item.sourceType)} &bull; %ile: {item.catPercentile} &bull; Grad: {item.gradField} &bull; Verdict: {item.verdict}
                  </p>
                  <p style={{ fontSize: '0.8rem', marginBottom: '0.5rem' }}>
                    ID: <code>{item.id}</code> &bull; Date: {item.date.slice(0, 10)}
                  </p>
                  {item.duplicateCandidateIds.length > 0 && (
                    <p style={{ color: '#facc15', fontSize: '0.84rem', marginBottom: '0.6rem' }}>
                      Possible duplicate of: {item.duplicateCandidateIds.join(', ')}
                    </p>
                  )}

                  {isEditing ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '0.85rem' }}>
                      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <select
                          className="input-field"
                          value={editCollegeId}
                          onChange={(e) => setEditCollegeId(e.target.value)}
                          style={{ maxWidth: '240px' }}
                        >
                          {COLLEGES.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <select
                          className="input-field"
                          value={editVerdict}
                          onChange={(e) => setEditVerdict(e.target.value)}
                          style={{ maxWidth: '180px' }}
                        >
                          {['Converted', 'Waitlisted', 'Rejected', 'Unknown', 'NA'].map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </div>
                      <textarea
                        className="input-field"
                        rows={8}
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                      />
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyId === item.id}
                          onClick={() =>
                            callAction(
                              item.id,
                              {
                                action: 'EDIT_APPROVE',
                                transcriptId: item.id,
                                reason: reason || 'Edited and approved',
                                updates: {
                                  collegeId: editCollegeId,
                                  verdict: editVerdict,
                                  fullText: editText,
                                },
                              },
                              () => {
                                setEditingId(null);
                                setPending((prev) => prev.filter((p) => p.id !== item.id));
                              }
                            )
                          }
                        >
                          Save &amp; Approve
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <pre
                      style={{
                        whiteSpace: 'pre-wrap',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        background: 'var(--surface-1)',
                        padding: '0.85rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.82rem',
                        marginBottom: '0.85rem',
                        color: 'var(--foreground)',
                      }}
                    >
                      {item.fullText || '(no fullText)'}
                    </pre>
                  )}

                  <input
                    type="text"
                    className="input-field"
                    placeholder="Reason / note (required for reject)"
                    value={reason}
                    onChange={(e) =>
                      setReasonDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    style={{ marginBottom: '0.65rem' }}
                  />

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === item.id}
                      onClick={() =>
                        callAction(
                          item.id,
                          { action: 'APPROVE', transcriptId: item.id, reason: reason || undefined },
                          () => setPending((prev) => prev.filter((p) => p.id !== item.id))
                        )
                      }
                    >
                      Approve
                    </button>
                    {!isEditing && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyId === item.id}
                        onClick={() => startEdit(item)}
                      >
                        Edit &amp; Approve
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn ${styles.btnDanger}`}
                      disabled={busyId === item.id}
                      onClick={() =>
                        callAction(
                          item.id,
                          { action: 'REJECT', transcriptId: item.id, reason },
                          () => setPending((prev) => prev.filter((p) => p.id !== item.id))
                        )
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* PR 1 Reports queue */}
      <section className={styles.section}>
        <h2>Open Reports &amp; Correction Requests ({reports.length})</h2>
        {reports.length === 0 ? (
          <p>No open reports.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {reports.map((r) => {
              const note = reasonDrafts[`rep-${r.id}`] ?? '';
              return (
                <div
                  key={r.id}
                  style={{
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem',
                    background: 'var(--surface-2)',
                  }}
                >
                  <p style={{ color: 'var(--foreground)', fontWeight: 600, marginBottom: '0.25rem' }}>
                    {r.category} &bull; College: {r.collegeId}
                    {r.transcriptId ? ` • Transcript: ${r.transcriptId}` : ''}
                  </p>
                  <p style={{ marginBottom: '0.65rem' }}>{r.message}</p>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="Resolution note (optional)"
                    value={note}
                    onChange={(e) =>
                      setReasonDrafts((prev) => ({ ...prev, [`rep-${r.id}`]: e.target.value }))
                    }
                    style={{ marginBottom: '0.6rem' }}
                  />
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === r.id}
                      onClick={() =>
                        callAction(
                          r.id,
                          { action: 'REPORT_RESOLVE', reportId: r.id, reason: note || undefined },
                          () => setReports((prev) => prev.filter((x) => x.id !== r.id))
                        )
                      }
                    >
                      Mark Resolved
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={busyId === r.id}
                      onClick={() =>
                        callAction(
                          r.id,
                          { action: 'REPORT_DISMISS', reportId: r.id, reason: note || undefined },
                          () => setReports((prev) => prev.filter((x) => x.id !== r.id))
                        )
                      }
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Takedown by Transcript ID */}
      <section className={styles.dangerCard}>
        <h2>Take Down an Approved Transcript</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <input
            type="text"
            className="input-field"
            placeholder="Transcript UUID"
            value={takedownId}
            onChange={(e) => setTakedownId(e.target.value)}
          />
          <input
            type="text"
            className="input-field"
            placeholder="Takedown reason (required, min 3 chars)"
            value={takedownReason}
            onChange={(e) => setTakedownReason(e.target.value)}
          />
          <button
            type="button"
            className={`btn ${styles.btnDanger}`}
            disabled={busyId === 'takedown'}
            style={{ alignSelf: 'flex-start' }}
            onClick={() =>
              callAction(
                'takedown',
                { action: 'TAKEDOWN', transcriptId: takedownId, reason: takedownReason },
                () => {
                  setTakedownId('');
                  setTakedownReason('');
                }
              )
            }
          >
            Take Down
          </button>
        </div>
      </section>

      {/* Recent audit log */}
      <section className={styles.section} style={{ marginTop: '1.5rem' }}>
        <h2>Recent Moderation Audit Log ({recentLogs.length})</h2>
        {recentLogs.length === 0 ? (
          <p>No moderation actions logged yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Actor</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {recentLogs.map((l) => (
                  <tr key={l.id}>
                    <td>{l.createdAt.slice(0, 19).replace('T', ' ')}</td>
                    <td>{l.action}</td>
                    <td>
                      {l.targetType}:{l.targetId.slice(0, 8)}
                    </td>
                    <td>{l.actorUserId.slice(0, 8)}</td>
                    <td>{l.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
