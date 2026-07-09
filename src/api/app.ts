import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import multipart from '@fastify/multipart';
import {
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { Db } from '../db/client';
import { config } from '../config';
import { authRoutes } from './routes/auth';
import { accountRoutes } from './routes/accounts';
import { featureRoutes } from './routes/features';
import { autoReplyRoutes } from './routes/auto-reply';
import { mediaRoutes } from './routes/media';
import { followUpRoutes } from './routes/follow-up';
import { contactRoutes } from './routes/contacts';
import { statsRoutes } from './routes/stats';

// Module augmentation so all route files see the db decorator
declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
  interface FastifyRequest {
    clientId: number;
  }
}

export function buildApp(db: Db) {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      ...(config.NODE_ENV !== 'production'
        ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
        : {}),
    },
  });

  // Zod validation + serialization (fastify-type-provider-zod skill)
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Inject DB into Fastify instance (accessible as fastify.db in all plugins)
  app.decorate('db', db);

  // ── Security + utility plugins ──────────────────────────────────────────
  app.register(helmet, {
    contentSecurityPolicy: false, // SSE streams need loose CSP; routes define their own
  });

  app.register(cors, {
    origin: config.CORS_ORIGIN,
    credentials: false,
  });

  app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });

  app.register(sensible);

  app.register(multipart, {
    limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  });

  // ── Health check ─────────────────────────────────────────────────────────
  app.get('/health', async () => ({ ok: true }));

  // ── API routes ────────────────────────────────────────────────────────────
  app.register(authRoutes, { prefix: '/api/auth' });
  app.register(accountRoutes, { prefix: '/api/accounts' });
  app.register(featureRoutes, { prefix: '/api/accounts' });
  app.register(autoReplyRoutes, { prefix: '/api/accounts' });
  app.register(mediaRoutes, { prefix: '/api/media' });
  app.register(followUpRoutes, { prefix: '/api/accounts' });
  app.register(contactRoutes, { prefix: '/api/accounts' });
  app.register(statsRoutes, { prefix: '/api/accounts' });

  return app;
}
