import { createApiClient } from '@seatlock/api-client';
import { sessionFetch } from '../session/session';
import { API_URL } from './api-url';

/**
 * The app-wide typed client; requests and responses are checked against openapi.yaml. It sends
 * the access token and refreshes it when it has expired.
 */
export const api = createApiClient(API_URL, { fetch: sessionFetch });
