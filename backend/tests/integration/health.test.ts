import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../../src/app';

describe('Health API - Integration Tests', () => {
  describe('GET /api/health', () => {
    it('should return HTTP 200', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
    });

    it('should return success=true', async () => {
      const res = await request(app).get('/api/health');
      expect(res.body.success).toBe(true);
    });

    it('should return the correct message', async () => {
      const res = await request(app).get('/api/health');
      expect(res.body.message).toBe('ReachInbox API is running');
    });

    it('should include a valid ISO 8601 timestamp', async () => {
      const res = await request(app).get('/api/health');
      const timestamp = res.body.timestamp;
      expect(timestamp).toBeDefined();
      const date = new Date(timestamp as string);
      expect(date.toISOString()).toBe(timestamp);
    });

    it('should return JSON content-type', async () => {
      const res = await request(app).get('/api/health');
      expect(res.headers['content-type']).toMatch(/application\/json/);
    });

    it('should not expose sensitive environment information', async () => {
      const res = await request(app).get('/api/health');
      const body = JSON.stringify(res.body);
      expect(body).not.toMatch(/password/i);
      expect(body).not.toMatch(/secret/i);
      expect(body).not.toMatch(/DATABASE_URL/i);
      expect(body).not.toMatch(/REDIS_PASSWORD/i);
    });
  });

  describe('GET /api/health/ready', () => {
    it('should return HTTP 200 or 503 depending on configuration', async () => {
      const res = await request(app).get('/api/health/ready');
      expect([200, 503]).toContain(res.status);
    });

    it('should include services status', async () => {
      const res = await request(app).get('/api/health/ready');
      expect(res.body.services).toBeDefined();
      expect(res.body.services.database).toBeDefined();
      expect(res.body.services.redis).toBeDefined();
      expect(res.body.services.elasticsearch).toBeDefined();
    });

    it('should include a valid ISO timestamp', async () => {
      const res = await request(app).get('/api/health/ready');
      const date = new Date(res.body.timestamp as string);
      expect(date.toISOString()).toBe(res.body.timestamp);
    });

    it('should not expose credentials in service status', async () => {
      const res = await request(app).get('/api/health/ready');
      const body = JSON.stringify(res.body);
      expect(body).not.toMatch(/password/i);
      expect(body).not.toMatch(/secret/i);
    });
  });

  describe('404 Handler', () => {
    it('should return HTTP 404 for unknown API route', async () => {
      const res = await request(app).get('/api/nonexistent-route-xyz');
      expect(res.status).toBe(404);
    });

    it('should return success=false for unknown route', async () => {
      const res = await request(app).get('/api/nonexistent-route-xyz');
      expect(res.body.success).toBe(false);
    });

    it('should return JSON for unknown route', async () => {
      const res = await request(app).get('/api/nonexistent-route-xyz');
      expect(res.headers['content-type']).toMatch(/application\/json/);
    });
  });

  describe('JSON parsing', () => {
    it('should handle requests with valid JSON body', async () => {
      const res = await request(app)
        .get('/api/health')
        .set('Content-Type', 'application/json');
      expect(res.status).toBe(200);
    });
  });
});
