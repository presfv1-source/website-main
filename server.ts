import { createServer, type IncomingMessage } from "http";
import { parse } from "url";
import next from "next";
import { WebSocketServer } from "ws";

process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err);
  setTimeout(() => process.exit(1), 250);
});

process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = parseInt(process.env.PORT ?? "5000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  const { handleRetellConnection } = await import("./src/lib/retell-llm-ws");

  const httpServer = createServer((req, res) => {
    const parsedUrl = parse(req.url!, true);
    handle(req, res, parsedUrl).catch((err) => {
      console.error("Error occurred handling", req.url, err);
      res.statusCode = 500;
      res.end("internal server error");
    });
  });

  const wss = new WebSocketServer({ noServer: true });

  // Match Retell's documented Custom LLM URL pattern: /llm-websocket/{call_id}
  // Also accept /api/retell-llm for backward compatibility.
  const RETELL_PATH_RE = /^\/llm-websocket\/([^/?#]+)$/;

  httpServer.on("upgrade", (req, socket, head) => {
    const { pathname } = parse(req.url ?? "");
    const match = pathname?.match(RETELL_PATH_RE);
    if (match || pathname === "/api/retell-llm") {
      // Stash the call_id from the URL so the handler can read it before
      // Retell's call_details event arrives.
      (req as IncomingMessage & { _retellCallId?: string })._retellCallId =
        match?.[1];
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on("connection", (ws, req) => {
    console.log("[retell-ws] New connection from", req.headers.origin ?? req.socket.remoteAddress);
    handleRetellConnection(ws, req).catch((err) => {
      console.error("[retell-ws] Connection handler error:", err);
    });
  });

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port} [${dev ? "dev" : "production"}]`);
    console.log(`> Retell custom-LLM WebSocket endpoint: wss://HOST/llm-websocket/{call_id}`);
  });
});
