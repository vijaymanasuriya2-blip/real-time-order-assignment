import { spawn } from "child_process";
import { createServer } from "http";
import { createReadStream, existsSync, statSync } from "fs";
import { join, extname } from "path";
import { fileURLToPath } from "url";
import { request as httpRequest } from "http";
import { handleSendOtp, handleVerifyOtp } from "./admin-auth.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(__dirname, "public");
const API_INTERNAL_PORT = 3001;
const PORT = parseInt(process.env.PORT || "3000");

const MIME = {
  ".html":  "text/html; charset=utf-8",
  ".js":    "application/javascript",
  ".mjs":   "application/javascript",
  ".css":   "text/css",
  ".svg":   "image/svg+xml",
  ".png":   "image/png",
  ".jpg":   "image/jpeg",
  ".jpeg":  "image/jpeg",
  ".ico":   "image/x-icon",
  ".json":  "application/json",
  ".txt":   "text/plain",
  ".webp":  "image/webp",
  ".woff":  "font/woff",
  ".woff2": "font/woff2",
};

const apiEntry = join(__dirname, "server", "index.mjs");

const apiProc = spawn("node", ["--enable-source-maps", apiEntry], {
  env: { ...process.env, PORT: String(API_INTERNAL_PORT) },
  stdio: ["ignore", "pipe", "pipe"],
});

apiProc.stdout.on("data", (d) => process.stdout.write(`[api] ${d}`));
apiProc.stderr.on("data", (d) => process.stderr.write(`[api] ${d}`));
apiProc.on("error", (err) => {
  console.error("API process failed to start:", err.message);
  process.exit(1);
});
apiProc.on("exit", (code) => {
  if (code !== 0) {
    console.error(`API process exited with code ${code}`);
    process.exit(1);
  }
});

// ── Helpers ────────────────────────────────────────────────────────────────

function parseJsonBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try { resolve(JSON.parse(raw || "{}")); }
      catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

/**
 * Make an internal HTTP request to the bundled API and return status + parsed JSON body.
 * Used by middleware interceptors that need to read the API response before forwarding it.
 */
function proxyAndCollect(path, method, body, extraHeaders = {}) {
  return new Promise((resolve) => {
    const bodyStr = body != null ? JSON.stringify(body) : null;
    const options = {
      hostname: "127.0.0.1",
      port: API_INTERNAL_PORT,
      path,
      method,
      headers: {
        "Content-Type": "application/json",
        host: `127.0.0.1:${API_INTERNAL_PORT}`,
        ...extraHeaders,
        ...(bodyStr ? { "Content-Length": Buffer.byteLength(bodyStr) } : {}),
      },
    };
    const proxyReq = httpRequest(options, (proxyRes) => {
      let raw = "";
      proxyRes.on("data", (chunk) => (raw += chunk));
      proxyRes.on("end", () => {
        try { resolve({ status: proxyRes.statusCode, data: JSON.parse(raw) }); }
        catch { resolve({ status: proxyRes.statusCode, data: {} }); }
      });
    });
    proxyReq.on("error", () => resolve({ status: 502, data: { error: "API unavailable" } }));
    if (bodyStr) proxyReq.write(bodyStr);
    proxyReq.end();
  });
}

function jsonResponse(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function proxyToApi(req, res) {
  const options = {
    hostname: "127.0.0.1",
    port: API_INTERNAL_PORT,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `127.0.0.1:${API_INTERNAL_PORT}` },
  };

  const proxy = httpRequest(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res, { end: true });
  });

  proxy.on("error", () => {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "API unavailable — server starting up, retry in 2s" }));
  });

  if (req.method !== "GET" && req.method !== "HEAD") {
    req.pipe(proxy, { end: true });
  } else {
    proxy.end();
  }
}

function serveFile(res, filePath) {
  try {
    const ext = extname(filePath).toLowerCase();
    const contentType = MIME[ext] || "text/html; charset=utf-8";
    const stat = statSync(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stat.size,
      "Cache-Control": "no-cache, no-store, must-revalidate",
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
}

function serveStatic(req, res) {
  const urlPath = req.url.split("?")[0];
  let filePath = join(PUBLIC_DIR, urlPath);

  try {
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(PUBLIC_DIR, "index.html");
    }

    const ext = extname(filePath).toLowerCase();
    const contentType = MIME[ext] || "application/octet-stream";
    const stat = statSync(filePath);

    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": stat.size,
      "Cache-Control": ext === ".html" ? "no-cache, no-store, must-revalidate" : "public, max-age=31536000, immutable",
    });

    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
}

