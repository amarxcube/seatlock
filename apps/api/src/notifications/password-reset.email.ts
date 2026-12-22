import { RESET_TOKEN_MINUTES, type ResetEmail } from '../password-reset/password-reset.service.js';
import type { Email } from './mailer.js';

/**
 * The token goes after `#`, which browsers never send to a server, so it can't end up in access
 * logs or Referer headers.
 */
export function passwordResetEmail({ email, name, token }: ResetEmail, webOrigin: string): Email {
  const link = `${webOrigin}/reset-password#token=${token}`;
  const expiry = `The link works once and expires in ${RESET_TOKEN_MINUTES} minutes.`;
  const ignore = "If you didn't ask for this, you can ignore this email.";
  return {
    to: email,
    subject: 'Reset your SeatLock password',
    text: `Hi ${name},\n\nChoose a new password here:\n${link}\n\n${expiry}\n${ignore}\n`,
    html: `<p>Hi ${escapeHtml(name)},</p>
<p><a href="${link}">Choose a new password</a></p>
<p>${expiry} ${ignore}</p>`,
  };
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Names are chosen by users, so they must not be able to inject markup into our emails. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}
