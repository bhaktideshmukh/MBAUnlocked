import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Create Account | MBAUnlocked',
  description: 'Create an MBAUnlocked account to save and share MBA interview transcripts.',
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
