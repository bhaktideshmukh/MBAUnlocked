import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Interview Question Predictor | MBAUnlocked',
  description:
    'Enter your MBA profile and target B-school to generate probable WAT-PI interview questions inspired by real past transcripts.',
  openGraph: {
    title: 'AI Interview Question Predictor | MBAUnlocked',
    description:
      'Enter your MBA profile and target B-school to generate probable WAT-PI interview questions inspired by real past transcripts.',
    type: 'website',
  },
};

export default function AiMockLayout({ children }: { children: React.ReactNode }) {
  return children;
}
