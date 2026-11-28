/** A fresh note uid: `n_<8 hex>` (see Feature9). */
export function newNoteUid(): string {
  // Zyx Plot: Web Crypto instead of Node's `randomBytes` (works on desktop and mobile).
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(4))
  return `n_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/** A uid not present in `taken` (regenerate on the rare collision). */
export function uniqueNoteUid(taken: Iterable<string>): string {
  const used = new Set(taken)
  let uid = newNoteUid()
  while (used.has(uid)) uid = newNoteUid()
  return uid
}
