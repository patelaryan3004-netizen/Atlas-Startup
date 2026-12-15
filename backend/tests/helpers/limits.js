import { beforeEach } from 'vitest';
import { resetPostLimits } from '../../src/middleware/limits.js';
import { resetAdminKeyLimit } from '../../src/middleware/requireAdminKey.js';

// The forms' limits and the admin key's lock-out are counted in memory for the life of the server: a test starts with none of them used.
beforeEach(() => { resetPostLimits(); resetAdminKeyLimit(); });
