import { expect, it } from 'vitest';
import { passwordResetEmail } from './password-reset.email.js';

it('links to the web app with the token after #', () => {
  const email = passwordResetEmail(
    { email: 'a@example.com', token: 'TOKEN' },
    'https://web.example.com',
  );
  expect(email.to).toBe('a@example.com');
  for (const body of [email.text, email.html]) {
    expect(body).toContain('https://web.example.com/reset-password#token=TOKEN');
  }
});
