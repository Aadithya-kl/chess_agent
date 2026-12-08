/**
 * Shared by the coach's server routes (app/api/coach): answer this site's own pages only, and a best-effort limit
 * per visitor. The limit lives in memory, so it is per server instance; it stops a runaway page, not a determined abuser.
 */

/** True when the request comes from another site. Browsers send Origin on POST. */
export function crossSite(request: Request): boolean {
  const origin = request.headers.get('origin'), host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (!origin || !host) return false
  try { return new URL(origin).host !== host } catch { return true }
}

export const visitor = (request: Request) => (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local'

/** A sliding-window limit: `limited(id)` records a call and says whether the caller is over `max` per `windowMs`. */
export function limiter(max: number, windowMs = 10 * 60_000) {
  const calls = new Map<string, number[]>()
  return (id: string): boolean => {
    const now = Date.now()
    const recent = (calls.get(id) ?? []).filter(t => now - t < windowMs)
    if (recent.length >= max) { calls.set(id, recent); return true }
    recent.push(now); calls.set(id, recent)
    if (calls.size > 5000) for (const [key, times] of calls) if (!times.some(t => now - t < windowMs)) calls.delete(key)
    return false
  }
}
