import type { Metadata } from 'next';
import { COLLEGES } from '@/lib/data';
import { prisma } from '@/lib/prisma';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ collegeId: string }>;
}): Promise<Metadata> {
  const { collegeId } = await params;
  const college = COLLEGES.find((c) => c.id === collegeId);
  if (!college) {
    return {
      title: 'Profile Matcher | MBAUnlocked',
      description: 'Match your profile to relevant MBA interview transcripts.',
    };
  }

  const count = await prisma.transcript.count({
    where: { collegeId: college.id, moderationStatus: 'APPROVED' },
  });
  const title = `Match Your Profile for ${college.name} (${count} Transcripts) | MBAUnlocked`;
  const description = `Enter your category, graduation field, gender, and CAT percentile to find the closest ${college.name} interview transcripts.`;

  return {
    title,
    description,
    openGraph: { title, description, type: 'website' },
  };
}

export default function ExploreLayout({ children }: { children: React.ReactNode }) {
  return children;
}
