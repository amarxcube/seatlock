import { describe, expect, it } from 'vitest';
import { passwordResetEmail } from './password-reset.email.js';

describe('passwordResetEmail', () => {
  it('puts the token after # and escapes the name', () => {
    const email = passwordResetEmail(
      { email: 'a@example.com', name: '<a href="//evil">Hi</a>', token: 'TOKEN' },
      'https://web.example.com',
    );
    expect(email.text).toContain('https://web.example.com/reset-password#token=TOKEN');
    expect(email.html).toContain('&lt;a href=&quot;//evil&quot;&gt;');
    expect(email.html).not.toContain('<a href="//evil"');
  });
});
