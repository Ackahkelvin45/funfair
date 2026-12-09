'use client';

import { useActionState } from 'react';

type State = { error?: string; ok?: string } | undefined;

/** Form wrapper that shows the action's error/ok message and resets on success. */
export function ActionForm({ action, submit, className, children }: {
  action: (s: State, f: FormData) => Promise<State>;
  submit: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className}>
      {children}
      <button disabled={pending}>{pending ? '…' : submit}</button>
      {state?.error && <p className="error">{state.error}</p>}
      {state?.ok && <p className="ok">{state.ok}</p>}
    </form>
  );
}
