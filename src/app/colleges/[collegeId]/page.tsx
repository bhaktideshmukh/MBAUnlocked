import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BookOpen, Sparkles, Share, ChevronRight, ArrowLeft } from 'lucide-react';
import { COLLEGES } from '@/lib/data';
import { prisma } from '@/lib/prisma';
import styles from './dashboard.module.css';

export const dynamic = 'force-dynamic';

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
  const title = `${college.name} MBA Interview Prep (${label}) | MBAUnlocked`;
  const description = `Access ${count} real ${college.name} (${college.city}) interview transcripts, practice with AI Mock Questions, or share your own WAT-PI experience.`;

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

export default async function CollegeDashboardPage({
  params,
}: {
  params: Promise<{ collegeId: string }>;
}) {
  const { collegeId } = await params;
  const college = COLLEGES.find((c) => c.id === collegeId);

  if (!college) {
    notFound();
  }

  const count = await prisma.transcript.count({
    where: { collegeId: college.id, moderationStatus: 'APPROVED' },
  });

  return (
    <div className={styles.container}>
      <Link
        href="/colleges"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.5rem',
          color: 'var(--text-muted)',
          marginBottom: '2rem',
          textDecoration: 'none',
        }}
      >
        <ArrowLeft size={16} /> Back to Colleges
      </Link>

      <div className={styles.header}>
        <h1 className={styles.title}>{college.name}</h1>
        <p className={styles.subtitle}>
          {college.city} • {count} {count === 1 ? 'transcript' : 'transcripts'} available
        </p>
      </div>

      <div className={styles.grid}>
        <Link href={`/colleges/${collegeId}/explore`} className={styles.card} style={{ animationDelay: '0s' }}>
          <div className={styles.cardIcon}>
            <BookOpen size={32} />
          </div>
          <div className={styles.cardContent}>
            <h2>Explore Transcripts</h2>
            <p>Read real interview experiences matching your profile.</p>
          </div>
          <ChevronRight className={styles.cardArrow} />
        </Link>

        <Link href={`/colleges/${collegeId}/ai-mock`} className={styles.card} style={{ animationDelay: '0.1s' }}>
          <div className={styles.cardIcon}>
            <Sparkles size={32} />
          </div>
          <div className={styles.cardContent}>
            <h2>AI Mock Questions</h2>
            <p>Generate practice mock interview questions tailored to your profile using Google Gemini.</p>
          </div>
          <ChevronRight className={styles.cardArrow} />
        </Link>

        <Link href={`/add-experience?collegeId=${collegeId}`} className={styles.card} style={{ animationDelay: '0.2s' }}>
          <div className={styles.cardIcon}>
            <Share size={32} />
          </div>
          <div className={styles.cardContent}>
            <h2>Share Transcript</h2>
            <p>Help future candidates by adding your own interview experience.</p>
          </div>
          <ChevronRight className={styles.cardArrow} />
        </Link>
      </div>
    </div>
  );
}
