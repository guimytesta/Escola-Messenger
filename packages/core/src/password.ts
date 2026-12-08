// Parâmetros do Argon2id (mínimo recomendado pela OWASP: 19 MiB, 2 iterações, 1 via).
// Usados pelo app e pelo bootstrap para que os hashes sejam compatíveis.
export const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;
