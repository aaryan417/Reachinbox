import { describe, it, expect } from 'vitest';
import {
  parseRecipientListText,
  sanitizeEmailHtml,
  stripHtmlToPreview,
} from '../../src/utils/emailHelpers';

describe('emailHelpers', () => {
  it('should extract unique valid emails from CSV or plain text', () => {
    const raw =
      'Name,Email\nAlice,Alice@Example.com\nBob,bob@test.org\nDup,alice@example.com';
    expect(parseRecipientListText(raw)).toEqual(['alice@example.com', 'bob@test.org']);
  });

  it('should strip HTML tags for email preview text', () => {
    expect(stripHtmlToPreview('<p>Hello <strong>World</strong>!</p>')).toBe(
      'Hello World !',
    );
  });

  it('should sanitize script tags and inline event handlers from HTML', () => {
    const dirty = '<p onclick="alert(1)">Hello</p><script>evil()</script>';
    const clean = sanitizeEmailHtml(dirty);
    expect(clean).not.toContain('<script>');
    expect(clean).not.toContain('onclick');
    expect(clean).toContain('Hello');
  });
});
