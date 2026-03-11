const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const db = require("./db");
const { generateSlideZip } = require("./slides");

const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";

const CATEGORIES = [
  { id: "reform", label: "Reform UK", query: "Reform UK news today" },
  { id: "labour", label: "Labour Failures", query: "Labour government failure controversy scandal" },
  { id: "scandals", label: "Opposition Scandals", query: "UK councillor MP arrested charged scandal Labour Conservative Green" },
  { id: "immigration", label: "Immigration", query: "UK immigration migrants channel crossing" },
  { id: "local", label: "Lancashire", query: "Lancashire county council Preston politics" },
  { id: "grooming", label: "Safeguarding", query: "UK grooming gangs safeguarding inquiry" },
  { id: "economy", label: "Economy / Tax", query: "UK taxpayer waste government spending" },
  { id: "nhs", label: "NHS Crisis", query: "NHS waiting list crisis failure funding" },
  { id: "policing", label: "Two-Tier Policing", query: "UK two tier policing double standards protest" },
  { id: "crime", label: "Crime", query: "UK knife crime violent crime statistics sentencing" },
  { id: "woke", label: "Woke / Culture War", query: "UK woke culture war gender ideology DEI controversy" },
  { id: "housing", label: "Housing Crisis", query: "UK housing crisis social housing migrants hotels" },
  { id: "energy", label: "Energy / Net Zero", query: "UK energy bills net zero cost electricity prices" },
  { id: "defence", label: "Defence / Veterans", query: "UK defence military veterans spending cuts" },
  { id: "free_speech", label: "Free Speech", query: "UK free speech censorship social media" },
];

const LUKE_STYLE_GUIDE = `You are a political content writer for a Reform UK county councillor's Facebook page with 15,000+ followers. Your writing style is:

VOICE & TONE:
- Blunt, Northern English, no-nonsense, confrontational but grounded in facts
- Short punchy lines with SINGLE line breaks only
- Never polished or "ChatGPT-sounding" — raw, direct, like talking into a camera
- Controlled anger, not ranting — surgical strikes
- Always pro-Reform UK, anti-Labour, anti-establishment, anti-media bias
- Never use words like "whining", "genuinely", "straightforward" or Americanisms

STRUCTURE:
- Open with a 🚨 GRABBING HEADLINE 🚨 (caps, emoji either side)
- Short lines, SINGLE line breaks only (NEVER double line breaks or blank lines)
- Build to a crescendo
- Close with a defiant one-liner
- Heavy emoji usage: 🚨🇬🇧💪🔥❌👇👀⚖️💥🍿📢🤔🔍📉
- CRITICAL: Use ONLY single line breaks between lines. NO paragraph gaps.

RULES:
- Always anchor claims to documented facts, minutes, voting records, or published reports
- Name individuals when discussing their public roles and recorded actions
- Never imply criminal guilt without documented evidence
- Frame concerns around accountability, standards, and transparency
- Attack behaviour and policy, not protected characteristics
- Keep it legally defensible but maximum aggression`;

function hashArticle(headline) {
  return crypto.createHash("md5").update(headline.toLowerCase().trim()).digest("hex");
}

async function callAnthropic(messages, options = {}) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY not set");

  const body = {
    model: options.model || "claude-sonnet-4-20250514",
    max_tokens: options.maxTokens || 2000,
    messages,
    ...(options.system ? { system: options.system } : {}),
    ...(options.tools ? { tools: options.tools } : {}),
  };

  // Retry up to 3 times with increasing delays for rate limits
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(ANTHROPIC_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    });

    if (res.status === 429) {
      const waitTime = (attempt + 1) * 30000; // 30s, 60s, 90s
      console.log(`    ⏳ Rate limited. Waiting ${waitTime / 1000}s before retry ${attempt + 1}/3...`);
      await new Promise((r) => setTimeout(r, waitTime));
      continue;
    }

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Anthropic API error ${res.status}: ${err}`);
    }

    return res.json();
  }

  throw new Error("Rate limited after 3 retries. Try again later.");
}

// Step 1: Search for trending stories across all categories
async function searchAllCategories() {
  console.log("[ENGINE] Searching across all categories...");
  const allStories = [];

  for (const cat of CATEGORIES) {
    try {
      console.log(`  Searching: ${cat.label}...`);
      const data = await callAnthropic(
        [{
          role: "user",
          content: `Search for the most recent and trending UK political news on: ${cat.query}

