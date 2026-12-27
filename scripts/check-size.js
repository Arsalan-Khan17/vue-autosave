import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const LIMIT = 1_700;
const size = gzipSync(readFileSync(new URL('../dist/index.js', import.meta.url)), { level: 9 }).length;

console.log(`dist/index.js: ${size} B gzip (limit ${LIMIT} B)`);
if (size > LIMIT) process.exitCode = 1;
