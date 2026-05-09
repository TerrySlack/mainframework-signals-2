export type Signal<T> = {
  get: () => T | undefined;
  //newValue: T | Promise<T> | (() => T | Promise<T>)) => void
  set: (newValue: T | Promise<T> | (() => T | Promise<T>)) => void;
  subscribe: (callback: (value: T | undefined) => void) => () => void;
  error: { message: string; httpCode?: number } | null;
};

export type SignalEntry<T> = {
  cacheId: string;
  route: string;
  global: boolean;
  signal: Signal<T>;
  listeners: Set<(value: T | undefined) => void>;
};

const signalStore = new Map<string, Map<string, SignalEntry<any>>>();
const signalIdToRoute = new Map<string, string>();

/** Clears all route buckets; intended for tests and controlled resets instead of exposing the store map. */
export const clearSignalStore = (): void => {
  signalStore.clear();
  signalIdToRoute.clear();
};

// Batch cleanup queue with debouncing
let cleanupQueued = false;
const pendingCleanupRoutes = new Set<string>();

// Tuning parameters for performance optimization
const CLEANUP_CHUNK_SIZE = 50; // Process signals in chunks to avoid blocking
const THROTTLE_THRESHOLD = 5; // Routes before applying delay
const THROTTLE_DELAY = 100; // ms delay for frequent cleanups

const getCurrentRoute = (route?: string | number): string => {
  if (typeof window === "undefined") {
    return "ssr";
  }

  if (route !== undefined && route !== "") {
    return String(route);
  }

  return `${window.location.pathname}${window.location.search}`;
};

export const findRoute = (id: string): string | undefined => signalIdToRoute.get(id);

export const clearListeners = (id: string): void => {
  const route = signalIdToRoute.get(id);
  if (!route) return;

  const routeSignals = signalStore.get(route);
  const signalEntry = routeSignals?.get(id);
  if (signalEntry) {
    signalEntry.listeners.clear();
  }
};

/** Removes entry maps and secondary index without scanning all routes */
const destroySignalInRoute = (route: string, id: string): void => {
  const routeSignals = signalStore.get(route);
  if (!routeSignals?.has(id)) return;

  const signalEntry = routeSignals.get(id)!;
  signalEntry.listeners.clear();
  routeSignals.delete(id);
  signalIdToRoute.delete(id);

  if (routeSignals.size === 0) {
    signalStore.delete(route);
  }
};

export const destroySignal = (id: string): void => {
  const route = signalIdToRoute.get(id);
  if (!route) return;
  destroySignalInRoute(route, id);
};

// Optimized cleanup: single pass per route, no N× scans
const executeCleanup = async (): Promise<void> => {
  const routesToKeep = new Set(pendingCleanupRoutes);
  pendingCleanupRoutes.clear();
  cleanupQueued = false;

  const chunkedDelay = routesToKeep.size > THROTTLE_THRESHOLD ? THROTTLE_DELAY : 0;
  let deletedInChunk = 0;

  const routeKeys = [...signalStore.keys()];
  for (const route of routeKeys) {
    if (routesToKeep.has(route)) continue;

    const routeSignals = signalStore.get(route);
    if (!routeSignals) continue;

    const ids = [...routeSignals.keys()];
    for (const id of ids) {
      const entry = routeSignals.get(id);
      if (!entry || entry.global) continue;

      destroySignalInRoute(route, id);
      deletedInChunk++;
      if (deletedInChunk >= CLEANUP_CHUNK_SIZE) {
        deletedInChunk = 0;
        if (chunkedDelay) {
          await new Promise((resolve) => setTimeout(resolve, chunkedDelay));
        }
      }
    }
  }
};

const scheduleCleanup = (): void => {
  if (cleanupQueued) return;
  cleanupQueued = true;

  const runCleanup = () => executeCleanup().catch(console.error);

  const delay = pendingCleanupRoutes.size > THROTTLE_THRESHOLD ? THROTTLE_DELAY : 0;

  const launch = (): void => {
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      (window as any).requestIdleCallback(runCleanup, { timeout: 1000 });
    } else {
      runCleanup();
    }
  };

  if (delay > 0) {
    setTimeout(launch, delay);
  } else {
    launch();
  }
};

