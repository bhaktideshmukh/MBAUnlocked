import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { COLLEGES } from '@/lib/data';
import { formatDateDisplay, formatVerdict } from '@/lib/format';
import { getTranscriptTitlePreview } from '@/lib/college-filters';
import AccountClient, { type AccountTranscriptSummary } from './AccountClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your Account & Data | MBAUnlocked',
  description: 'View your linked transcript submissions and manage or delete your MBAUnlocked account and data.',
};

export default async function AccountPage() {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect('/login');
  }

  const rows = await prisma.transcript.findMany({
    where: { userId: user.id },
    include: { questions: true },
    orderBy: { createdAt: 'desc' },
  });

  const collegeNameMap = new Map(COLLEGES.map((c) => [c.id, c.name]));

  const transcripts: AccountTranscriptSummary[] = rows.map((t) => ({
    id: t.id,
    collegeId: t.collegeId,
    collegeName: collegeNameMap.get(t.collegeId) || t.collegeId,
    dateLabel: formatDateDisplay(t.date) || 'Not shared',
    verdictLabel: formatVerdict(t.verdict),
    statusLabel:
      t.moderationStatus === 'APPROVED'
        ? 'Approved'
        : t.moderationStatus === 'REJECTED'
        ? 'Rejected'
        : t.moderationStatus === 'TAKEN_DOWN'
        ? 'Taken down'
        : 'Pending review',
    preview:
      getTranscriptTitlePreview({ fullText: t.fullText, questions: t.questions }) ||
      'Interview transcript',
  }));

  return (
    <AccountClient
      user={{
        name: user.name,
        email: user.email,
        joinedLabel: formatDateDisplay(user.createdAt) || 'Not shared',
      }}
      transcripts={transcripts}
    />
  );
}
