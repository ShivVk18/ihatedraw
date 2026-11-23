/** E2E database (override with E2E_DATABASE_URL). Defaults to local peer auth as the OS user. */
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? `postgresql://${process.env.USER ?? "postgres"}@localhost:5432/ihatedraw_e2e`;
export const E2E_STORAGE_DIR = "./.storage-e2e";
