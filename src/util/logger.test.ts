import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { createLogger, log, setIngestConfig } from './logger.js';

const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TEST_TOKEN = 'test-token';
const TEST_ENDPOINT = 'https://logs.example.dev/ingest';

const buildPrefixRegex = (feature: string, level: string) =>
  new RegExp(
    String.raw`^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[${feature}\] \[${level}\]$`
  );

const flushPromises = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
};

const mockFetch = () =>
  mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response(null, { status: 202 }))
  );

const configureIngest = () =>
  setIngestConfig({ token: TEST_TOKEN, endpoint: TEST_ENDPOINT });

void describe('log', () => {
  afterEach(() => {
    setIngestConfig({ token: undefined, endpoint: undefined });
    mock.restoreAll();
  });

  void it('logs to the console only when no ingest config is set', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const fetchMock = mockFetch();

    log('info', 'created post', { feature: 'showcase' });

    assert.equal(fetchMock.mock.calls.length, 0);
    const [prefix, message, ...rest] = consoleInfo.mock.calls[0]!.arguments;
    assert.match(prefix as string, buildPrefixRegex('showcase', 'INFO'));
    assert.equal(message, 'created post');
    assert.deepEqual(rest, []);
  });

  void it('skips sending when the token is set but the endpoint is not', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const fetchMock = mockFetch();
    setIngestConfig({ token: TEST_TOKEN, endpoint: undefined });

    log('info', 'created post', { feature: 'showcase' });

    assert.equal(fetchMock.mock.calls.length, 0);
    assert.equal(consoleInfo.mock.calls.length, 1);
  });

  void it('skips sending when the endpoint is set but the token is not', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const fetchMock = mockFetch();
    setIngestConfig({ token: undefined, endpoint: TEST_ENDPOINT });

    log('info', 'created post', { feature: 'showcase' });

    assert.equal(fetchMock.mock.calls.length, 0);
    assert.equal(consoleInfo.mock.calls.length, 1);
  });

  void it('sends the log to the configured endpoint when token and endpoint are set', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const fetchMock = mockFetch();
    configureIngest();

    log('info', 'Application started', {
      feature: 'env',
      version: '1.0.0',
    });

    assert.equal(consoleInfo.mock.calls.length, 1);
    assert.equal(fetchMock.mock.calls.length, 1);

    const [url, init] = fetchMock.mock.calls[0]!.arguments;
    assert.equal(url, TEST_ENDPOINT);
    assert.equal(init?.method, 'POST');
    assert.deepEqual(init?.headers, {
      Authorization: `Bearer ${TEST_TOKEN}`,
      'Content-Type': 'application/json',
    });

    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    assert.equal(body.message, 'Application started');
    assert.equal(body.project, 'webdev-bot');
    assert.equal(body.level, 'info');
    assert.match(body.timestamp as string, ISO_TIMESTAMP_REGEX);
    assert.deepEqual(body.metadata, { feature: 'env', version: '1.0.0' });
  });

  void it('uses the same call-time timestamp for console and ingest', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const fetchMock = mockFetch();
    configureIngest();

    log('info', 'hello', { feature: 'docs' });

    const [prefix] = consoleInfo.mock.calls[0]!.arguments;
    const body = JSON.parse(
      fetchMock.mock.calls[0]!.arguments[1]?.body as string
    ) as { timestamp: string };
    assert.ok((prefix as string).includes(body.timestamp));
  });

  void it('passes extra metadata to the console as a final argument', () => {
    const consoleError = mock.method(console, 'error', () => {});
    const error = new Error('boom');

    log('error', 'Error deleting tag', { feature: 'tags', error });

    const [prefix, message, metadata] = consoleError.mock.calls[0]!.arguments;
    assert.match(prefix as string, buildPrefixRegex('tags', 'ERROR'));
    assert.equal(message, 'Error deleting tag');
    assert.deepEqual(metadata, { error });
  });

  void it('serializes Error metadata values for the ingest body', () => {
    mock.method(console, 'error', () => {});
    const fetchMock = mockFetch();
    configureIngest();
    const error = new Error('boom');

    log('error', 'Error deleting tag', { feature: 'tags', error });

    const body = JSON.parse(
      fetchMock.mock.calls[0]!.arguments[1]?.body as string
    ) as { metadata: Record<string, unknown> };
    const serialized = body.metadata.error as Record<string, unknown>;
    assert.equal(serialized.name, 'Error');
    assert.equal(serialized.message, 'boom');
    assert.equal(typeof serialized.stack, 'string');
  });

  void it('swallows network errors and warns on the console', async () => {
    mock.method(console, 'info', () => {});
    const consoleWarn = mock.method(console, 'warn', () => {});
    mock.method(globalThis, 'fetch', () =>
      Promise.reject(new Error('network down'))
    );
    configureIngest();

    log('info', 'hello', { feature: 'docs' });
    await flushPromises();

    assert.equal(consoleWarn.mock.calls.length, 1);
  });

  void it('supports the debug level on the console', () => {
    const consoleDebug = mock.method(console, 'debug', () => {});

    log('debug', 'detail', { feature: 'docs' });

    const [prefix, message] = consoleDebug.mock.calls[0]!.arguments;
    assert.match(prefix as string, buildPrefixRegex('docs', 'DEBUG'));
    assert.equal(message, 'detail');
  });
});

