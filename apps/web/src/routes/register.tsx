import { zodResolver } from '@hookform/resolvers/zod';
import { PASSWORD_MIN_LENGTH, RegisterRequest } from '@seatlock/shared';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { Field, FormError, FormPage, SubmitButton, showProblem } from '../components/form';
import { authApi, signedIn } from '../session/session';

export function Component() {
  const { search } = useLocation();
  const { register, handleSubmit, setError, formState } = useForm({
    resolver: zodResolver(RegisterRequest),
    defaultValues: { name: '', email: '', password: '' },
  });

  const submit = handleSubmit(async (body) => {
    try {
      const { data, error, response } = await authApi.POST('/auth/register', { body });
      if (data) signedIn(data);
      else showProblem(setError, ['name', 'email', 'password'], error, response);
    } catch {
      showProblem(setError, []);
    }
  });

  return (
    <FormPage title="Create an account">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{formState.errors.root?.message}</FormError>
        <Field
          label="Name"
          autoComplete="name"
          error={formState.errors.name?.message}
          {...register('name')}
        />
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
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters`}
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <SubmitButton busy={formState.isSubmitting}>Create account</SubmitButton>
      </form>
      <p className="text-sm">
        Already have an account?{' '}
        <Link to={`/login${search}`} className="underline">
          Log in
        </Link>
      </p>
    </FormPage>
  );
}
