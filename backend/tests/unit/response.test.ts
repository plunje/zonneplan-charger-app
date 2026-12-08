import { successResponse, errorResponse, ErrorCode } from '../../src/api/response';

describe('response helpers', () => {
  describe('successResponse', () => {
    it('wraps data with success=true and ISO timestamp', () => {
      const result = successResponse({ id: 42 });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ id: 42 });
      expect(result.error).toBeUndefined();
      expect(() => new Date(result.timestamp).toISOString()).not.toThrow();
    });
  });

  describe('errorResponse', () => {
    it('returns success=false with code and message', () => {
      const result = errorResponse(ErrorCode.INVALID_API_KEY, 'bad key');

      expect(result.success).toBe(false);
      expect(result.data).toBeUndefined();
      expect(result.error).toEqual({
        code: 'INVALID_API_KEY',
        message: 'bad key'
      });
    });
  });

  describe('ErrorCode', () => {
    it('contains expected codes', () => {
      expect(ErrorCode.INVALID_API_KEY).toBe('INVALID_API_KEY');
      expect(ErrorCode.NOT_FOUND).toBe('NOT_FOUND');
      expect(ErrorCode.INTERNAL_ERROR).toBe('INTERNAL_ERROR');
    });
  });
});
