import type { Metadata } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

export const metadata: Metadata = {
  metadataBase: new URL('https://mba-unlocked.vercel.app'),
  title: 'MBAUnlocked | Real Indian MBA Interview Transcripts',
  description:
    'Find real WAT-PI interview transcripts from top IIMs, XLRI, FMS, ISB, IITs, and other Indian B-schools filtered to your profile.',
  openGraph: {
    siteName: 'MBAUnlocked',
    type: 'website',
    title: 'MBAUnlocked | Real Indian MBA Interview Transcripts',
    description:
      'Find real WAT-PI interview transcripts from top IIMs, XLRI, FMS, ISB, IITs, and other Indian B-schools filtered to your profile.',
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="animate-fade-in" suppressHydrationWarning>
        <Navbar />
        <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
