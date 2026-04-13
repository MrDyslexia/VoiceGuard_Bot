import { createServer } from "http";
import { countConversations, countModLogs } from "../database/queries.js";

const _startTime = Date.now();
const _metrics = {
  utterances: 0,
  errors: 0,
  latencies: [],
};

export function incrementUtterances() { _metrics.utterances++; }
export function incrementErrors() { _metrics.errors++; }
export function recordLatency(ms) {
  _metrics.latencies.push(ms);
  if (_metrics.latencies.length > 1000) _metrics.latencies.shift();
}

function avgLatency() {
  if (_metrics.latencies.length === 0) return 0;
  return Math.round(_metrics.latencies.reduce((a, b) => a + b, 0) / _metrics.latencies.length);
}

/**
 * Inicia el servidor HTTP de health check y métricas.
 * @param {object} config - config.health
 * @param {Map} connections - mapa de conexiones de voz activas
 */
export function startHealthServer(config, connections) {
  if (!config.enabled) return;

  const port = config.port ?? 9090;

  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);

    if (url.pathname === "/health") {
      const body = JSON.stringify({
        status: "ok",
        uptime_ms: Date.now() - _startTime,
        memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        active_connections: connections.size,
        guilds: [...connections.keys()],
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);

    } else if (url.pathname === "/metrics") {
      let conversations = 0;
      let mod_logs_total = 0;
      try {
        conversations = countConversations();
        mod_logs_total = countModLogs();
      } catch (_) {}

      const body = JSON.stringify({
        utterances_processed: _metrics.utterances,
        errors_total: _metrics.errors,
        avg_latency_ms: avgLatency(),
        conversations_total: conversations,
        mod_logs_total,
        uptime_ms: Date.now() - _startTime,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);

    } else {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.warn(`[Health] Puerto ${port} en uso — health server deshabilitado`);
    } else {
      console.error(`[Health] Error: ${err.message}`);
    }
  });

  server.listen(port, () => {
    console.log(`[Health] Servidor escuchando en http://localhost:${port}`);
  });

  return server;
}
