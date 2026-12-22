import { createApiClient } from '@seatlock/api-client';
import { sessionFetch } from '../session/session';

/** Base URL of the API, e.g. http://localhost:3000/api/v1 (set at build time). */
export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1';

/**
 * The app-wide typed client; requests and responses are checked against openapi.yaml. It sends
 * the access token and refreshes it when it has expired.
 */
export const api = createApiClient(API_URL, { fetch: sessionFetch });
