"use strict";

const MAX_BODY_BYTES = 4.3 * 1024 * 1024;
const GAS_URL_ENV = "GAS_WEB_APP_URL";

function getConfig() {
  // GAS_URL is retained as a compatibility alias for older Vercel projects.
  const gasUrl = String(process.env[GAS_URL_ENV] || process.env.GAS_URL || "").trim();
  const apiKey = String(process.env.GAS_API_KEY || "").trim();
  return { gasUrl, apiKey };
}

// URL portal untuk tautan di email (reset password, invoice). Tidak diambil dari header request agar tidak bisa dipalsukan.
// Prioritas: env PORTAL_URL (domain kustom) -> VERCEL_PROJECT_PRODUCTION_URL (disediakan Vercel).
function getPortalUrl() {
  const explicit = String(process.env.PORTAL_URL || "").trim().replace(/\/+$/, "");
  if (/^https:\/\/[^\s"'<>]+$/i.test(explicit)) return explicit;
  const host = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return /^[a-z0-9.-]+$/i.test(host) ? "https://" + host : "";
}

function getMissingEnv(config) {
  const missing = [];
  if (!config.gasUrl) missing.push(GAS_URL_ENV);
  if (!config.apiKey) missing.push("GAS_API_KEY");
  return missing;
}

function isValidGasUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" &&
      parsed.hostname === "script.google.com" &&
      /^\/macros\/s\/[^/]+\/exec\/?$/.test(parsed.pathname);
  } catch (_) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  const config = getConfig();
  const missingEnv = getMissingEnv(config);

  // Safe diagnostic endpoint: reports presence only, never secret values.
  if (req.method === "GET" && String((req.query || {}).health || "") === "1") {
    return res.status(200).json({
      success: true,
      service: "COGNIORA VERCEL PROXY",
      status: "online",
      backend_configured: missingEnv.length === 0,
      configured: {
        GAS_WEB_APP_URL: !!config.gasUrl,
        GAS_API_KEY: !!config.apiKey
      },
      missing_env: missingEnv
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ success: false, code: "METHOD_NOT_ALLOWED", message: "Gunakan POST untuk API Cogniora." });
  }

  if (missingEnv.length) {
    return res.status(503).json({
      success: false,
      code: "VERCEL_ENV_MISSING",
      missing_env: missingEnv,
      message: "Environment " + missingEnv.join(" dan ") + " belum dikonfigurasi di Vercel."
    });
  }

  if (!isValidGasUrl(config.gasUrl)) {
    return res.status(500).json({
      success: false,
      code: "VERCEL_ENV_INVALID",
      message: "GAS_WEB_APP_URL tidak valid. Gunakan URL Google Apps Script Web App yang berakhiran /exec."
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body || "{}");
    } catch (_) {
      return res.status(400).json({ success: false, code: "INVALID_JSON", message: "Body API harus berupa JSON yang valid." });
    }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};

  const action = String(body.action || "").trim();
  const data = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : {};
  const sessionToken = String(body.session_token || "");
  if (!action) return res.status(400).json({ success: false, code: "ACTION_REQUIRED", message: "API action wajib diisi." });

  const declaredLength = Number((req.headers || {})["content-length"] || 0);
  if (declaredLength && declaredLength > MAX_BODY_BYTES) {
    return res.status(413).json({ success: false, code: "UPLOAD_TOO_LARGE", message: "Payload terlalu besar untuk Vercel Function. Batas aman aplikasi ini sekitar 3 MB per file." });
  }

  try {
    // Inject the secret server-side; it is never exposed to browser JavaScript.
    const upstream = await fetch(config.gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ action, data, session_token: sessionToken, api_key: config.apiKey, portal_url: getPortalUrl() }),
      redirect: "follow"
    });
    const raw = await upstream.text();
    let result;
    try {
      result = JSON.parse(raw);
    } catch (_) {
      return res.status(502).json({
        success: false,
        code: "GAS_NON_JSON_RESPONSE",
        message: "Apps Script mengembalikan respons non-JSON. Periksa deployment Web App, akses publik, dan URL GAS."
      });
    }
    return res.status(200).json(result);
  } catch (_) {
    return res.status(502).json({
      success: false,
      code: "GAS_PROXY_ERROR",
      message: "Tidak dapat menghubungi backend Apps Script. Periksa URL deployment, jaringan, dan log Vercel."
    });
  }
};
