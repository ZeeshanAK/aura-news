# main.py - AI News Broadcaster Cron Daemon & Scraper Scripter
# Runs in Python 3.10+
# Install dependencies: pip install feedparser google-genai requests gTTS supabase apscheduler python-dotenv

import os
import re
import sys
import time
import json
import datetime
import requests
import feedparser
from gtts import gTTS
from supabase import create_client, Client
from google import genai

# Safely load local .env variables if python-dotenv is installed
try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

# Safely attempt to import BlockingScheduler for daemon mode
try:
    from apscheduler.schedulers.blocking import BlockingScheduler
    HAS_APSCHEDULER = True
except ImportError:
    HAS_APSCHEDULER = False

# -------------------------------------------------------------
# 1. ENVIRONMENT CONFIGURATION & CONSTANTS
# -------------------------------------------------------------
SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
TELEGRAM_BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")

if not SUPABASE_URL or not SUPABASE_KEY:
    print("WARNING: SUPABASE_URL or SUPABASE_KEY environment variables missing.")

if not GEMINI_API_KEY:
    print("WARNING: GEMINI_API_KEY environment variable missing.")

# Initialize Supabase Client
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY) if (SUPABASE_URL and SUPABASE_KEY) else None

# Initialize Google GenAI Gemini Client
ai_client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

# Selection Configuration Constants
TOP_STORIES_PER_BROADCAST = 10

POSITIVE_SIGNAL_KEYWORDS = [
    "launch", "launches", "released", "release", "open-source", "open source",
    "open weights", "SOTA", "state-of-the-art", "benchmark", "outperforms",
    "beats", "surpasses", "breakthrough", "unveils", "announces", "new model",
    "fine-tune", "fine-tuned", "inference", "API", "paper", "research",
    "free tool", "available now"
]

NEGATIVE_SIGNAL_KEYWORDS = [
    "opinion", "op-ed", "roundup", "top 10", "top ten", "best of",
    "listicle", "sponsored", "advertisement", "recap", "weekly digest",
    "what we learned", "thoughts on"
]

DEFAULT_AI_RSS_FEEDS = [
    {"name": "MarkTechPost", "url": "https://www.marktechpost.com/feed/"},
    {"name": "AI News", "url": "https://www.artificialintelligence-news.com/feed/"},
    {"name": "TechCrunch AI", "url": "https://techcrunch.com/category/artificial-intelligence/feed/"},
    {"name": "MIT Technology Review AI", "url": "https://www.technologyreview.com/topic/artificial-intelligence/feed/"},
    {"name": "The Verge AI", "url": "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml"},
    {"name": "OpenAI News", "url": "https://openai.com/news/rss.xml"},
    {"name": "Google AI Blog", "url": "https://blog.google/technology/ai/rss/"},
    {"name": "Hugging Face Blog", "url": "https://huggingface.co/blog/feed.xml"},
    {"name": "Last Week in AI", "url": "https://lastweekin.ai/feed"},
    {"name": "Towards AI", "url": "https://towardsai.net/feed"},
    {"name": "KDnuggets", "url": "https://www.kdnuggets.com/feed"},
    {"name": "TopBots", "url": "https://www.topbots.com/feed/"},
    {"name": "NVIDIA Technical Blog", "url": "https://blogs.nvidia.com/feed/"},
    {"name": "DeepLearning.AI The Batch", "url": "https://www.deeplearning.ai/the-batch/feed/"},
    {"name": "The Gradient", "url": "https://thegradient.pub/feed/"},
    {"name": "arXiv cs.AI", "url": "https://rss.arxiv.org/rss/cs.AI"},
    {"name": "VentureBeat AI", "url": "https://venturebeat.com/category/ai/feed/"},
    {"name": "Ars Technica AI", "url": "https://arstechnica.com/ai/feed/"},
    {"name": "Unite.AI", "url": "https://www.unite.ai/feed/"},
    {"name": "Analytics India Magazine", "url": "https://analyticsindiamag.com/feed/"},
    {"name": "Hugging Face Daily Papers", "url": "https://huggingface.co/papers.rss"},
    {"name": "AI News Weekly", "url": "https://aiweekly.co/issues.rss"},
    {"name": "arXiv cs.CL", "url": "https://export.arxiv.org/rss/cs.CL"},
    {"name": "Import AI", "url": "https://importai.substack.com/feed"},
    {"name": "The Rundown AI", "url": "https://www.therundown.ai/feed"},
    {"name": "Turing Post", "url": "https://www.turingpost.com/feed"},
    {"name": "TLDR AI", "url": "https://tldr.tech/ai/rss"},
    {"name": "The Next Platform", "url": "https://www.nextplatform.com/feed/"},
    {"name": "IEEE Spectrum AI", "url": "https://spectrum.ieee.org/rss/topic/artificial-intelligence.rss"},
    {"name": "Wired AI", "url": "https://www.wired.com/feed/tag/artificial-intelligence/latest/rss"},
    {"name": "THE DECODER", "url": "https://the-decoder.com/feed/"},
    {"name": "Techmeme", "url": "https://techmeme.com/feed.xml"},
    {"name": "Hacker News", "url": "https://news.ycombinator.com/rss"},
    {"name": "Reddit r/LocalLLaMA", "url": "https://www.reddit.com/r/LocalLLaMA/.rss"},
    {"name": "Simon Willison's Blog", "url": "https://simonwillison.net/atom/everything/"},
    {"name": "Interconnects", "url": "https://interconnects.ai/feed"},
    {"name": "TopAI.news", "url": "https://topai.news/feed"},
    {"name": "Ben’s Bites", "url": "https://bensbites.co/feed"},
    {"name": "The Neuron", "url": "https://www.theneuron.ai/newsletter/feed/"},
    {"name": "Synced", "url": "https://syncedreview.com/feed/"},
    {"name": "Towards Data Science", "url": "https://towardsdatascience.com/feed"}
]

