import { requireUser } from '@/lib/auth';
import { logout } from '@/app/actions';
import { NavLink } from '@/app/nav-link';
import { Icon } from '@/app/icons';

const ADMIN_LINKS = [
  { href: '/dashboard', icon: 'dashboard', children: 'Home' },
  { href: '/live', icon: 'activity', children: 'Live' },
  { href: '/scan', icon: 'scan', children: 'Scan' },
  { href: '/tickets', icon: 'ticket', children: 'Tickets' },
  { href: '/payments', icon: 'wallet', children: 'Payments' },
  { href: '/users', icon: 'users', children: 'Users' },
] as const;
const links = (role: string) => (role === 'ADMIN' ? ADMIN_LINKS : ADMIN_LINKS.filter((l) => l.href === '/scan'));

// Staff-only area: every page in this group needs a login
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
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
  );
}
