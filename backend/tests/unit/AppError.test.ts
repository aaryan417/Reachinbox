import { describe, it, expect } from 'vitest';
import { AppError } from '../../src/utils/AppError';

describe('AppError - Unit Tests', () => {
  it('should create an AppError with default status 500', () => {
    const err = new AppError('Something went wrong');
    expect(err.statusCode).toBe(500);
    expect(err.message).toBe('Something went wrong');
    expect(err.isOperational).toBe(true);
  });

  it('should create an AppError with a custom status code', () => {
    const err = new AppError('Not found', 404);
    expect(err.statusCode).toBe(404);
  });

  it('should be an instance of Error', () => {
    const err = new AppError('test');
    expect(err).toBeInstanceOf(Error);
  });

  it('should have the correct name', () => {
    const err = new AppError('test');
    expect(err.name).toBe('AppError');
  });

  it('should capture a stack trace', () => {
    const err = new AppError('test');
    expect(err.stack).toBeDefined();
  });
});
