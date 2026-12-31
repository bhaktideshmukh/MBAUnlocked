'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, PlusCircle, LogIn, User, LogOut, Menu, X } from 'lucide-react';
import styles from './Navbar.module.css';
import { useState, useEffect } from 'react';

interface NavUser {
  id: string;
  name: string;
  email: string;
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<NavUser | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setUser(data?.user ?? null);
        setAuthLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setAuthLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setMobileOpen(false);
    router.push('/');
    router.refresh();
  };

  const closeMobile = () => setMobileOpen(false);

  return (
    <header className={styles.header}>
      <div className={styles.navContainer}>
        <Link href="/" className={styles.logo} onClick={closeMobile}>
          <BookOpen className={styles.logoIcon} aria-hidden="true" />
          <span className={styles.logoText}>
            MBA<span className="text-gradient">Unlocked</span>
          </span>
        </Link>

        <nav className={styles.navLinks} aria-label="Primary navigation">
          <Link
            href="/colleges"
            className={`${styles.link} ${pathname.includes('/colleges') ? styles.active : ''}`}
          >
            Explore Transcripts
          </Link>
          <Link
            href="/ai-mock"
            className={`${styles.link} ${pathname.includes('/ai-mock') ? styles.active : ''}`}
          >
            AI Mock Questions
          </Link>
          <Link
            href="/add-experience"
            className={`${styles.link} ${pathname.includes('/add-experience') ? styles.active : ''}`}
          >
            <PlusCircle size={17} aria-hidden="true" />
            Share Experience
          </Link>
        </nav>

        <div className={styles.authActions}>
          {!authLoaded ? null : user ? (
            <>
              <Link
                href="/account"
                className={`${styles.link} ${pathname === '/account' ? styles.active : ''}`}
              >
                <User size={16} aria-hidden="true" />
                {user.name.split(' ')[0] || 'Account'}
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className={styles.logoutBtn}
              >
                <LogOut size={15} aria-hidden="true" />
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className={`${styles.link} ${pathname === '/login' ? styles.active : ''}`}
              >
                <LogIn size={16} aria-hidden="true" />
                Sign In
              </Link>
              <Link href="/register" className={styles.registerBtn}>
                Register
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className={styles.mobileToggle}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-panel"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {mobileOpen && (
        <div id="mobile-nav-panel" className={styles.mobilePanel}>
          <Link href="/colleges" className={styles.mobileLink} onClick={closeMobile}>
            Explore Transcripts
          </Link>
          <Link href="/ai-mock" className={styles.mobileLink} onClick={closeMobile}>
            AI Mock Questions
          </Link>
          <Link href="/add-experience" className={styles.mobileLink} onClick={closeMobile}>
            Share Experience
          </Link>
          <div className={styles.mobileDivider} />
          {user ? (
            <>
              <Link href="/account" className={styles.mobileLink} onClick={closeMobile}>
                Account ({user.name})
              </Link>
              <button type="button" className={styles.mobileLinkBtn} onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className={styles.mobileLink} onClick={closeMobile}>
                Sign In
              </Link>
              <Link href="/register" className={styles.mobileLink} onClick={closeMobile}>
                Register
              </Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}
