import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../../src/app';

describe('Express App - Unit Tests', () => {
  it('should start successfully and handle requests', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).not.toBe(500);
  });

  it('should return JSON for all API routes', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('should handle error middleware returning a consistent response shape', async () => {
    // Unknown route triggers 404 handler
    const res = await request(app).get('/api/this-does-not-exist');
    expect(res.body).toHaveProperty('success');
    expect(res.body).toHaveProperty('message');
  });

  it('should safely handle malformed JSON in request body', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{ invalid json {{');
    // Should return 400 or 404 (not 500 crash)
    expect(res.status).toBeLessThan(500);
  });
});
