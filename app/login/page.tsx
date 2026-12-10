import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getUser } from '@/lib/auth';
import { login } from '@/app/actions';
import { ActionForm } from '@/app/action-form';
import { Icon } from '@/app/icons';

export default async function Login() {
  if (await getUser()) redirect('/dashboard');
  const firstRun = (await db.user.count()) === 0;
  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="brand"><span className="brand-logo"><Icon name="ticket" /></span>FunFair</div>
        <div>
          <h1>Event entry, made simple.</h1>
          <p>Generate QR tickets, scan guests in at the gate and watch attendance live.</p>
          <ul>
            <li><Icon name="ticket" />QR tickets in seconds</li>
            <li><Icon name="scan" />Fast scanning from any phone</li>
            <li><Icon name="chart" />Live attendance dashboard</li>
          </ul>
        </div>
        <small>© {new Date().getFullYear()} FunFair Event Manager</small>
      </section>

      <section className="login-side">
        <div className="login">
          <h2>{firstRun ? 'Create admin account' : 'Welcome back'}</h2>
          <p className="muted">
            {firstRun ? 'No users yet. This first account will be the admin.' : 'Log in to manage your event.'}
          </p>
          <ActionForm action={login} submit={firstRun ? 'Create admin' : 'Log in'}>
            <label>Username<input name="username" placeholder="Enter your username" autoComplete="username" required /></label>
            <label>Password
              <input name="password" type="password" placeholder={firstRun ? 'At least 8 characters' : 'Enter your password'}
                autoComplete={firstRun ? 'new-password' : 'current-password'} required />
            </label>
          </ActionForm>
        </div>
      </section>
    </div>
  );
}