def load_rss_sources():
    """Loads RSS sources dynamically from rss_sources.json if present."""
    possible_paths = [
        os.path.join(os.path.dirname(__file__), "rss_sources.json"),
        "rss_sources.json"
    ]
    for json_path in possible_paths:
        if os.path.exists(json_path):
            try:
                with open(json_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                feeds = []
                for item in data:
                    name = item.get("site") or item.get("name") or "AI News"
                    url = item.get("rss") or item.get("url") or ""
                    if url:
                        feeds.append({"name": name, "url": url})
                if feeds:
                    return feeds
            except Exception as e:
                print(f"Error reading {json_path}: {e}")
    return DEFAULT_AI_RSS_FEEDS

# -------------------------------------------------------------
# 2. RSS SCRAPING & RELEVANCE FILTERING
# -------------------------------------------------------------
def get_published_ts(entry) -> float:
    """Helper to extract a numeric publication timestamp from a feed entry."""
    for attr in ("published_parsed", "updated_parsed", "created_parsed"):
        parsed_time = getattr(entry, attr, None)
        if parsed_time:
            try:
                return float(time.mktime(parsed_time))
            except Exception:
                pass
    return 0.0

def fetch_latest_rss_articles():
    """Scrapes up to 5 entries per feed across configured RSS sources and returns deduplicated pool."""
    sources = load_rss_sources()
    print(f"Fetching news headlines from {len(sources)} RSS feeds...")
    raw_articles = []
    seen_titles = set()
    
    for source in sources:
        try:
            feed = feedparser.parse(source["url"])
            for entry in feed.entries[:5]:
                title = getattr(entry, 'title', '').strip()
                title_clean = re.sub('<[^<]+?>', '', title)
                title_key = title_clean.lower()
                
                if not title_key or title_key in seen_titles:
                    continue
                seen_titles.add(title_key)
                
                summary = getattr(entry, 'summary', getattr(entry, 'description', ''))
                summary_clean = re.sub('<[^<]+?>', '', summary).strip()
                
                raw_articles.append({
                    "source": source["name"],
                    "title": title_clean,
                    "summary": summary_clean,
                    "link": getattr(entry, 'link', ''),
                    "published_ts": get_published_ts(entry)
                })
        except Exception as e:
            print(f"Error parsing feed {source['name']}: {e}")
            
    print(f"Successfully collected and deduplicated {len(raw_articles)} raw headlines.")
    return raw_articles

def select_top_stories(articles, top_n: int = TOP_STORIES_PER_BROADCAST):
    """Filters articles by relevance keywords and applies round-robin source selection with backfill."""
    scored_articles = []
    
    for a in articles:
        content_text = f"{a['title']} {a['summary']}".lower()
        score = 0
        for kw in POSITIVE_SIGNAL_KEYWORDS:
            if kw.lower() in content_text:
                score += 1
        for kw in NEGATIVE_SIGNAL_KEYWORDS:
            if kw.lower() in content_text:
                score -= 1
        
        a_copy = dict(a)
        a_copy["relevance_score"] = score
        scored_articles.append(a_copy)
    
    eligible = [a for a in scored_articles if a["relevance_score"] >= 0]
    excluded = [a for a in scored_articles if a["relevance_score"] < 0]
    dropped_count = len(excluded)
    
    # Step B: Diversity Round-Robin selection from eligible
    sources_map = {}
    for a in eligible:
        src = a["source"]
        if src not in sources_map:
            sources_map[src] = []
        sources_map[src].append(a)
        
    for src in sources_map:
        sources_map[src].sort(key=lambda x: x.get("published_ts", 0), reverse=True)
        
    selected = []
    source_keys = list(sources_map.keys())
    while len(selected) < top_n and any(sources_map.values()):
        for src in source_keys:
            if sources_map[src]:
                selected.append(sources_map[src].pop(0))
                if len(selected) == top_n:
                    break
                    
    # Backfill if needed
    backfilled_count = 0
    if len(selected) < top_n and excluded:
        needed = top_n - len(selected)
        excluded.sort(key=lambda x: (x["relevance_score"], x.get("published_ts", 0)), reverse=True)
        backfilled = excluded[:needed]
        selected.extend(backfilled)
        backfilled_count = len(backfilled)
        
    print(f"Relevance Selection Complete: {len(selected)} stories selected. ({dropped_count} dropped by relevance filter, {backfilled_count} backfilled)")
    
    # Clean up internal scoring key before return
    final_output = []
    for a in selected:
        final_output.append({
            "source": a["source"],
            "title": a["title"],
            "summary": a["summary"],
            "link": a["link"],
            "published_ts": a.get("published_ts", 0.0)
        })
    return final_output

# -------------------------------------------------------------
# 3. GEMINI AI BROADCAST GENERATOR
# -------------------------------------------------------------
def generate_ai_broadcast(slot: str = "morning"):
    """Selects top stories and synthesizes a structured news broadcast script using Gemini."""
    raw_articles = fetch_latest_rss_articles()
    selected_stories = select_top_stories(raw_articles, top_n=TOP_STORIES_PER_BROADCAST)
    
    context_lines = []
    for idx, a in enumerate(selected_stories, 1):
        clean_summ = a['summary'][:250]
        context_lines.append(f"{idx}. [{a['source']}] {a['title']}\n   Summary: {clean_summ}")
    context_text = "\n\n".join(context_lines)
    
    prompt = f"""You are an expert, charismatic AI Radio Broadcast Host for the '{slot.upper()}' edition.
Synthesize these selected top headlines into a cohesive, highly engaging spoken news script and structured bullet summaries.

SELECTED HEADLINES (COVER ALL {len(selected_stories)} STORIES):
{context_text}

OUTPUT INSTRUCTIONS:
Return strictly valid JSON with the following schema:
1. "title": Catchy, professional headline title for this broadcast slot (string)
2. "summary_points": Array of EXACTLY {len(selected_stories)} objects corresponding to each story in the exact order above. Each object must have:
   - "headline": Short bullet summary under 15 words highlighting the story (string)
   - "source": Exact source name from the list (string)
3. "full_text": Complete, engaging word-for-word spoken radio script including host greetings, smooth transitions between topics, and sign-off. You MUST namecheck every single story briefly, spending more detailed time on the top 2-3 stories.

OUTPUT FORMAT:
Ensure valid JSON matching keys: "title", "summary_points", "full_text"."""

    print(f"Invoking Gemini models for {slot} broadcast generation...")
    models_to_try = [
        "gemini-3.6-flash",
        "gemini-3.1-flash-lite",
        "gemini-flash-latest"
    ]
    
    result = None
    if ai_client:
        for model_name in models_to_try:
            try:
                print(f"Attempting broadcast generation with model: {model_name}...")
                response = ai_client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config={'response_mime_type': 'application/json'}
                )
                parsed = json.loads(response.text)
                if isinstance(parsed, dict) and "title" in parsed and "full_text" in parsed:
                    result = parsed
                    print(f"✅ Successfully generated script using model: {model_name}")
                    break
            except Exception as e:
                print(f"⚠️ Model {model_name} failed: {e}")

    if not result:
        print("All Gemini API attempts failed or client missing. Utilizing dynamic fallback broadcast.")
        fallback_points = [
            {"headline": a["title"][:90], "source": a["source"]}
            for a in selected_stories
        ]
        if not fallback_points:
            fallback_points = [
                {"headline": "Global AI research continues rapid expansion across multi-modal systems.", "source": "AI Tech Desk"}
            ]
        story_titles_str = ", ".join([a["title"] for a in selected_stories[:3]])
        result = {
            "title": f"AI Horizon Daily Brief ({slot.capitalize()} Edition)",
            "summary_points": fallback_points,
            "full_text": f"Good day, listeners! Welcome to your {slot} AI news update. Today, our top developments cover {story_titles_str if story_titles_str else 'major advancements in artificial intelligence'}. Stay tuned as we monitor ongoing tech updates!"
        }

    result["slot"] = slot
    result["source_articles"] = selected_stories
    return result

