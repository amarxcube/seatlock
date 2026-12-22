import { zodResolver } from '@hookform/resolvers/zod';
import { ForgotPasswordRequest } from '@seatlock/shared';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { Field, FormError, FormPage, SubmitButton, showProblem } from '../components/form';
import { authApi } from '../session/session';

export function Component() {
  const { register, handleSubmit, setError, formState, getValues } = useForm({
    resolver: zodResolver(ForgotPasswordRequest),
    defaultValues: { email: '' },
  });

  const submit = handleSubmit(async (body) => {
    try {
      const { error, response } = await authApi.POST('/auth/forgot-password', { body });
      if (!response.ok) showProblem(setError, ['email'], error, response);
    } catch {
      showProblem(setError, []);
    }
  });

  if (formState.isSubmitSuccessful) {
    return (
      <FormPage title="Check your email">
        {/* "If": the API doesn't say whether the account exists, and neither do we. */}
        <p role="status">
          If <strong>{getValues('email')}</strong> has an account, we've sent a link to reset the
          password. It works for 30 minutes.
        </p>
        <Link to="/login" className="underline">
          Back to log in
        </Link>
      </FormPage>
    );
  }

  return (
    <FormPage title="Reset your password">
      <p className="text-ink-muted">Enter your email and we'll send you a link.</p>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{formState.errors.root?.message}</FormError>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <SubmitButton busy={formState.isSubmitting}>Send reset link</SubmitButton>
      </form>
      <Link to="/login" className="text-sm underline">
        Back to log in
      </Link>
    </FormPage>
  );
}
