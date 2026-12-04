const RAW_HASH = /^[0-9a-f]{64}$/i

export function canvasAssetReferences(inventory: readonly unknown[]): Set<string> {
  const hashes = new Set<string>()
  const pending: unknown[] = [...inventory]
  const visited = new Set<object>()
  while (pending.length > 0) {
    const value = pending.pop()
    if (typeof value === 'string') {
      if (RAW_HASH.test(value)) {
        hashes.add(value.toLowerCase())
      }
    } else if (typeof value === 'object' && value !== null && !visited.has(value)) {
      visited.add(value)
      for (const [key, entry] of Object.entries(value)) {
        if (RAW_HASH.test(key)) {
          hashes.add(key.toLowerCase())
        }
        pending.push(entry)
      }
    }
  }
  return hashes
}