# -------------------------------------------------------------
# 4. TEXT-TO-SPEECH (TTS) AUDIO GENERATOR
# -------------------------------------------------------------
def convert_text_to_audio_and_save(broadcast_data: dict) -> str:
    """Converts full script to MP3 using gTTS and uploads to Supabase storage."""
    text = broadcast_data["full_text"]
    timestamp = int(time.time())
    filename = f"broadcast_{broadcast_data['slot']}_{timestamp}.mp3"
    filepath = os.path.join("/tmp", filename) if os.path.exists("/tmp") else filename
    
    print(f"Converting text to speech audio file: {filename}...")
    try:
        tts = gTTS(text=text, lang='en', tld='com', slow=False)
        tts.save(filepath)
    except Exception as e:
        print(f"gTTS error: {e}")
        return "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"
    
    # Upload file to Supabase storage bucket named 'broadcast-audios'
    try:
        if supabase:
            with open(filepath, 'rb') as f:
                supabase.storage.from_("broadcast-audios").upload(
                    path=filename,
                    file=f,
                    file_options={"content-type": "audio/mpeg", "x-upsert": "true"}
                )
            audio_url = supabase.storage.from_("broadcast-audios").get_public_url(filename)
            print(f"Uploaded audio to Supabase Storage: {audio_url}")
            return audio_url
    except Exception as e:
        print(f"Could not upload to Supabase storage: {e}. Utilizing fallback audio URL.")
    
    return "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"

