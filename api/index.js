"use strict";

const MAX_BODY_BYTES = 4.3 * 1024 * 1024;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method === "GET" && String((req.query || {}).health || "") === "1") {
    return res.status(200).json({ success: true, service: "COGNIORA VERCEL PROXY", status: "online" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ success: false, code: "METHOD_NOT_ALLOWED", message: "Gunakan POST untuk API Cogniora." });
  }
  const gasUrl = process.env.GAS_WEB_APP_URL;
  const apiKey = process.env.GAS_API_KEY;
  if (!gasUrl || !apiKey) {
    return res.status(500).json({ success: false, code: "VERCEL_ENV_MISSING", message: "Environment GAS_WEB_APP_URL atau GAS_API_KEY belum dikonfigurasi di Vercel." });
  }
  try {
    let body = req.body;
    if (typeof body === "string") body = JSON.parse(body || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
    const action = String(body.action || "").trim();
    const data = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : {};
    const sessionToken = String(body.session_token || "");
    if (!action) return res.status(400).json({ success: false, code: "ACTION_REQUIRED", message: "API action wajib diisi." });
    const declaredLength = Number(req.headers["content-length"] || 0);
    if (declaredLength && declaredLength > MAX_BODY_BYTES) {
      return res.status(413).json({ success: false, code: "UPLOAD_TOO_LARGE", message: "Payload terlalu besar untuk Vercel Function. Batas aman aplikasi ini sekitar 3 MB per file." });
    }
    // Inject the secret server-side; it is never exposed to browser JavaScript.
    const upstream = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ action, data, session_token: sessionToken, api_key: apiKey }),
      redirect: "follow"
    });
    const raw = await upstream.text();
    let result;
    try { result = JSON.parse(raw); }
    catch (_) {
      return res.status(502).json({ success: false, code: "GAS_NON_JSON_RESPONSE", message: "Apps Script mengembalikan respons non-JSON. Periksa deployment Web App dan URL GAS." });
    }
    return res.status(200).json(result);
  } catch (_) {
    return res.status(502).json({ success: false, code: "GAS_PROXY_ERROR", message: "Tidak dapat menghubungi backend Apps Script. Periksa URL deployment, jaringan, dan log Vercel." });
  }
};
