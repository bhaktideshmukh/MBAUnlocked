import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Sign In | MBAUnlocked',
  description: 'Sign in to your MBAUnlocked account to manage your contributed interview experiences.',
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
