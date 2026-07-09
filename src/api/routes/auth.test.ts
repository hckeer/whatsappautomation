import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import argon2 from 'argon2';
import { buildApp } from '../app';
import { createTestDb } from '../../db/test-utils';
import { clients } from '../../db/schema';

describe('Auth routes', () => {
  let app: ReturnType<typeof buildApp>;
  const testEmail = 'test@example.com';
  const testPassword = 'TestPassword123!';

  beforeAll(async () => {
    const db = createTestDb();
    app = buildApp(db);
    await app.ready();

    // Seed a test client directly in the DB
    const passwordHash = await argon2.hash(testPassword);
    db.insert(clients).values({ email: testEmail, passwordHash }).run();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/auth/login', () => {
    it('returns 400 for missing body fields', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} });
      expect(res.statusCode).toBe(400);
    });

    it('returns 401 for wrong password', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: testEmail, password: 'wrong' },
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns 401 for non-existent email', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'nobody@example.com', password: testPassword },
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns 200 with accessToken and refreshToken for correct credentials', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: testEmail, password: testPassword },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toHaveProperty('accessToken');
      expect(body).toHaveProperty('refreshToken');
      expect(typeof body.accessToken).toBe('string');
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns 401 without token', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/auth/me' });
      expect(res.statusCode).toBe(401);
    });

    it('returns 401 with invalid token', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: 'Bearer invalid.token.here' },
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns 200 with client info for valid token', async () => {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: testEmail, password: testPassword },
      });
      const { accessToken } = loginRes.json();

      const res = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.email).toBe(testEmail);
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('returns 401 for invalid refresh token', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        payload: { refreshToken: 'invalid' },
      });
      expect(res.statusCode).toBe(401);
    });

    it('returns new accessToken for valid refresh token', async () => {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: testEmail, password: testPassword },
      });
      const { refreshToken } = loginRes.json();

      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        payload: { refreshToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveProperty('accessToken');
    });
  });
});