# -------------------------------------------------------------
# 5. TELEGRAM AUTO-SYNC & PUSH NOTIFICATION
# -------------------------------------------------------------
def sync_telegram_chat_ids():
    """Queries Telegram getUpdates API for /start <identifier> messages and automatically pairs chat IDs to Supabase users."""
    if not TELEGRAM_BOT_TOKEN:
        print("⚠️ TELEGRAM_BOT_TOKEN missing, skipping Telegram Chat ID auto-sync.")
        return
    
    print("Checking Telegram bot updates for new user registrations...")
    try:
        url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/getUpdates"
        res = requests.get(url, timeout=10)
        data = res.json()
        if not data.get("ok"):
            return

        updates = data.get("result", [])
        synced_count = 0
        for update in updates:
            msg = update.get("message", {})
            text = msg.get("text", "").strip()
            chat_id = msg.get("chat", {}).get("id")

            if not chat_id or not text:
                continue

            if text.startswith("/start"):
                parts = text.split()
                if len(parts) > 1:
                    identifier = parts[1].strip()
                    print(f"🔗 Linking Telegram Chat ID {chat_id} for user identifier: {identifier}")
                    
                    if supabase:
                        try:
                            supabase.table("users").update({"telegram_chat_id": str(chat_id)}).eq("mobile", identifier).execute()
                        except Exception:
                            pass
                        try:
                            supabase.table("profiles").update({"telegram_chat_id": str(chat_id)}).eq("mobile", identifier).execute()
                        except Exception:
                            pass

                    synced_count += 1
                    confirm_msg = f"✅ **Chat ID Connected!**\n\nYour Telegram account (ID: {chat_id}) is now linked to identifier {identifier}. You will receive your scheduled AI audio news broadcasts here!"
                    try:
                        requests.post(f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage", 
                                      json={"chat_id": chat_id, "text": confirm_msg, "parse_mode": "Markdown"})
                    except Exception:
                        pass

        if synced_count > 0:
            print(f"✅ Successfully auto-synced {synced_count} Telegram Chat IDs!")
    except Exception as e:
        print(f"Note on Telegram sync: {e}")

