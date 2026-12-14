import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { useRadioPlayback } from "@/stores/radioPlayback";

function installLocalStorageMock() {
  const backing = new Map<string, string>();
  const storage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    key(index: number) {
      return [...backing.keys()][index] ?? null;
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: storage,
  });
}

installLocalStorageMock();

afterEach(() => {
  useRadioPlayback.setState({ byId: {}, activeId: null });
  cleanup();
  localStorage.clear();
});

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