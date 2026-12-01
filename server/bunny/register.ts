import { registerHooks } from 'node:module';

// Run the same v1 endpoint modules on Node and in the legacy Telegram runtime.
const sdk = new URL('./sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, next) {
  return specifier === 'sdk' ? { url: sdk, shortCircuit: true } : next(specifier, context);
} });