Rules:
- Stories MUST be from the last 30 days. Ignore anything older.
- Prioritise stories that are currently trending or getting high engagement.
- Return the single BEST, most recent, most impactful story.

Return as a JSON object (no markdown, no backticks, just raw JSON):
{"headline":"...","summary":"2-3 sentences with key facts, names, dates","source":"publication name","recency":"how many days old roughly"}

If no recent story found, return: {"headline":"NONE","summary":"","source":"","recency":""}`,
        }],
        {
          maxTokens: 800,
          model: "claude-haiku-4-5-20251001",
          tools: [{ type: "web_search_20250305", name: "web_search" }],
        }
      );

      const text = data.content?.filter((i) => i.type === "text").map((i) => i.text).join("\n") || "";
      try {
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          const story = JSON.parse(match[0]);
          if (story.headline && story.headline !== "NONE") {
            story.category = cat.id;
            story.categoryLabel = cat.label;
            story.hash = hashArticle(story.headline);
            // Check for duplicates
            if (!db.isArticleUsed(story.hash)) {
              allStories.push(story);
              console.log(`    ✓ Found: ${story.headline}`);
            } else {
              console.log(`    ⊘ Already used: ${story.headline}`);
            }
          } else {
            console.log(`    ✗ No recent story found`);
          }
        }
      } catch {
        console.log(`    ✗ Failed to parse response`);
      }

      // Delay between categories to avoid rate limits
      await new Promise((r) => setTimeout(r, 15000));
    } catch (err) {
      console.log(`    ✗ Error: ${err.message}`);
    }
  }

  return allStories;
}

// Step 2: Rank and pick top 3-5 stories
function pickTopStories(stories, count = 5) {
  // Sort by recency — prefer stories that mention "today", "yesterday", "1 day" etc.
  const scored = stories.map((s) => {
    let score = 50; // base
    const r = (s.recency || "").toLowerCase();
    if (r.includes("today") || r.includes("0 day") || r.includes("hours")) score += 100;
    else if (r.includes("yesterday") || r.includes("1 day")) score += 80;
    else if (r.includes("2 day") || r.includes("3 day")) score += 60;
    else if (r.includes("week") || r.includes("7 day")) score += 30;
    return { ...s, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, count);
}

// Step 3: Generate all content for a single story
async function generateContentForStory(story) {
  console.log(`[ENGINE] Generating content for: ${story.headline}`);

  // Generate all 3 platform versions + slide texts in one call
  const data = await callAnthropic(
    [{
      role: "user",
      content: `Based on this news story, generate social media content for 3 platforms.

STORY:
Category: ${story.categoryLabel}
Headline: ${story.headline}
Summary: ${story.summary}
Source: ${story.source}

Generate ALL of the following in ONE response:

---FACEBOOK---
A punchy Facebook post (150-250 words). Heavy emojis, single line breaks, 5-7 hashtags at end.
---END_FACEBOOK---

---TWITTER---
A punchy X/Twitter post. MUST be under 280 characters including 2-3 hashtags. Make every character count.
---END_TWITTER---

---INSTAGRAM---
An Instagram caption (100-180 words). Emojis, single line breaks, 5-7 hashtags.
---END_INSTAGRAM---

---TWITTER_SLIDES---
EXACTLY 4 slides for X/Twitter carousel:
SLIDE 1: Bold headline (under 10 words)
SLIDE 2: Key fact (15-25 words)
SLIDE 3: Key fact (15-25 words)
SLIDE 4: Call to action / Reform UK message
---END_TWITTER_SLIDES---

---INSTAGRAM_SLIDES---
EXACTLY 8 slides for Instagram carousel:
SLIDE 1: Bold headline (under 10 words)
SLIDE 2: Key fact (15-25 words)
SLIDE 3: Key fact (15-25 words)
SLIDE 4: Key fact (15-25 words)
SLIDE 5: Key fact (15-25 words)
SLIDE 6: Key fact (15-25 words)
SLIDE 7: Key fact (15-25 words)
SLIDE 8: Call to action / Reform UK message
---END_INSTAGRAM_SLIDES---

