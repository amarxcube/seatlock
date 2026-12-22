/** Every side effect that goes through the outbox (ADR-0007), with its payload. */
export interface OutboxPayloads {
  /** Holds only the user: the worker creates the reset token, so none is ever stored readable. */
  'email.password_reset': { userId: string };
}

export type OutboxType = keyof OutboxPayloads;