export const cleanupOldRoutes = (currentRoute: string): void => {
  if (!currentRoute || currentRoute === "ssr") return;
  pendingCleanupRoutes.add(currentRoute);
  scheduleCleanup();
};

const createSignal = <T>(
  cacheId: string,
  initialValue?: T | Promise<T> | (() => T | Promise<T>),
  global = false,
  route?: string | number,
): Signal<T> => {
  const currentRoute = getCurrentRoute(route);
  if (currentRoute === "ssr") return null as unknown as Signal<T>;

  // Get or create route map
  let routeSignals = signalStore.get(currentRoute);
  if (!routeSignals) {
    routeSignals = new Map();
    signalStore.set(currentRoute, routeSignals);
  }

  // Return existing signal if found
  const existing = routeSignals.get(cacheId);
  if (existing) {
    return existing.signal;
  }

  // Schedule cleanup for new routes
  cleanupOldRoutes(currentRoute);

  let value: T | undefined = undefined;
  let error: { message: string; httpCode?: number } | null = null;
  const listeners = new Set<(value: T | undefined) => void>();
  let writeGeneration = 0;

  const notifyListeners = (newValue: T | undefined): void => {
    for (const listener of listeners) {
      try {
        listener(newValue);
      } catch (e) {
        console.error("Listener error:", e);
      }
    }
  };
  const get = () => value;
  const set = (newValue: T | Promise<T> | (() => T | Promise<T>)) => {
    const opId = ++writeGeneration;
    if (newValue instanceof Promise) {
      newValue
        .then((resolvedValue) => {
          if (opId !== writeGeneration) return;
          value = resolvedValue;
          error = null;
          notifyListeners(value);
        })
        .catch((err) => {
          if (opId !== writeGeneration) return;
          error = { message: err.message };
          notifyListeners(undefined);
        });
    } else if (typeof newValue === "function") {
      try {
        const result = (newValue as () => T | Promise<T>)();
        if (result instanceof Promise) {
          result
            .then((resolvedValue) => {
              if (opId !== writeGeneration) return;
              value = resolvedValue;
              error = null;
              notifyListeners(value);
            })
            .catch((err) => {
              if (opId !== writeGeneration) return;
              error = { message: err.message };
              notifyListeners(undefined);
            });
        } else {
          if (opId !== writeGeneration) return;
          value = result as T;
          error = null;
          notifyListeners(value);
        }
      } catch (err: any) {
        if (opId !== writeGeneration) return;
        error = { message: err.message };
        notifyListeners(undefined);
      }
    } else {
      if (opId !== writeGeneration) return;
      value = newValue as T;
      error = null;
      notifyListeners(value);
    }
  };

  const subscribe = (callback: (value: T | undefined) => void) => {
    listeners.add(callback);

    // Immediately call with current value if available
    if (value !== undefined) {
      try {
        callback(value);
      } catch (e) {
        console.error("Subscription callback error:", e);
      }
    }

    return () => listeners.delete(callback);
  };
  const signalObj: Signal<T> = {
    get,
    set,
    subscribe,
    get error() {
      return error;
    },
  };

  const entry: SignalEntry<T> = {
    cacheId,
    route: currentRoute,
    global,
    signal: signalObj,
    listeners,
  };

  routeSignals.set(cacheId, entry);
  signalIdToRoute.set(cacheId, currentRoute);

  // Handle initial value
  if (initialValue !== undefined) {
    signalObj.set(initialValue);
  }

  return signalObj;
};

export const signal = <T>(
  cacheId: string,
  initialValue?: T | Promise<T> | (() => T | Promise<T>),
  global = false,
  route?: string | number,
): Signal<T> => createSignal<T>(cacheId, initialValue, global, route);
