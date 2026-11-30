const logMethod = {
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
} as const;

const buildPrefix = (feature: string, level: string) =>
  `[${new Date().toISOString()}] [${feature}] [${level}]`;

type Logger = {
  [K in keyof typeof logMethod]: (...messages: unknown[]) => void;
};

type LogChannel = {
  send: (message: string) => Promise<unknown>;
};

let logChannel: LogChannel | undefined;

export const setLogChannel = (channel: LogChannel | undefined): void => {
  logChannel = channel;
};

/**
 * Every line is prefixed with `[feature]` so logs can be filtered by feature name.
 */
export const createLogger = (feature: string): Logger => {
  return Object.fromEntries(
    Object.entries(logMethod).map(([method, level]) => [
      method,
      (...messages: unknown[]) => {
        console[method as keyof Logger](
          buildPrefix(feature, level),
          ...messages
        );
        void logChannel?.send(
          `${buildPrefix(feature, level)} ${messages.join(' ')}`
        );
      },
    ])
  ) as Logger;
};
