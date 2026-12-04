import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// Node 25+ exposes localStorage as a global getter that returns undefined unless
// --localstorage-file is set. That shadows jsdom and breaks persisted settings.
repairWebStorage("localStorage");
repairWebStorage("sessionStorage");

function repairWebStorage(name: "localStorage" | "sessionStorage") {
  const targets = new Set<object>([globalThis]);
  if (typeof window !== "undefined") targets.add(window);
  // Node's own accessor warns and returns undefined. Drop it so jsdom's
  // implementation on the prototype can show through.
  for (const target of targets) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    if (descriptor?.get) delete (target as Record<string, unknown>)[name];
  }
  if ([...targets].every((target) => storageWorks(target, name))) return;
  const storage = createMemoryStorage();
  for (const target of targets) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: storage,
    });
  }
}

function storageWorks(target: object, name: "localStorage" | "sessionStorage") {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  if (descriptor) {
    const value: unknown = descriptor.value;
    return !!value && typeof value === "object" &&
      typeof (value as Storage).getItem === "function" &&
      typeof (value as Storage).setItem === "function";
  }
  try {
    const storage = (target as { localStorage?: Storage; sessionStorage?: Storage })[name];
    return typeof storage?.getItem === "function" && typeof storage.setItem === "function";
  } catch {
    return false;
  }
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      return store.get(String(key)) ?? null;
    },
    key(index) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key) {
      store.delete(String(key));
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
  };
}

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver =
    ResizeObserverMock as unknown as typeof ResizeObserver;
}

if (!globalThis.matchMedia) {
  globalThis.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof globalThis.matchMedia;
}

if (!globalThis.URL.createObjectURL) {
  globalThis.URL.createObjectURL = () => "blob:test-url";
}

if (!globalThis.URL.revokeObjectURL) {
  globalThis.URL.revokeObjectURL = () => undefined;
}

// jsdom defines play() but doesn't implement it (it logs an error and
// returns undefined), so always stub it.
vi.spyOn(globalThis.HTMLMediaElement.prototype, "play").mockImplementation(
  () => Promise.resolve(),
);

if (!globalThis.HTMLMediaElement.prototype.pause) {
  vi.spyOn(globalThis.HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined,
  );
}
