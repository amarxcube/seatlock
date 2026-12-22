import { zodResolver } from '@hookform/resolvers/zod';
import { PASSWORD_MIN_LENGTH, ResetPasswordRequest } from '@seatlock/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { Field, FormError, FormPage, SubmitButton, showProblem } from '../components/form';
import { authApi, signedOut } from '../session/session';

const NewPassword = ResetPasswordRequest.pick({ password: true });

/** Opened from the reset email: /reset-password#token=… */
export function Component() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token');
  // The token, not a flag: opening a newer link in this tab only changes the hash.
  const [rejected, setRejected] = useState<string | null>(null);
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(NewPassword),
    defaultValues: { password: '' },
  });

  const submit = handleSubmit(async ({ password }) => {
    if (!token) return;
    try {
      const { error, response } = await authApi.POST('/auth/reset-password', {
        body: { token, password },
      });
      if (response.ok) {
        signedOut(); // the API has ended every session, including one in this browser
        await navigate('/login', { replace: true, state: { passwordChanged: true } });
      } else if (error?.code === 'RESET_TOKEN_INVALID') {
        setRejected(token);
      } else {
        showProblem(setError, ['password'], error, response);
      }
    } catch {
      showProblem(setError, []);
    }
  });

  if (!token || token === rejected) {
    return (
      <FormPage title="This link no longer works">
        <p role="alert">Reset links work once and expire after 30 minutes.</p>
        <Link to="/forgot-password" className="underline">
          Request a new link
        </Link>
      </FormPage>
    );
  }

  return (
    <FormPage title="Choose a new password">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{formState.errors.root?.message}</FormError>
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <SubmitButton busy={formState.isSubmitting}>Change password</SubmitButton>
      </form>
    </FormPage>
  );
}