def send_telegram_broadcast(chat_id: str, broadcast_data: dict, audio_url: str):
    """Pushes news text and audio file directly to Telegram chat ID."""
    if not chat_id or str(chat_id).strip().lower() in ("null", "none", ""):
        return

    print(f"Sending broadcast to Telegram Chat ID: {chat_id}...")

    formatted_points = []
    for p in broadcast_data.get("summary_points", []):
        if isinstance(p, dict):
            headline = p.get("headline", "")
            src = p.get("source", "")
            formatted_points.append(f"• **[{src}]** {headline}" if src else f"• {headline}")
        else:
            formatted_points.append(f"• {p}")
            
    points_text = "\n".join(formatted_points)
    message = f"🎙️ **AI {broadcast_data['slot'].upper()} BROADCAST** 🎙️\n\n" \
              f"📢 **{broadcast_data['title']}**\n\n" \
              f"📋 **Key Bullet Summaries:**\n{points_text}\n\n" \
              f"🎧 Play audio directly below:"
              
    text_url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
    try:
        requests.post(text_url, json={"chat_id": chat_id, "text": message, "parse_mode": "Markdown"})
    except Exception as e:
        print(f"Failed to send Telegram message: {e}")
    
    audio_send_url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendAudio"
    try:
        requests.post(audio_send_url, json={
            "chat_id": chat_id, 
            "audio": audio_url,
            "title": f"{broadcast_data['slot'].capitalize()} news",
            "caption": "AI News Audio Narrator"
        })
        print(f"✅ Telegram push sent successfully to {chat_id}!")
    except Exception as e:
        print(f"Failed to send Telegram audio: {e}")

