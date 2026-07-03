import { AsyncLocalStorage } from 'node:async_hooks';

// Per-request query counter. Each incoming request runs inside a context that
// holds a counter; every database operation executed during that request
// increments it. This is what makes the N+1 problem *visible* in the output.
export const requestContext = new AsyncLocalStorage();

// Called by every adapter for each query / command / aggregation it sends to
// its database (diagnostic EXPLAINs excluded).
export function countQuery() {
  const ctx = requestContext.getStore();
  if (ctx) ctx.queryCount += 1;
}
