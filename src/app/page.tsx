import type { Metadata } from 'next';
import styles from './page.module.css';
import HeroSection from '@/components/HeroSection';
import CampusGallery from '@/components/CampusGallery';

export const metadata: Metadata = {
  title: 'MBAUnlocked | Real Stories, Real Interviews, Real Converts',
  description:
    'Prepare for IIM and top Indian B-school WAT-PI interviews with real candidate transcripts and profile-aware preparation tools.',
  openGraph: {
    title: 'MBAUnlocked | Real Stories, Real Interviews, Real Converts',
    description:
      'Prepare for IIM and top Indian B-school WAT-PI interviews with real candidate transcripts and profile-aware preparation tools.',
    type: 'website',
    url: '/',
  },
};

export default function Home() {
  return (
    <div className={styles.container}>
      <div className={styles.heroGlow}></div>
      <HeroSection />
      <CampusGallery />
    </div>
  );
}
