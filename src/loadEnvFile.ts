import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './util/logger.js';

function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) {
    log('warn', `Warning: File ${filePath} not found`, { feature: 'env' });
    return;
  }

  try {
    const content = readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const [key, ...valueParts] = trimmed.split('=');
        if (key && valueParts.length > 0) {
          const value = valueParts.join('=');
          // Only set if not already set (allows CI/CD to override)
          if (!process.env[key.trim()]) {
            process.env[key.trim()] = value.trim();
          }
        }
      }
    }
    log('info', `✅ Loaded: ${filePath}`, { feature: 'env' });
  } catch (error) {
    log('warn', `Warning: Could not load ${filePath}`, { feature: 'env' });
    log('warn', error instanceof Error ? error.message : String(error), {
      feature: 'env',
      error,
    });
  }
}

const nodeEnv = process.env.NODE_ENV || 'development';
log('info', `🌍 Environment: ${nodeEnv}`, { feature: 'env' });

const ENV_FILES = {
  test: join(process.cwd(), '.env.test'),
  production: join(process.cwd(), '.env.production'),
  development: join(process.cwd(), '.env'),
};

const envFile = ENV_FILES[nodeEnv as keyof typeof ENV_FILES];
if (envFile) {
  loadEnvFile(envFile);
} else {
  log('error', `❌ Environment file ${nodeEnv} not found`, {
    feature: 'env',
  });
  process.exit(1);
}
