// Port checks: is a port free, who is listening on it, and on which address.
import net from 'node:net';
import { runPowerShell } from './processManager.mjs';

export const LOOPBACK = '127.0.0.1';

/** True when the port can be bound on 127.0.0.1 right now. */
export function isPortFree(port, host = LOOPBACK) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** Listening sockets on the given ports: [{ address, port, pid }]. */
export async function listListeners(ports, { run = runPowerShell } = {}) {
  const list = ports.join(',');
  const output = await run(
    `@(Get-NetTCPConnection -State Listen -LocalPort ${list} -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ address = $_.LocalAddress; port = [int]$_.LocalPort; pid = [int]$_.OwningProcess } }) | ConvertTo-Json -Compress`,
  );
  const text = output.trim();
  return text ? [].concat(JSON.parse(text)) : [];
}

/**
 * Confirms a port is served only on 127.0.0.1 and only by the expected
 * process. Any other address (0.0.0.0, ::, a LAN IP) is a failure.
 */
export function assertLoopbackOnly(listeners, port, pid) {
  const mine = listeners.filter((entry) => entry.port === port);
  const problems = [];
  if (!mine.length) problems.push(`nothing is listening on port ${port}`);
  for (const entry of mine) {
    if (entry.address !== LOOPBACK) problems.push(`port ${port} is also open on ${entry.address}`);
    if (pid && entry.pid !== pid) problems.push(`port ${port} is held by process ${entry.pid}, not ${pid}`);
  }
  return problems;
}
