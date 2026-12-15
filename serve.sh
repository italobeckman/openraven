#!/bin/sh
# Serve o configurador em http://localhost:8068 (WebHID exige localhost ou https).
# Escuta só no loopback, em IPv4 (127.0.0.1) e IPv6 (::1) — "localhost" pode resolver para qualquer um.
cd "$(dirname "$0")/web" && exec python3 -I -c '
import http.server, socket, threading
class V6(http.server.ThreadingHTTPServer): address_family = socket.AF_INET6
H = http.server.SimpleHTTPRequestHandler
servers = [http.server.ThreadingHTTPServer(("127.0.0.1", 8068), H), V6(("::1", 8068), H)]
for s in servers[1:]: threading.Thread(target=s.serve_forever, daemon=True).start()
print("servindo http://localhost:8068 (127.0.0.1 e ::1)", flush=True)
servers[0].serve_forever()
'