void describe('createLogger', () => {
  afterEach(() => {
    setIngestConfig({ token: undefined, endpoint: undefined });
    mock.restoreAll();
  });

  void it('prefixes the console output with the feature name', () => {
    const consoleInfo = mock.method(console, 'info', () => {});
    const logger = createLogger('showcase');

    logger.info('created post');

    const [prefix, message, ...rest] = consoleInfo.mock.calls[0]!.arguments;
    assert.match(prefix as string, buildPrefixRegex('showcase', 'INFO'));
    assert.equal(message, 'created post');
    assert.deepEqual(rest, []);
  });

  void it('passes metadata through to the console without the feature', () => {
    const consoleError = mock.method(console, 'error', () => {});
    const logger = createLogger('tags');
    const error = new Error('boom');

    logger.error('Error deleting tag', { error });

    const [prefix, message, metadata] = consoleError.mock.calls[0]!.arguments;
    assert.match(prefix as string, buildPrefixRegex('tags', 'ERROR'));
    assert.equal(message, 'Error deleting tag');
    assert.deepEqual(metadata, { error });
  });

  void it('sends the feature in the ingest metadata', () => {
    mock.method(console, 'warn', () => {});
    const fetchMock = mockFetch();
    configureIngest();
    const logger = createLogger('docs');

    logger.warn('deprecated usage', { userId: '123' });

    assert.equal(fetchMock.mock.calls.length, 1);
    const body = JSON.parse(
      fetchMock.mock.calls[0]!.arguments[1]?.body as string
    ) as { level: string; metadata: Record<string, unknown> };
    assert.equal(body.level, 'warn');
    assert.deepEqual(body.metadata, { feature: 'docs', userId: '123' });
  });

  void it('supports all four levels', () => {
    const consoleDebug = mock.method(console, 'debug', () => {});
    const consoleInfo = mock.method(console, 'info', () => {});
    const consoleWarn = mock.method(console, 'warn', () => {});
    const consoleError = mock.method(console, 'error', () => {});
    const logger = createLogger('docs');

    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');

    assert.equal(consoleDebug.mock.calls.length, 1);
    assert.equal(consoleInfo.mock.calls.length, 1);
    assert.equal(consoleWarn.mock.calls.length, 1);
    assert.equal(consoleError.mock.calls.length, 1);
    assert.match(
      consoleDebug.mock.calls[0]!.arguments[0] as string,
      buildPrefixRegex('docs', 'DEBUG')
    );
    assert.match(
      consoleError.mock.calls[0]!.arguments[0] as string,
      buildPrefixRegex('docs', 'ERROR')
    );
  });
});
