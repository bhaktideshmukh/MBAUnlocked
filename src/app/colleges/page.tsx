import type { Metadata } from 'next';
import { prisma } from '@/lib/prisma';
import { COLLEGES } from '@/lib/data';
import { getInterviewSeasonYear } from '@/lib/format';
import type { CollegeWithStats } from '@/lib/college-filters';
import CollegesExplorer from './CollegesExplorer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Browse ${COLLEGES.length} Colleges & Admission Routes | MBAUnlocked`,
  description:
    `Explore real MBA WAT-PI interview transcripts across ${COLLEGES.length} colleges and admission routes (including IIMs, XLRI, FMS, ISB, SPJIMR, IITs, CAP, and JAP/SAP) with live counts and season info.`,
  openGraph: {
    title: `Browse ${COLLEGES.length} Colleges & Admission Routes | MBAUnlocked`,
    description:
      `Explore real MBA WAT-PI interview transcripts across ${COLLEGES.length} colleges and admission routes with live transcript counts, city search, and sorting.`,
    type: 'website',
  },
};

export default async function CollegesPage() {
  const now = new Date();

  const [countAggregates, validDateAggregates] = await Promise.all([
    prisma.transcript.groupBy({
      by: ['collegeId'],
      where: { moderationStatus: 'APPROVED' },
      _count: { _all: true },
    }),
    prisma.transcript.groupBy({
      by: ['collegeId'],
      where: {
        moderationStatus: 'APPROVED',
        date: {
          gte: new Date('2015-01-01T00:00:00.000Z'),
          lte: now,
        },
      },
      _max: { date: true },
    }),
  ]);

  const countMap = new Map(countAggregates.map((a) => [a.collegeId, a._count._all]));
  const latestDateMap = new Map(validDateAggregates.map((a) => [a.collegeId, a._max.date]));

  const collegesWithStats: CollegeWithStats[] = COLLEGES.map((college) => {
    const latestDate = latestDateMap.get(college.id) ?? null;
    return {
      id: college.id,
      name: college.name,
      city: college.city,
      transcriptCount: countMap.get(college.id) ?? 0,
      latestSeason: getInterviewSeasonYear(latestDate, now),
    };
  });

  return <CollegesExplorer colleges={collegesWithStats} />;
}