// ── Request handler ────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  const url = req.url?.split("?")[0] || "/";
  const method = req.method?.toUpperCase() || "GET";

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    res.end();
    return;
  }

  // ── Redirect old SPA admin login route → new email OTP page ─────────────
  // The pre-built React SPA has /admin/login as its own route. We intercept
  // all GET requests for that path and send users to our new standalone page.
  if (method === "GET" && (url === "/admin/login" || url === "/admin/login/")) {
    res.writeHead(302, { Location: "/admin-login" });
    res.end();
    return;
  }

  // ── Admin Email OTP routes (handled here, not proxied) ──────────────────

  if (url === "/api/auth/admin/send-otp" && method === "POST") {
    const body = await parseJsonBody(req);
    await handleSendOtp(body, res, jsonResponse);
    return;
  }

  if (url === "/api/auth/admin/verify-otp" && method === "POST") {
    const body = await parseJsonBody(req);
    await handleVerifyOtp(body, res, jsonResponse);
    return;
  }

  // Block old mobile-based admin login — redirect users to the new email OTP page
  if (url === "/api/auth/admin/login" && method === "POST") {
    jsonResponse(res, 403, {
      error: "Mobile login disabled. Admin access now requires Email OTP. Please visit /admin-login",
      redirect: "/admin-login",
    });
    return;
  }

  // ── Serve standalone Admin Login page ────────────────────────────────────

  if (url === "/admin-login" || url === "/admin-login/") {
    serveFile(res, join(PUBLIC_DIR, "admin-login.html"));
    return;
  }

  // ── Staff creation → auto-activate so staff can login immediately ────────
  //
  // The bundled server inserts staff with is_active=false by default.
  // We intercept POST /api/staff, let the bundled API create the record,
  // then immediately PATCH is_active=true so new staff can login right away.

  if (url === "/api/staff" && method === "POST") {
    const body = await parseJsonBody(req);
    const authHeader = req.headers["authorization"] || "";

    // Create the staff record via bundled API
    const createResult = await proxyAndCollect("/api/staff", "POST", body, {
      authorization: authHeader,
    });

    if (
      (createResult.status === 200 || createResult.status === 201) &&
      createResult.data?.id
    ) {
      const staffId = createResult.data.id;

      // Auto-activate: PATCH isActive=true immediately after creation
      const patchResult = await proxyAndCollect(
        `/api/staff/${staffId}`,
        "PATCH",
        { isActive: true },
        { authorization: authHeader }
      );

      const activatedStaff = patchResult.status === 200
        ? patchResult.data
        : { ...createResult.data, isActive: true };

      console.log(
        `✅ Staff created & auto-activated: ${body.mobile} (id=${staffId})`
      );
      jsonResponse(res, 201, activatedStaff);
    } else {
      // Creation failed — forward the error response as-is
      jsonResponse(res, createResult.status, createResult.data);
    }
    return;
  }

  // ── Staff login → clear status messages per account state ────────────────
  //
  // The bundled server already returns the right 401 message for is_active=false.
  // We intercept here only to improve the error text for the user.

  if (url === "/api/auth/staff/login" && method === "POST") {
    const body = await parseJsonBody(req);
    const loginResult = await proxyAndCollect("/api/auth/staff/login", "POST", body);

    if (loginResult.status === 401) {
      const errMsg = loginResult.data?.error || "";
      // Provide a clearer message distinguishing inactive vs not-registered
      const friendlyMsg = errMsg.includes("not activated")
        ? "Your account is inactive. Please ask the admin to activate your account."
        : errMsg.includes("not registered")
        ? "This mobile number is not registered as staff. Please contact admin."
        : errMsg;
      jsonResponse(res, 401, { error: friendlyMsg });
    } else {
      jsonResponse(res, loginResult.status, loginResult.data);
    }
    return;
  }

  // ── All other /api/* requests → proxy to internal Express server ─────────

  if (req.url?.startsWith("/api")) {
    proxyToApi(req, res);
    return;
  }

  // ── Static files / SPA ───────────────────────────────────────────────────

  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`\n✅  MNP Management System is running`);
  console.log(`🌐  http://localhost:${PORT}`);
  console.log(`📡  Internal API on port ${API_INTERNAL_PORT}`);
  console.log(`🔐  Admin login: http://localhost:${PORT}/admin-login\n`);
});

const shutdown = () => {
  console.log("Shutting down gracefully…");
  apiProc.kill("SIGTERM");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
