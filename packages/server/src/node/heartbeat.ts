import { HEARTBEAT_MS, type Heartbeat } from '@wiz/protocol';

/**
 * Keeps telling the main server where we are and which lobbies we run.
 * Players already here don't depend on it, so failures are only logged (once
 * per outage).
 */
export function startHeartbeat(mainUrl: string, key: string, report: () => Heartbeat): void {
  let reachable = true;
  const beat = async (): Promise<void> => {
    let problem = '';
    try {
      const res = await fetch(`${mainUrl}/servers/heartbeat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(report()),
        signal: AbortSignal.timeout(HEARTBEAT_MS),
      });
      if (!res.ok) problem = `it answered ${res.status}`;
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
    if (problem && reachable) console.warn(`[server] can't report to the main server at ${mainUrl}: ${problem}. Still trying.`);
    if (!problem && !reachable) console.log('[server] main server is back');
    reachable = !problem;
    setTimeout(() => void beat(), HEARTBEAT_MS);
  };
  void beat();
}
