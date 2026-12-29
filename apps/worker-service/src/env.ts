import fs from 'node:fs';
import path from 'node:path';

// Load local env files before any module reads process.env.
// Worker .env values load first; the repo root .env.local fills shared values
// such as DATABASE_URL and Redis credentials.
const candidates = [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env.local'),
];

for (const file of candidates) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
