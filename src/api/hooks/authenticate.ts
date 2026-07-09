import type { FastifyRequest, FastifyReply } from 'fastify';
import { verifyAccess } from '../../auth/jwt';

export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  // Prefer Authorization header; fall back to ?token= query param (needed for SSE/EventSource)
  const auth = request.headers.authorization;
  const queryToken = (request.query as Record<string, string>)?.token;
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : queryToken;

  if (!token) {
    return reply.code(401).send({ error: 'Unauthorized', message: 'Missing token' });
  }
  try {
    const payload = await verifyAccess(token);
    request.clientId = parseInt(payload.sub, 10);
  } catch {
    return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
}
