import type { Metadata } from 'next';
import AddExperienceForm from './AddExperienceForm';

export const metadata: Metadata = {
  title: 'Share Your MBA Interview Experience | MBAUnlocked',
  description:
    'Contribute your real IIM and top Indian B-school WAT-PI interview transcript to help fellow MBA aspirants prepare.',
  openGraph: {
    title: 'Share Your MBA Interview Experience | MBAUnlocked',
    description:
      'Contribute your real IIM and top Indian B-school WAT-PI interview transcript to help fellow MBA aspirants prepare.',
    type: 'website',
  },
};

export default async function AddExperiencePage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = (await Promise.resolve(searchParams || {})) as Record<string, string | string[] | undefined>;
  const collegeId = typeof sp.collegeId === 'string' ? sp.collegeId.trim() : '';

  return <AddExperienceForm initialCollegeId={collegeId} />;
}
