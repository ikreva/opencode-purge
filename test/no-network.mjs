// Offline test guard: make any accidental network call fail loudly.

export function blockNetwork() {
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => {
    throw new Error("network disabled in offline tests")
  }
  return () => {
    globalThis.fetch = originalFetch
  }
}
