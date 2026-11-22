/**
 * Starts the HTTP listener. With a host (always 127.0.0.1 in packaged mode) the
 * socket is bound to that interface only, so nothing on the LAN can reach it
 * and Windows Firewall has no network-wide listener to prompt about.
 */
export function startHttpServer(app, { port, host } = {}) {
  return new Promise((resolve, reject) => {
    const server = host ? app.listen(port, host) : app.listen(port);
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}
