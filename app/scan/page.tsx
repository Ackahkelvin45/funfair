import { requireUser } from '@/lib/auth';
import { Scanner } from './scanner';

export default async function Scan() {
  await requireUser();
  return (
    <>
      <div className="page-head scan-head">
        <div>
          <h1>Scan tickets</h1>
          <p className="muted">Each ticket can only be used once.</p>
        </div>
      </div>
      <Scanner />
    </>
  );
}
