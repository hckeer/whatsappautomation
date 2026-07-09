import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { clients } from '../../db/schema';
import { signAccess, signRefresh, verifyRefresh } from '../../auth/jwt';
import { authenticate } from '../hooks/authenticate';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // POST /login
  app.post('/login', async (request, reply) => {
    const result = loginSchema.safeParse(request.body);
    if (!result.success) {
      return reply.code(400).send({ error: 'Bad Request', message: result.error.message });
    }
    const { email, password } = result.data;

    const [client] = app.db
      .select()
      .from(clients)
      .where(eq(clients.email, email))
      .limit(1)
      .all();

    if (!client) {
      return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid credentials' });
    }

    const valid = await argon2.verify(client.passwordHash, password);
    if (!valid) {
      return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid credentials' });
    }

    const [accessToken, refreshToken] = await Promise.all([
      signAccess(client.id),
      signRefresh(client.id),
    ]);

    // Store refresh token in DB for future validation
    app.db.update(clients).set({ refreshToken }).where(eq(clients.id, client.id)).run();

    return reply.send({ accessToken, refreshToken });
  });

  // POST /refresh
  app.post('/refresh', async (request, reply) => {
    const result = refreshSchema.safeParse(request.body);
    if (!result.success) {
      return reply.code(400).send({ error: 'Bad Request', message: result.error.message });
    }
    const { refreshToken } = result.data;

    let clientId: number;
    try {
      const payload = await verifyRefresh(refreshToken);
      clientId = parseInt(payload.sub, 10);
    } catch {
      return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid refresh token' });
    }

    // Verify token matches what we stored (prevents token reuse after logout)
    const [client] = app.db
      .select({ id: clients.id, refreshToken: clients.refreshToken })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1)
      .all();

    if (!client || client.refreshToken !== refreshToken) {
      return reply.code(401).send({ error: 'Unauthorized', message: 'Refresh token revoked' });
    }

    const accessToken = await signAccess(client.id);
    return reply.send({ accessToken });
  });

  // GET /me — protected
  app.get('/me', { onRequest: [authenticate] }, async (request, reply) => {
    const [client] = app.db
      .select({ id: clients.id, email: clients.email, createdAt: clients.createdAt })
      .from(clients)
      .where(eq(clients.id, request.clientId))
      .limit(1)
      .all();

    if (!client) {
      return reply.code(404).send({ error: 'Not Found' });
    }
    return reply.send(client);
  });
}
