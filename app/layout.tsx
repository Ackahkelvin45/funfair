import './globals.css';
import { getUser } from '@/lib/auth';
import { logout } from './actions';
import { NavLink } from './nav-link';
import { Icon } from './icons';

import type { Metadata, Viewport } from 'next';
import { Montserrat, Roboto } from 'next/font/google';

const body = Roboto({ subsets: ['latin'], weight: ['400', '500', '700'], variable: '--font-body' });
const heading = Montserrat({ subsets: ['latin'], variable: '--font-heading' });

export const metadata: Metadata = {
  title: 'FunFair Event Manager',
  appleWebApp: { capable: true, title: 'FunFair', statusBarStyle: 'black-translucent' },
  icons: { icon: '/pwa-icon/64', apple: '/pwa-icon/180' },
};
export const viewport: Viewport = { themeColor: '#13206b', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

const ADMIN_LINKS = [
  { href: '/', icon: 'dashboard', children: 'Home' },
  { href: '/live', icon: 'activity', children: 'Live' },
  { href: '/scan', icon: 'scan', children: 'Scan' },
  { href: '/tickets', icon: 'ticket', children: 'Tickets' },
  { href: '/users', icon: 'users', children: 'Users' },
] as const;
const links = (role: string) => (role === 'ADMIN' ? ADMIN_LINKS : ADMIN_LINKS.filter((l) => l.href === '/scan'));

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  return (
    <html lang="en" className={`${body.variable} ${heading.variable}`}>
      <body>
        {user ? (
          <div className="shell">
            <aside className="sidebar">
              <div className="brand"><span className="brand-logo"><Icon name="ticket" /></span>FunFair</div>
              {links(user.role).map((l) => <NavLink key={l.href} {...l} />)}
              <form action={logout} className="bottom">
                <button className="nav-link"><Icon name="logout" />Log out</button>
              </form>
            </aside>

            {/* Phones: slim top bar + bottom tab bar instead of the sidebar */}
            <header className="mobile-top">
              <div className="brand"><span className="brand-logo"><Icon name="ticket" size={18} /></span>FunFair</div>
              <span className="avatar" title={user.username}>{user.username[0]}</span>
              <form action={logout}><button className="icon-btn" aria-label="Log out"><Icon name="logout" /></button></form>
            </header>

            <div className="content">
              <header className="topbar">
                <span className="avatar">{user.username[0]}</span>
                <span className="who"><b>{user.username}</b><small>{user.role.toLowerCase()}</small></span>
              </header>
              <main>{children}</main>
            </div>

            {links(user.role).length > 1 && (
              <nav className="tabbar">{links(user.role).map((l) => <NavLink key={l.href} {...l} />)}</nav>
            )}
          </div>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
