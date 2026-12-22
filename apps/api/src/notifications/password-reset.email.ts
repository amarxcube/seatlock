import { RESET_TOKEN_MINUTES, type ResetEmail } from '../password-reset/password-reset.service.js';
import type { Email } from './mailer.js';

/**
 * The token goes after `#`, which browsers never send to a server, so it can't end up in access
 * logs or Referer headers.
 *
 * No greeting by name: anyone can register someone else's address with a name of their choosing,
 * and it would become their text, or even a link, in an email from us.
 */
export function passwordResetEmail({ email, token }: ResetEmail, webOrigin: string): Email {
  const link = `${webOrigin}/reset-password#token=${token}`;
  const expiry = `The link works once and expires in ${RESET_TOKEN_MINUTES} minutes.`;
  const ignore = "If you didn't ask for this, you can ignore this email.";
  return {
    to: email,
    subject: 'Reset your SeatLock password',
    text: `Choose a new password here:\n${link}\n\n${expiry}\n${ignore}\n`,
    html: `<p><a href="${link}">Choose a new password</a></p>
<p>${expiry} ${ignore}</p>`,
  };
}
