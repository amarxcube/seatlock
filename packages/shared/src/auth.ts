import { z } from 'zod';

// Input rules for docs/api/openapi.yaml `/auth/*` and `/me`, shared by the API and the web forms.

export const PASSWORD_MIN_LENGTH = 10;

const Email = z
  .string()
  .trim()
  .pipe(z.email('Enter a valid email address').max(254, 'This email address is too long'));

/** Length only; the API also rejects common passwords (the list is too large to ship to browsers). */
export const Password = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, 'Use at most 128 characters');

const Name = z.string().trim().min(1, 'Enter your name').max(100, 'Use at most 100 characters');

export const RegisterRequest = z.object({ email: Email, password: Password, name: Name });
export type RegisterRequest = z.infer<typeof RegisterRequest>;

/** Doesn't repeat the password policy: a login must not reveal why a password can't be right. */
export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const ForgotPasswordRequest = z.object({ email: Email });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

export const ResetPasswordRequest = z.object({
  token: z.string().min(1).max(200),
  password: Password,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export const UpdateMeRequest = z
  .object({ name: Name.optional() })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to change');
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;
