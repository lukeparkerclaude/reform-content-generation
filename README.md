# ⚡ Reform UK Content Engine

Automated political content generator with daily dashboard.

## What it does
- **9am daily**: Searches trending UK political news across 15 categories
- **Picks top 3-5 stories**: Most recent, most trending, no repeats
- **Generates for 3 platforms**: Facebook post, X/Twitter tweet, Instagram caption
- **Renders carousel slides**: 4 for X, 8 for Instagram (Reform blue, white ALL CAPS)
- **Private dashboard**: Review, copy text, download slides, mark as posted/skipped

## Setup on Railway

1. Push this code to a GitHub repository
2. Go to railway.app → New Project → Deploy from GitHub
3. Select your repo
4. Add environment variables:
   - `ANTHROPIC_API_KEY` = your key
   - `DASHBOARD_PASSWORD` = your chosen password
   - `CRON_TIME` = `0 9 * * *` (9am daily)
5. Railway will auto-detect Node.js and deploy
6. Your dashboard URL will be shown in Railway

## Local development

```bash
cp .env.example .env
# Edit .env with your API key
npm install
npm start
# Open http://localhost:3000
```

## Manual content generation

```bash
npm run generate
```

## Files
- `server.js` — Express server, auth, API routes, cron scheduler
- `engine.js` — News search + AI content generation
- `slides.js` — Server-side carousel slide renderer
- `db.js` — SQLite database for articles + content tracking
- `dashboard.html` — Review dashboard UI
- `generate-now.js` — Manual trigger script
