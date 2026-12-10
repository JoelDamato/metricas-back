// Share only reads that are currently running. Completed financial data is never cached.
function createConcurrentRead() {
  const pending = new Map();
  return async function read(key, load) {
    if (!pending.has(key)) {
      const request = Promise.resolve().then(load).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    // Callers can normalize their own result without affecting another report.
    return structuredClone(await pending.get(key));
  };
}

module.exports = { createConcurrentRead };
