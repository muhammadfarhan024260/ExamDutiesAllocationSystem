import { closeShared } from './helpers';

// Close the shared in-memory database when a test file finishes, so Jest can exit cleanly.
afterAll(async () => {
  await closeShared();
});
