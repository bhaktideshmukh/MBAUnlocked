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
      title: 'AI Mock Questions | MBAUnlocked',
      description: 'Generate personalized MBA mock interview questions using Google Gemini.',
    };
  }

  const count = await prisma.transcript.count({
    where: { collegeId: college.id, moderationStatus: 'APPROVED' },
  });
  const title = `AI Mock Questions for ${college.name} (${count} Transcripts) | MBAUnlocked`;
  const description = `Generate tailored mock interview questions for ${college.name} (${college.city}) using Google Gemini.`;

  return {
    title,
    description,
    openGraph: { title, description, type: 'website' },
  };
}

export default function CollegeAiMockLayout({ children }: { children: React.ReactNode }) {
  return children;
}
