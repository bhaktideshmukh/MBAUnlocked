import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { findDuplicateCandidateIds } from '@/lib/moderation';
import styles from '@/components/LegalPage.module.css';
import AdminModerationClient from './AdminModerationClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Moderation Queue | MBAUnlocked',
  description: 'Internal moderation queue for pending transcripts, reports, and takedowns.',
};

export default async function AdminModerationPage() {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect('/login');
  }
  if (user.role !== 'ADMIN') {
    return (
      <div className={styles.container}>
        <section className={styles.dangerCard}>
          <h2>403 — Admin Access Required</h2>
          <p style={{ color: 'var(--text-muted)' }}>
            This page is restricted to moderators.
          </p>
        </section>
      </div>
    );
  }

  const [pendingTranscripts, allForDup, openReports, recentLogs] = await Promise.all([
    prisma.transcript.findMany({
      where: { moderationStatus: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 100,
    }),
    prisma.transcript.findMany({
      select: { id: true, collegeId: true, interviewYear: true, fullText: true },
    }),
    prisma.report.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 100,
    }),
    prisma.moderationAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
  ]);

  return (
    <AdminModerationClient
      pendingTranscripts={pendingTranscripts.map((t) => ({
        id: t.id,
        collegeId: t.collegeId,
        sourceType: t.sourceType,
        catPercentile: t.catPercentile,
        gradField: t.gradField,
        verdict: t.verdict,
        date: t.date.toISOString(),
        fullText: t.fullText,
        duplicateCandidateIds: findDuplicateCandidateIds(t, allForDup),
      }))}
      openReports={openReports.map((r) => ({
        id: r.id,
        transcriptId: r.transcriptId,
        collegeId: r.collegeId,
        category: r.category,
        message: r.message,
        createdAt: r.createdAt.toISOString(),
      }))}
      recentLogs={recentLogs.map((l) => ({
        id: l.id,
        targetType: l.targetType,
        targetId: l.targetId,
        action: l.action,
        actorUserId: l.actorUserId,
        reason: l.reason,
        createdAt: l.createdAt.toISOString(),
      }))}
    />
  );
}
