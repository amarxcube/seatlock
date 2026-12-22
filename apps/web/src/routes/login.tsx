import { zodResolver } from '@hookform/resolvers/zod';
import { LoginRequest } from '@seatlock/shared';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { Field, FormError, FormPage, SubmitButton, showProblem } from '../components/form';
import { authApi, signedIn } from '../session/session';

export function Component() {
  const { search, state } = useLocation();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(LoginRequest),
    defaultValues: { email: '', password: '' },
  });

  const submit = handleSubmit(async (body) => {
    try {
      const { data, error, response } = await authApi.POST('/auth/login', { body });
      if (data)
        signedIn(data); // GuestOnly then moves on to the page they came from
      else showProblem(setError, ['email', 'password'], error, response);
    } catch {
      showProblem(setError, []);
    }
  });

  return (
    <FormPage title="Log in">
      {(state as { passwordChanged?: boolean } | null)?.passwordChanged && (
        <p role="status" className="rounded-md bg-surface-muted p-3 text-sm">
          Your password has been changed. Log in with the new one.
        </p>
      )}
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{formState.errors.root?.message}</FormError>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <SubmitButton busy={formState.isSubmitting}>Log in</SubmitButton>
      </form>
      <p className="text-sm">
        <Link to="/forgot-password" className="underline">
          Forgot your password?
        </Link>
      </p>
      <p className="text-sm">
        New here?{' '}
        <Link to={`/register${search}`} className="underline">
          Create an account
        </Link>
      </p>
    </FormPage>
  );
}
