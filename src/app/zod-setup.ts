// The content policy forbids `new Function`, which zod tries when a schema is
// defined. So this is the first import of main.tsx and of every worker.ts.
import { z } from 'zod';

z.config({ jitless: true });