# -------------------------------------------------------------
# 6. MAIN SCHEDULER & DISPATCHER RUNNER
# -------------------------------------------------------------
def dispatch_slot_broadcast(slot: str):
    """Collects news, generates AI broadcast, saves to database, and triggers Telegram alerts."""
    print(f"[{datetime.datetime.now().isoformat()}] Starting Broadcaster run for {slot} slot...")
    
    # 0. Sync new user Telegram chat IDs prior to broadcast dispatch
    sync_telegram_chat_ids()

    # 1. Generate Broadcast content
    broadcast_data = generate_ai_broadcast(slot)
    
    # Pop source_articles off broadcast_data so broadcasts table insert is unaffected
    source_articles = broadcast_data.pop("source_articles", [])
    
    # 2. Convert to TTS Audio & upload
    audio_url = convert_text_to_audio_and_save(broadcast_data)
    
    # 3. Save broadcast row into Supabase matching exact table schema
    now = datetime.datetime.now()
    date_str = now.strftime("%Y-%m-%d")
    date_label = now.strftime("%B %d, %Y")
    time_label = now.strftime("%I:%M %p")
    
    slot_lower = broadcast_data["slot"].lower()
    slot_label = "Morning Broadcast" if "morning" in slot_lower else (
        "Noon Broadcast" if "noon" in slot_lower else "Evening Broadcast"
    )
    
    # Format summary_points array of strings for Supabase TEXT[]
    raw_pts = broadcast_data.get("summary_points", [])
    formatted_summary_array = []
    if isinstance(raw_pts, str):
        formatted_summary_array = [p.strip() for p in raw_pts.split("\n") if p.strip()]
    elif isinstance(raw_pts, list):
        for item in raw_pts:
            if isinstance(item, dict):
                hl = item.get("headline", "")
                sc = item.get("source", "")
                formatted_summary_array.append(f"[{sc}] {hl}" if sc else hl)
            else:
                formatted_summary_array.append(str(item))
                
    record = {
        "title": broadcast_data["title"],
        "summary_points": formatted_summary_array,
        "full_text": broadcast_data["full_text"],
        "slot": broadcast_data["slot"],
        "slot_label": slot_label,
        "time_label": time_label,
        "date_str": date_str,
        "date_label": date_label,
        "audio_url": audio_url,
        "audio_duration": "5:00"
    }
    
    broadcast_id = None
    print("Inserting broadcast into Supabase table 'broadcasts'...")
    if supabase:
        try:
            res = supabase.table("broadcasts").insert(record).execute()
            print("✅ Successfully inserted row into 'broadcasts' table:", res)
            if res and res.data and len(res.data) > 0:
                broadcast_id = res.data[0].get("id")
        except Exception as e:
            print(f"❌ Failed to insert row into 'broadcasts' table: {e}")

    # 4. Batch insert raw articles into broadcast_articles table
    if broadcast_id and source_articles and supabase:
        article_rows = [
            {
                "broadcast_id": broadcast_id,
                "rank": idx + 1,
                "source": a.get("source", "Unknown"),
                "title": a.get("title", ""),
                "summary": re.sub('<[^<]+?>', '', a.get("summary", ""))[:500],
                "link": a.get("link", "")
            }
            for idx, a in enumerate(source_articles)
        ]
        try:
            supabase.table("broadcast_articles").insert(article_rows).execute()
            print(f"✅ Successfully inserted {len(article_rows)} articles into 'broadcast_articles' table!")
        except Exception as e:
            print(f"⚠️ Failed to insert rows into 'broadcast_articles' table: {e}")

    # 5. Fetch all users and push Telegram alerts
    if supabase:
        try:
            users = []
            try:
                res = supabase.table("users").select("name, telegram_chat_id").execute()
                users = res.data if res and res.data else []
            except Exception:
                res = supabase.table("profiles").select("name, telegram_chat_id").execute()
                users = res.data if res and res.data else []
                
            for user in users:
                chat_id = user.get("telegram_chat_id")
                if chat_id and str(chat_id).strip().lower() not in ("null", "none", ""):
                    send_telegram_broadcast(chat_id, broadcast_data, audio_url)
        except Exception as e:
            print(f"Error notifying users: {e}")

# Alias for backwards compatibility
run_rss_pipeline = dispatch_slot_broadcast

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1].strip():
        slot_arg = sys.argv[1].strip().lower()
        print(f"🚀 Running manual/GitHub Action trigger for slot: {slot_arg}")
        dispatch_slot_broadcast(slot_arg)
        sys.exit(0)

    print("AI News Broadcaster Started.")
    
    if not HAS_APSCHEDULER:
        print("⚠️ APScheduler package not found. Running single broadcast run for 'morning'...")
        dispatch_slot_broadcast("morning")
        sys.exit(0)

    print("Initializing APScheduler background daemon...")
    scheduler = BlockingScheduler()
    
    scheduler.add_job(lambda: dispatch_slot_broadcast("morning"), 'cron', hour='6-9', minute='0')
    scheduler.add_job(lambda: dispatch_slot_broadcast("noon"), 'cron', hour='12-15', minute='0')
    scheduler.add_job(lambda: dispatch_slot_broadcast("evening"), 'cron', hour='19-22', minute='0')
    
    try:
        scheduler.start()
    except (KeyboardInterrupt, SystemExit):
        pass
