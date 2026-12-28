import type { users } from '@commend/core/schema';

declare global {
  namespace App {
    interface Locals {
      user: typeof users.$inferSelect | null;
    }
    interface Error {
      code?: string;
    }
  }
}

export {};
