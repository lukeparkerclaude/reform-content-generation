const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = path.join(__dirname, "data", "content.db");

// Ensure data directory exists
const fs = require("fs");
fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });

const db = new Database(DB_PATH);

// Enable WAL mode for better performance
db.pragma("journal_mode = WAL");

// Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    headline TEXT NOT NULL,
    summary TEXT NOT NULL,
    source TEXT,
    category TEXT NOT NULL,
    article_hash TEXT UNIQUE NOT NULL,
    found_date TEXT NOT NULL,
    used INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS generated_content (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    date_generated TEXT NOT NULL,
    category TEXT NOT NULL,
    headline TEXT NOT NULL,
    facebook_text TEXT,
    twitter_text TEXT,
    instagram_text TEXT,
    slides_path TEXT,
    status TEXT DEFAULT 'pending',
    FOREIGN KEY (article_id) REFERENCES articles(id)
  );

  CREATE TABLE IF NOT EXISTS run_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_date TEXT NOT NULL,
    stories_found INTEGER DEFAULT 0,
    stories_generated INTEGER DEFAULT 0,
    status TEXT DEFAULT 'ok',
    error TEXT
  );
`);

// Check if an article has been used before (by headline hash)
function isArticleUsed(hash) {
  const row = db.prepare("SELECT id FROM articles WHERE article_hash = ?").get(hash);
  return !!row;
}

// Save a new article
function saveArticle(article) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO articles (headline, summary, source, category, article_hash, found_date, used)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  const result = stmt.run(
    article.headline,
    article.summary,
    article.source || "Unknown",
    article.category,
    article.hash,
    new Date().toISOString().split("T")[0]
  );
  return result.lastInsertRowid || db.prepare("SELECT id FROM articles WHERE article_hash = ?").get(article.hash)?.id;
}

// Save generated content
function saveContent(content) {
  const stmt = db.prepare(`
    INSERT INTO generated_content (article_id, date_generated, category, headline, facebook_text, twitter_text, instagram_text, slides_path, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `);
  return stmt.run(
    content.article_id,
    content.date_generated,
    content.category,
    content.headline,
    content.facebook_text,
    content.twitter_text,
    content.instagram_text,
    content.slides_path
  ).lastInsertRowid;
}

// Get today's pending content
function getTodaysContent(date) {
  return db.prepare(`
    SELECT * FROM generated_content
    WHERE date_generated = ?
    ORDER BY id ASC
  `).all(date || new Date().toISOString().split("T")[0]);
}

// Get content by specific date
function getContentByDate(date) {
  return db.prepare(`
    SELECT * FROM generated_content
    WHERE date_generated = ?
    ORDER BY id ASC
  `).all(date);
}

// Get all dates that have content
function getContentDates() {
  return db.prepare(`
    SELECT DISTINCT date_generated, COUNT(*) as count
    FROM generated_content
    GROUP BY date_generated
    ORDER BY date_generated DESC
    LIMIT 30
  `).all();
}

// Update content status
function updateStatus(id, status) {
  db.prepare("UPDATE generated_content SET status = ? WHERE id = ?").run(status, id);
}

// Log a run
function logRun(found, generated, status, error) {
  db.prepare(`
    INSERT INTO run_log (run_date, stories_found, stories_generated, status, error)
    VALUES (?, ?, ?, ?, ?)
  `).run(new Date().toISOString(), found, generated, status, error || null);
}

// Get recent runs
function getRecentRuns(limit = 10) {
  return db.prepare("SELECT * FROM run_log ORDER BY id DESC LIMIT ?").all(limit);
}

module.exports = {
  db,
  isArticleUsed,
  saveArticle,
  saveContent,
  getTodaysContent,
  getContentByDate,
  getContentDates,
  updateStatus,
  logRun,
  getRecentRuns,
};
