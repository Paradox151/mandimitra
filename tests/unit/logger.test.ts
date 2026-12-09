import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/server/logger.js';

describe('structured JSON logger', () => {
  it('writes single-line JSON entries and routes errors to stderr', () => {
    const stdoutLines: string[] = [];
    const stderrLines: string[] = [];
    const logger = createLogger({
      level: 'info',
      service: 'mandimitra-test',
      writeStdout: (line) => stdoutLines.push(line),
      writeStderr: (line) => stderrLines.push(line),
    });

    logger.debug('hidden_debug');
    logger.info('started', { port: 8080 });
    logger.warn('slow_upstream', { durationMs: 1200 });
    logger.error('fatal_issue', { code: 'E_TEST' });

    expect(stdoutLines).toHaveLength(2);
    expect(stderrLines).toHaveLength(1);

    const infoRecord = JSON.parse(stdoutLines[0] ?? '{}') as Record<string, unknown>;
    expect(infoRecord['level']).toBe('info');
    expect(infoRecord['service']).toBe('mandimitra-test');
    expect(infoRecord['message']).toBe('started');
    expect(infoRecord['meta']).toEqual({ port: 8080 });

    const errorRecord = JSON.parse(stderrLines[0] ?? '{}') as Record<string, unknown>;
    expect(errorRecord['level']).toBe('error');
    expect(errorRecord['message']).toBe('fatal_issue');
  });

  it('redacts sensitive metadata keys recursively', () => {
    const stdoutLines: string[] = [];
    const logger = createLogger({
      level: 'debug',
      writeStdout: (line) => stdoutLines.push(line),
      writeStderr: () => undefined,
    });

    logger.info('auth_check', {
      apiKey: 'test-secret-api-key-123',
      nested: {
        privateKey: '-----BEGIN PRIVATE KEY-----',
        userToken: 'abc.def.ghi',
        safeField: 'durg',
      },
    });

    const record = JSON.parse(stdoutLines[0] ?? '{}') as {
      meta: {
        apiKey: string;
        nested: { privateKey: string; userToken: string; safeField: string };
      };
    };
    expect(record.meta.apiKey).toBe('[REDACTED]');
    expect(record.meta.nested.privateKey).toBe('[REDACTED]');
    expect(record.meta.nested.userToken).toBe('[REDACTED]');
    expect(record.meta.nested.safeField).toBe('durg');
  });
});
