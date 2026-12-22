import type { Schemas } from '@seatlock/api-client';
import { type ComponentProps, type ReactNode, useId } from 'react';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

type Problem = Schemas['Problem'] & Partial<Pick<Schemas['ValidationProblem'], 'errors'>>;

/** A labelled input whose error is announced and linked to it. */
export function Field({
  label,
  error,
  hint,
  ...input
}: { label: string; error: string | undefined; hint?: string } & ComponentProps<'input'>) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        className="mt-1 block w-full rounded-md border border-ink-muted bg-surface px-3 py-2 aria-invalid:border-timer-danger"
        {...input}
      />
      {note && (
        <p
          id={`${id}-note`}
          className={`mt-1 text-sm ${error ? 'text-timer-danger' : 'text-ink-muted'}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-md bg-surface-muted p-3 text-sm text-timer-danger">
      {children}
    </p>
  );
}

export function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full rounded-md bg-ink px-4 py-2 font-medium text-surface disabled:opacity-60"
    >
      {busy ? 'Please wait…' : children}
    </button>
  );
}

/** The narrow page layout the sign-in screens share. */
export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </section>
  );
}

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'The email or password is incorrect.',
  ACCOUNT_DISABLED: 'This account has been disabled.',
  EMAIL_TAKEN: 'This email is already registered. Log in or reset your password.',
};
const UNEXPECTED = 'Something went wrong. Please try again in a moment.';

/**
 * Shows an API error on the form: next to the fields it names, or as a general message. Call it
 * with no response when the request itself failed.
 */
export function showProblem<T extends FieldValues>(
  setError: UseFormSetError<T>,
  fields: Path<T>[],
  problem?: Problem,
  response?: Response,
): void {
  const known = problem?.errors?.filter(({ path }) => (fields as string[]).includes(path)) ?? [];
  known.forEach(({ path, message }) => setError(path as Path<T>, { message }));
  if (known.length > 0) return;

  const wait = Number(response?.headers.get('Retry-After'));
  const message =
    response?.status === 429
      ? `Too many attempts. Try again in ${wait > 60 ? `${Math.ceil(wait / 60)} minutes` : `${wait || 60} seconds`}.`
      : (MESSAGES[problem?.code ?? ''] ?? UNEXPECTED);
  setError('root', { message });
}