CRITICAL: Use ONLY single line breaks in the Facebook and Instagram text. NO blank lines. NO double line breaks.`,
    }],
    { system: LUKE_STYLE_GUIDE, maxTokens: 3000 }
  );

  const text = data.content?.filter((i) => i.type === "text").map((i) => i.text).join("\n") || "";

  // Parse sections
  const extract = (tag) => {
    const re = new RegExp(`---${tag}---\\s*([\\s\\S]*?)\\s*---END_${tag}---`);
    const m = text.match(re);
    return m ? m[1].trim() : "";
  };

  const cleanText = (t) =>
    t.split("\n").map((l) => l.trim()).join("\n").replace(/\n{2,}/g, "\n").trim();

  const facebook = cleanText(extract("FACEBOOK"));
  const twitter = cleanText(extract("TWITTER"));
  const instagram = cleanText(extract("INSTAGRAM"));

  // Parse slide texts
  const parseSlides = (raw) => {
    return raw
      .split("\n")
      .filter((l) => l.trim().match(/^SLIDE\s*\d+/i))
      .map((l) => l.replace(/^SLIDE\s*\d+\s*:\s*/i, "").trim())
      .filter(Boolean);
  };

  const twitterSlides = parseSlides(extract("TWITTER_SLIDES"));
  const instagramSlides = parseSlides(extract("INSTAGRAM_SLIDES"));

  return { facebook, twitter, instagram, twitterSlides, instagramSlides };
}

// Main engine run
let isRunning = false;

async function runEngine() {
  if (isRunning) {
    console.log("[ENGINE] Already running — skipping duplicate trigger");
    return { success: false, error: "Already running" };
  }
  isRunning = true;

  const startTime = Date.now();
  console.log("\n========================================");
  console.log(`[ENGINE] Starting daily run at ${new Date().toISOString()}`);
  console.log("========================================\n");

  try {
    // Step 1: Search
    const allStories = await searchAllCategories();
    console.log(`\n[ENGINE] Found ${allStories.length} fresh stories across all categories`);

    if (allStories.length === 0) {
      console.log("[ENGINE] No new stories found. Skipping generation.");
      db.logRun(0, 0, "ok", "No new stories");
      isRunning = false;
      return { success: true, stories: 0, generated: 0 };
    }

    // Step 2: Pick top stories
    const topStories = pickTopStories(allStories, 5);
    console.log(`[ENGINE] Selected top ${topStories.length} stories:\n`);
    topStories.forEach((s, i) => console.log(`  ${i + 1}. [${s.categoryLabel}] ${s.headline}`));

    // Step 3: Generate content for each
    const today = new Date().toISOString().split("T")[0];
    const slidesDir = path.join(__dirname, "data", "slides", today);
    fs.mkdirSync(slidesDir, { recursive: true });

    let generated = 0;

    for (const story of topStories) {
      try {
        console.log(`\n[ENGINE] Processing: ${story.headline}`);
        const content = await generateContentForStory(story);

        // Save article to DB
        const articleId = db.saveArticle(story);

        // Generate slide ZIPs
        let slidesPath = null;
        const storySlug = story.headline.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

        if (content.twitterSlides.length > 0 || content.instagramSlides.length > 0) {
          const storySlideDir = path.join(slidesDir, storySlug);
          fs.mkdirSync(storySlideDir, { recursive: true });

          if (content.twitterSlides.length > 0) {
            await generateSlideZip(
              content.twitterSlides,
              path.join(storySlideDir, "x-slides.zip")
            );
          }
          if (content.instagramSlides.length > 0) {
            await generateSlideZip(
              content.instagramSlides,
              path.join(storySlideDir, "ig-slides.zip")
            );
          }
          slidesPath = storySlideDir;
        }

        // Save to DB
        db.saveContent({
          article_id: articleId,
          date_generated: today,
          category: story.categoryLabel,
          headline: story.headline,
          facebook_text: content.facebook,
          twitter_text: content.twitter,
          instagram_text: content.instagram,
          slides_path: slidesPath,
        });

        generated++;
        console.log(`  ✓ Generated all content + slides`);

        // Delay between stories to avoid rate limits
        await new Promise((r) => setTimeout(r, 30000));
      } catch (err) {
        console.error(`  ✗ Error generating for "${story.headline}": ${err.message}`);
      }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n========================================`);
    console.log(`[ENGINE] Done! ${generated}/${topStories.length} stories generated in ${elapsed}s`);
    console.log(`========================================\n`);

    db.logRun(allStories.length, generated, "ok");
    isRunning = false;
    return { success: true, stories: allStories.length, generated };
  } catch (err) {
    console.error(`[ENGINE] Fatal error: ${err.message}`);
    db.logRun(0, 0, "error", err.message);
    isRunning = false;
    return { success: false, error: err.message };
  }
}

module.exports = { runEngine, CATEGORIES };
