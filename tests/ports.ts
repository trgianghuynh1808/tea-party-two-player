// Overridable (E2E_SERVER_PORT / E2E_CLIENT_PORT) so a second suite can run next to the first, e.g. a worktree while a task verifies.
export const TEST_SERVER_PORT = Number(process.env.E2E_SERVER_PORT ?? 2568);
export const TEST_CLIENT_PORT = Number(process.env.E2E_CLIENT_PORT ?? 5174);

export const TEST_SERVER_URL = `http://localhost:${TEST_SERVER_PORT}`;
export const TEST_CLIENT_URL = `http://localhost:${TEST_CLIENT_PORT}`;
