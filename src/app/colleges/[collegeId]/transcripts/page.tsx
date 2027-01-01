import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { COLLEGES } from '@/lib/data';
import { prisma } from '@/lib/prisma';
import TranscriptsExplorer, {
  type ScoredSerializedTranscript,
} from './TranscriptsExplorer';

export const dynamic = 'force-dynamic';

const getCollegeTranscripts = cache(async (collegeId: string) => {
  return prisma.transcript.findMany({
    where: { collegeId, moderationStatus: 'APPROVED' },
    include: { questions: { orderBy: { position: 'asc' } } },
    orderBy: { date: 'desc' },
  });
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ collegeId: string }>;
}): Promise<Metadata> {
  const { collegeId } = await params;
  const college = COLLEGES.find((c) => c.id === collegeId);
  if (!college) {
    return {
      title: 'College Not Found | MBAUnlocked',
      description: 'The requested B-school could not be found on MBAUnlocked.',
    };
  }

  const count = await prisma.transcript.count({
    where: { collegeId: college.id, moderationStatus: 'APPROVED' },
  });
  const label = count === 1 ? '1 Transcript' : `${count} Transcripts`;
  const title = `${college.name} Interview Transcripts (${label}) | MBAUnlocked`;
  const description = `Read ${count} real ${college.name} (${college.city}) MBA interview transcripts. Filter by season, verdict, background, and work experience.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
    },
  };
}

export default async function TranscriptsPage({
  params,
  searchParams,
}: {
  params: Promise<{ collegeId: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { collegeId } = await params;
  const college = COLLEGES.find((c) => c.id === collegeId);

  if (!college) {
    notFound();
  }

  const sp = (await Promise.resolve(searchParams || {})) as Record<
    string,
    string | string[] | undefined
  >;

  const cat = typeof sp.category === 'string' ? sp.category.trim() : '';
  const grad = typeof sp.gradField === 'string' ? sp.gradField.trim() : '';
  const gen = typeof sp.gender === 'string' ? sp.gender.trim() : '';
  const percentileStr =
    typeof sp.catPercentile === 'string' ? sp.catPercentile.trim() : '';

  const hasProfile = Boolean(cat || grad || gen || percentileStr);
  const userPercentile =
    percentileStr && !Number.isNaN(parseFloat(percentileStr))
      ? parseFloat(percentileStr)
      : null;

  const dbTranscripts = await getCollegeTranscripts(college.id);

  const scored: ScoredSerializedTranscript[] = dbTranscripts.map((t) => {
    let score = 0;
    if (hasProfile) {
      if (cat && t.category === cat) score += 10;
      if (grad && t.gradField === grad) score += 10;
      if (gen && t.gender === gen) score += 10;
      if (
        userPercentile !== null &&
        t.catPercentile !== 'NA' &&
        !Number.isNaN(parseFloat(t.catPercentile)) &&
        Math.abs(parseFloat(t.catPercentile) - userPercentile) <= 2
      ) {
        score += 5;
      }
    }

    return {
      score,
      transcript: {
        id: t.id,
        collegeId: t.collegeId,
        category: t.category,
        gradField: t.gradField,
        gender: t.gender,
        catPercentile: t.catPercentile,
        workExperience: t.workExperience,
        companyName: t.companyName,
        hasMasters: t.hasMasters,
        panelSize: t.panelSize,
        date: t.date.toISOString(),
        createdAt: t.createdAt ? t.createdAt.toISOString() : null,
        verdict: t.verdict,
        anonymous: t.anonymous,
        contactInfo: t.contactInfo,
        fullText: t.fullText,
        sourceType: t.sourceType,
        interviewSeason: t.interviewSeason,
        interviewYear: t.interviewYear,
        questions: t.questions.map((q) => ({ id: q.id, q: q.q, a: q.a })),
      },
    };
  });

  if (hasProfile) {
    scored.sort((a, b) => b.score - a.score);
  }

  return (
    <TranscriptsExplorer
      collegeId={college.id}
      collegeName={college.name}
      items={scored}
      hasProfile={hasProfile}
    />
  );
}
