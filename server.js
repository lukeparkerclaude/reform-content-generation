require("dotenv").config();
const express = require("express");
const cron = require("node-cron");
const path = require("path");
const fs = require("fs");
const db = require("./db");
const { runEngine } = require("./engine");

const app = express();
const PORT = process.env.PORT || 3000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || "reform2026";

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ===== SIMPLE AUTH MIDDLEWARE =====
function requireAuth(req, res, next) {
  // Check cookie
  if (req.headers.cookie?.includes("ce_auth=1")) return next();
  // Check query param (for initial login)
  if (req.query.pwd === DASHBOARD_PASSWORD) {
    res.setHeader("Set-Cookie", "ce_auth=1; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400");
    return next();
  }
  // Show login form
  res.send(`<!DOCTYPE html><html><head><title>Content Engine Login</title>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{background:#080c14;color:#fff;font-family:monospace;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
    .box{background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:12px;padding:40px;text-align:center;max-width:300px}
    h1{color:#ff4444;font-size:16px;letter-spacing:2px}input{width:100%;padding:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;color:#fff;font-family:monospace;font-size:14px;margin:12px 0;box-sizing:border-box}
    button{width:100%;padding:12px;background:linear-gradient(135deg,#cc2200,#991100);border:none;color:#fff;border-radius:8px;font-weight:800;cursor:pointer;font-family:monospace;font-size:13px;letter-spacing:1px}</style></head>
    <body><div class="box"><h1>⚡ CONTENT ENGINE</h1><p style="color:#5a6a7a;font-size:11px">Enter password to access</p>
    <form method="GET" action="/"><input type="password" name="pwd" placeholder="Password" autofocus><button type="submit">ENTER</button></form></div></body></html>`);
}

// ===== SERVE DASHBOARD =====
app.get("/", requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, "dashboard.html"));
});

// ===== SERVE CONTENT ENGINE (standalone tool) =====
app.get("/engine", requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, "engine-ui.html"));
});

// Proxy Anthropic API calls for the engine UI
app.post("/api/anthropic", requireAuth, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: "API key not configured" });

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(req.body),
    });

    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== API ROUTES =====

// Get content for a date
app.get("/api/content", requireAuth, (req, res) => {
  const date = req.query.date || new Date().toISOString().split("T")[0];
  const content = db.getContentByDate(date);
  res.json({ date, content });
});

// Get available dates
app.get("/api/dates", requireAuth, (req, res) => {
  const dates = db.getContentDates();
  res.json({ dates });
});

// Get run history
app.get("/api/runs", requireAuth, (req, res) => {
  const runs = db.getRecentRuns(20);
  res.json({ runs });
});

// Update content status
app.post("/api/status", requireAuth, (req, res) => {
  const { id, status } = req.body;
  if (!id || !status) return res.status(400).json({ error: "Missing id or status" });
  db.updateStatus(id, status);
  res.json({ ok: true });
});

// Download slide ZIP
app.get("/api/slides/:contentId/:type", requireAuth, (req, res) => {
  const { contentId, type } = req.params;

  // Look up content directly by ID
  const content = db.db.prepare("SELECT * FROM generated_content WHERE id = ?").get(parseInt(contentId));
  if (!content?.slides_path) return res.status(404).json({ error: "Slides not found" });

  const zipFile = type === "twitter" ? "x-slides.zip" : "ig-slides.zip";
  const zipPath = path.join(content.slides_path, zipFile);

  if (!fs.existsSync(zipPath)) return res.status(404).json({ error: "ZIP not found" });

  res.download(zipPath, `reform-${type}-slides.zip`);
});

// Manual trigger
app.post("/api/run", requireAuth, async (req, res) => {
  res.json({ message: "Engine started. Check back in a few minutes." });
  // Run in background
  runEngine().catch((err) => console.error("[MANUAL RUN] Error:", err.message));
});

// ===== CRON: Run at 9am UK time every day =====
// UK is UTC+0 in winter, UTC+1 in summer (BST)
// We'll use 9am UTC to keep it simple — adjust if needed
const cronTime = process.env.CRON_TIME || "0 9 * * *";
cron.schedule(cronTime, () => {
  console.log("[CRON] Triggering daily engine run...");
  runEngine().catch((err) => console.error("[CRON] Error:", err.message));
}, { timezone: "Europe/London" });

console.log(`[CRON] Scheduled daily run at: ${cronTime} (Europe/London)`);

// ===== START =====
app.listen(PORT, () => {
  console.log(`\n⚡ CONTENT ENGINE running on port ${PORT}`);
  console.log(`   Dashboard: http://localhost:${PORT}`);
  console.log(`   Password: ${DASHBOARD_PASSWORD}\n`);
});
