import path from 'node:path';

if (!process.env.ETHERPAD_ROOT) {
  process.env.ETHERPAD_ROOT = import.meta.dir;
}
if (!process.env.PORT) {
  process.env.PORT = '9001';
}

const server = require('./src/node/server');

async function boot() {
  try {
    await server.start();
  } catch (err) {
    console.error('Failed to start Etherpad server:', err);
    process.exit(1);
  }
}

boot();
