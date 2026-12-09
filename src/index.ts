import type { Express } from 'express';
import { createApp } from './server/app.js';

/**
 * Default Express application instance exported for Vercel's Express runtime.
 * Reuses the shared application factory without calling `app.listen()`.
 */
const app: Express = createApp();

export default app;
