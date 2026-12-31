import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Mock Questions | MBAUnlocked',
  description:
    'Enter your MBA profile and target college or admission route to generate practice WAT-PI mock interview questions using Google Gemini.',
  openGraph: {
    title: 'AI Mock Questions | MBAUnlocked',
    description:
      'Enter your MBA profile and target college or admission route to generate practice WAT-PI mock interview questions using Google Gemini.',
    type: 'website',
  },
};

export default function AiMockLayout({ children }: { children: React.ReactNode }) {
  return children;
}
