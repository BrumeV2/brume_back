import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestLogContext {
  requestId: string;
  method?: string;
  route?: string;
}

const requestContextStorage = new AsyncLocalStorage<RequestLogContext>();

export function runWithRequestContext<T>(
  context: RequestLogContext,
  callback: () => T,
): T {
  return requestContextStorage.run(context, callback);
}

export function getRequestLogContext(): RequestLogContext | undefined {
  return requestContextStorage.getStore();
}

export function updateRequestLogContext(
  partial: Partial<RequestLogContext>,
): void {
  const store = requestContextStorage.getStore();
  if (!store) return;
  if (partial.requestId !== undefined) store.requestId = partial.requestId;
  if (partial.method !== undefined) store.method = partial.method;
  if (partial.route !== undefined) store.route = partial.route;
}
