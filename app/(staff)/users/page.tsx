import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { createUser, deleteUser } from '@/app/actions';
import { ActionForm } from '@/app/action-form';
import { Icon } from '@/app/icons';

export const dynamic = 'force-dynamic';

export default async function Users() {
  const me = await requireUser('ADMIN');
  const users = await db.user.findMany({ orderBy: { createdAt: 'asc' }, include: { _count: { select: { scans: true } } } });
  const admins = users.filter((u) => u.role === 'ADMIN').length;

  return (
    <>
      <div className="page-head">
        <h1>Users</h1>
        <p className="muted">Admins manage everything. Scanners can only scan tickets.</p>
      </div>

      <div className="stats">
        <div className="stat blue"><span className="icon"><Icon name="users" size={22} /></span><div><b>{users.length}</b><span>Total users</span></div></div>
        <div className="stat amber"><span className="icon"><Icon name="shield" size={22} /></span><div><b>{admins}</b><span>Admins</span></div></div>
        <div className="stat green"><span className="icon"><Icon name="scan" size={22} /></span><div><b>{users.length - admins}</b><span>Scanners</span></div></div>
      </div>

      <div className="card">
        <h2>Add user</h2>
        <ActionForm action={createUser} submit={<><Icon name="plus" size={18} />Add user</>} className="row">
          <label className="grow">Username<input name="username" required autoComplete="off" placeholder="e.g. gate1" /></label>
          <label className="grow">Password<input name="password" type="password" minLength={8} required autoComplete="new-password" placeholder="At least 8 characters" /></label>
          <label>Role
            <select name="role" defaultValue="SCANNER">
              <option value="SCANNER">Scanner</option>
              <option value="ADMIN">Admin</option>
            </select>
          </label>
        </ActionForm>
      </div>

      <div className="card">
        <h2>All users</h2>
        <table>
          <thead><tr><th>User</th><th>Role</th><th>Scans</th><th>Added</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <span className="user-cell">
                    <span className="avatar">{u.username[0]}</span>
                    <b>{u.username}</b>
                    {u.id === me.id && <span className="badge UNUSED">You</span>}
                  </span>
                </td>
                <td><span className={`badge role-${u.role}`}>{u.role === 'ADMIN' ? 'Admin' : 'Scanner'}</span></td>
                <td>{u._count.scans.toLocaleString()}</td>
                <td className="muted">{u.createdAt.toLocaleDateString()}</td>
                <td style={{ textAlign: 'right' }}>
                  {u.id !== me.id && (
                    <form action={deleteUser}><input type="hidden" name="id" value={u.id} /><button className="danger"><Icon name="trash" size={16} />Delete</button></form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
