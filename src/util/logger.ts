const LOG_PROJECT = 'webdev-bot';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogMetadata = Record<string, unknown>;

type IngestConfig = {
  token: string | undefined;
  endpoint: string | undefined;
};

let ingestConfig: IngestConfig = { token: undefined, endpoint: undefined };

/**
 * Receives config.logging from env.ts. A setter is used instead of importing
 * env.ts because env.ts and loadEnvFile.ts log while the config module is
 * still evaluating, which would be a circular import. Logs emitted before
 * this is called go to the console only.
 */
export const setIngestConfig = (config: IngestConfig): void => {
  ingestConfig = config;
};

// JSON.stringify turns Error instances into {}, so expand them for the wire.
const serializeMetadataValue = (value: unknown): unknown => {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
};

const sendToIngest = (
  level: LogLevel,
  message: string,
  timestamp: string,
  metadata: LogMetadata
): void => {
  const { token, endpoint } = ingestConfig;
  if (!token || !endpoint) {
    return;
  }

  const body = {
    message,
    project: LOG_PROJECT,
    level,
    timestamp,
    metadata: Object.fromEntries(
      Object.entries(metadata).map(([key, value]) => [
        key,
        serializeMetadataValue(value),
      ])
    ),
  };

  try {
    fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }).catch((error: unknown) => {
      console.warn('Failed to send log to ingest endpoint:', error);
    });
  } catch (error) {
    console.warn('Failed to send log to ingest endpoint:', error);
  }
};

/**
 * Logs to the console and, when both an ingest token and endpoint are
 * configured, fire-and-forget POSTs the entry to the logging service.
 * Network failures never propagate. metadata must contain at least one
 * attribute; pass the feature name as `feature` to keep the console prefix
 * filterable.
 */
export const log = (
  level: LogLevel,
  message: string,
  metadata: LogMetadata
): void => {
  const timestamp = new Date().toISOString();
  const { feature, ...rest } = metadata;
  const prefix = `[${timestamp}]${typeof feature === 'string' ? ` [${feature}]` : ''} [${level.toUpperCase()}]`;

  if (Object.keys(rest).length > 0) {
    console[level](prefix, message, rest);
  } else {
    console[level](prefix, message);
  }

  sendToIngest(level, message, timestamp, metadata);
};
