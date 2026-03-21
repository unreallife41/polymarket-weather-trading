// ============================================================
// Retry Utility with Exponential Backoff
// ============================================================

import logger from './logger';

/**
 * Options for retry logic
 */
export interface RetryOptions {
  maxRetries?: number;      // Maximum number of retry attempts (default: 3)
  baseDelayMs?: number;     // Base delay in milliseconds (default: 1000)
  maxDelayMs?: number;      // Maximum delay in milliseconds (default: 10000)
  onRetry?: (error: Error, attempt: number) => void | Promise<void>; // Callback on retry
}

/**
 * Sleep for specified milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate exponential backoff delay
 * Formula: min(baseDelay * 2^attempt, maxDelay)
 */
function calculateDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exponentialDelay = baseDelayMs * Math.pow(2, attempt);
  return Math.min(exponentialDelay, maxDelayMs);
}

/**
 * Retry an async function with exponential backoff
 *
 * Usage:
 * ```typescript
 * const result = await withRetry(
 *   async () => await fetchData(),
 *   { maxRetries: 3, baseDelayMs: 1000 }
 * );
 * ```
 *
 * @param fn - Async function to retry
 * @param options - Retry options
 * @returns Result from the function
 * @throws Last error if all retries fail
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 10000,
    onRetry,
  } = options;

  let lastError: Error;
  let attempt = 0;

  while (attempt <= maxRetries) {
    try {
      // Attempt to execute the function
      const result = await fn();

      // Log success if this was a retry
      if (attempt > 0) {
        logger.info('Retry successful', { attempts: attempt });
      }

      return result;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // If we've exhausted all retries, throw the error
      if (attempt >= maxRetries) {
        logger.error(`All ${maxRetries} retry attempts failed`, lastError);
        throw lastError;
      }

      // Calculate delay for this retry
      const delayMs = calculateDelay(attempt, baseDelayMs, maxDelayMs);

      logger.warn('Retry attempt failed', {
        attempt: attempt + 1,
        maxAttempts: maxRetries + 1,
        error: lastError.message,
        retryInMs: delayMs
      });

      // Call onRetry callback if provided
      if (onRetry) {
        try {
          await onRetry(lastError, attempt + 1);
        } catch (callbackError) {
          logger.warn('onRetry callback failed', { error: (callbackError as Error).message });
        }
      }

      // Wait before retrying
      await sleep(delayMs);
      attempt++;
    }
  }

  // This should never be reached, but TypeScript needs it
  throw lastError!;
}

/**
 * Retry with a predicate to determine if error is retryable
 *
 * @param fn - Async function to retry
 * @param isRetryable - Predicate to check if error should trigger retry
 * @param options - Retry options
 * @returns Result from the function
 * @throws Error if non-retryable or all retries fail
 */
export async function withRetryIf<T>(
  fn: () => Promise<T>,
  isRetryable: (error: Error) => boolean,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 10000,
    onRetry,
  } = options;

  let lastError: Error;
  let attempt = 0;

  while (attempt <= maxRetries) {
    try {
      const result = await fn();

      if (attempt > 0) {
        logger.info('Retry successful', { attempts: attempt });
      }

      return result;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      // Check if error is retryable
      if (!isRetryable(lastError)) {
        logger.error('Non-retryable error occurred', { error: lastError.message });
        throw lastError;
      }

      // If we've exhausted all retries, throw the error
      if (attempt >= maxRetries) {
        logger.error('All retry attempts failed', { maxRetries, error: lastError.message });
        throw lastError;
      }

      const delayMs = calculateDelay(attempt, baseDelayMs, maxDelayMs);

      logger.warn('Retry attempt failed', {
        attempt: attempt + 1,
        maxAttempts: maxRetries + 1,
        error: lastError.message,
        retryInMs: delayMs
      });

      if (onRetry) {
        try {
          await onRetry(lastError, attempt + 1);
        } catch (callbackError) {
          logger.warn('onRetry callback failed', { error: (callbackError as Error).message });
        }
      }

      await sleep(delayMs);
      attempt++;
    }
  }

  throw lastError!;
}

/**
 * Common retryable error patterns
 */
export const RetryableErrors = {
  /**
   * Check if error is a network/timeout error
   */
  isNetworkError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      message.includes('network') ||
      message.includes('timeout') ||
      message.includes('econnrefused') ||
      message.includes('econnreset') ||
      message.includes('etimedout') ||
      message.includes('fetch failed')
    );
  },

  /**
   * Check if error is a rate limit error
   */
  isRateLimitError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      message.includes('rate limit') ||
      message.includes('too many requests') ||
      message.includes('429')
    );
  },

  /**
   * Check if error is a temporary server error (5xx)
   */
  isServerError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      message.includes('500') ||
      message.includes('502') ||
      message.includes('503') ||
      message.includes('504') ||
      message.includes('internal server error') ||
      message.includes('bad gateway') ||
      message.includes('service unavailable') ||
      message.includes('gateway timeout')
    );
  },

  /**
   * Combined check for common retryable errors
   */
  isRetryable(error: Error): boolean {
    return (
      this.isNetworkError(error) ||
      this.isRateLimitError(error) ||
      this.isServerError(error)
    );
  },
};
