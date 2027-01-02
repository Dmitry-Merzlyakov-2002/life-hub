/* MONOLITH v5.86 — 3 × 7 News Matrix Worker.
   Cloudflare Workers Free Tier: budget below 50 subrequests per invocation. */

export const NEWS_REGIONS = Object.freeze([
  Object.freeze({ id: "world", title: "Мир", label: "World", locale: "en-US", gl: "US", ceid: "US:en" }),
  Object.freeze({ id: "serbia", title: "Сербия", label: "Srbija", locale: "sr", gl: "RS", ceid: "RS:sr" }),
  Object.freeze({ id: "russia", title: "Россия", label: "Россия", locale: "ru", gl: "RU", ceid: "RU:ru" })
]);

export const NEWS_TOPICS = Object.freeze([
  Object.freeze({ id: "ai", title: "ИИ", pill: "ИИ" }),
  Object.freeze({ id: "tech", title: "Технологии", pill: "Техно" }),
  Object.freeze({ id: "science", title: "Наука", pill: "Наука" }),
  Object.freeze({ id: "economy", title: "Экономика", pill: "Эконом" }),
  Object.freeze({ id: "biotech", title: "Биотех / Медицина", pill: "Биотех" }),
  Object.freeze({ id: "culture", title: "Культура", pill: "Культура" }),
  Object.freeze({ id: "unexpected", title: "Неожиданное", pill: "Неожид." })
]);

export const NEWS_MATRIX_CELLS = Object.freeze(NEWS_REGIONS.flatMap(region =>
  NEWS_TOPICS.map(topic => Object.freeze({
    cellId: `${region.id}:${topic.id}`,
    regionId: region.id,
    topicId: topic.id,
    regionTitle: region.title,
    topicTitle: topic.title
  }))
));

export const NEWS_MATRIX_MAX_PER_CELL = 5;
export const NEWS_CACHE_TTL_SECONDS = 900;
export const NEWS_MAX_SUBREQUESTS = 50;
export const GDELT_MAXRECORDS = 75;
export const GDELT_TIMESPAN = "24h";
export const GDELT_TIMEOUT_MS = 4000;

export const NEWS_AUTHORITY_TIERS = Object.freeze({
  /* v5.95 (4): первый эшелон — издания, которые сами проверяют факты.
     Bloomberg, NYT, Guardian и Forbes подняты из второго эшелона; развлекательные
     и справочные издания выведены в третий и в выборку по умолчанию не попадают. */
  tier1: Object.freeze([
    "reuters.com", "bbc.com", "bbc.co.uk", "apnews.com", "ft.com", "economist.com",
    "bloomberg.com", "nytimes.com", "theguardian.com",
    "nature.com", "science.org", "quantamagazine.org", "technologyreview.com",
    "arstechnica.com", "wired.com", "statnews.com", "n1info.rs", "danas.rs", "rts.rs",
    "nova.rs", "balkaninsight.com", "politika.rs", "vreme.com", "kommersant.ru",
    "rbc.ru", "vedomosti.ru", "interfax.ru", "tass.ru", "forbes.ru", "nplus1.ru", "habr.com",
    "biomolecula.ru", "naked-science.ru", "meduza.io", "novayagazeta.eu", "themoscowtimes.com"
  ]),
  tier2: Object.freeze([
    "washingtonpost.com", "npr.org", "cnn.com",
    "aljazeera.com", "dw.com", "france24.com", "euronews.com",
    "cnbc.com", "theverge.com", "techcrunch.com", "sciencedaily.com", "newscientist.com",
    "phys.org", "space.com", "nasa.gov", "esa.int", "smithsonianmag.com",
    "b92.net", "PC Press", "biznis.rs", "ekapija.com",
    "nedeljnik.rs", "startit.rs", "netokracija.rs", "klima101.rs",
    "cnews.ru", "vc.ru", "fontanka.ru", "lenta.ru",
    "sputnikportal.rs", "rt.com", "iz.ru", "rg.ru", "ria.ru"
  ]),
  /* v5.95 (4): третий эшелон — городская хроника и развлечения. Материалы
     остаются доступны, но в утреннюю тройку и в выборку по умолчанию не идут. */
  tier3: Object.freeze([
    "atlasobscura.com", "variety.com", "dtf.ru",
    "kurir.rs", "informer.rs", "blic.rs", "telegraf.rs", "style.rbc.ru"
  ]),
  weights: Object.freeze({ tier1: 2.35, tier2: 1.0, unknown: 0.35 })
});

const AUTHORITY_NAMES = Object.freeze({
  reuters: "reuters.com", bbc: "bbc.com", "bbc news": "bbc.com", ap: "apnews.com",
  "associated press": "apnews.com", guardian: "theguardian.com", "the guardian": "theguardian.com",
  ft: "ft.com", "financial times": "ft.com", economist: "economist.com", nature: "nature.com",
  science: "science.org", quanta: "quantamagazine.org", "mit technology review": "technologyreview.com",
  "ars technica": "arstechnica.com", wired: "wired.com", stat: "statnews.com", "stat news": "statnews.com",
  n1: "n1info.rs", danas: "danas.rs", rts: "rts.rs", nova: "nova.rs", "balkan insight": "balkaninsight.com",
  politika: "politika.rs", vreme: "vreme.com", b92: "b92.net", blic: "blic.rs", telegraf: "telegraf.rs",
  "коммерсантъ": "kommersant.ru", коммерсант: "kommersant.ru", рбк: "rbc.ru", rbc: "rbc.ru",
  ведомости: "vedomosti.ru", интерфакс: "interfax.ru", тасс: "tass.ru", "n+1": "nplus1.ru",
  habr: "habr.com", хабр: "habr.com", meduza: "meduza.io", "meduza.io": "meduza.io",
  "новая газета": "novayagazeta.eu", "the moscow times": "themoscowtimes.com", "moscow times": "themoscowtimes.com"
});

/* 60–90 curated outlets. The worker samples this pool within its subrequest budget. */
export const NEWS_CURATED_FEEDS = Object.freeze([
  /* World — 30 */
  { name: "Reuters World", url: "https://feeds.reuters.com/reuters/worldNews", region: "world", tier: 1 },
  { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", region: "world", tier: 1 },
  { name: "BBC Technology", url: "https://feeds.bbci.co.uk/news/technology/rss.xml", region: "world", tier: 1 },
  { name: "BBC Science", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", region: "world", tier: 1 },
  { name: "AP Top News", url: "https://rsshub.app/apnews/topics/apf-topnews", region: "world", tier: 1 },
  { name: "The Guardian World", url: "https://www.theguardian.com/world/rss", region: "world", tier: 2 },
  { name: "The Guardian Tech", url: "https://www.theguardian.com/uk/technology/rss", region: "world", tier: 2 },
  { name: "The Guardian Science", url: "https://www.theguardian.com/science/rss", region: "world", tier: 2 },
  { name: "The Guardian Culture", url: "https://www.theguardian.com/culture/rss", region: "world", tier: 2 },
  { name: "Financial Times World", url: "https://www.ft.com/world?format=rss", region: "world", tier: 1 },
  { name: "The Economist", url: "https://www.economist.com/latest/rss.xml", region: "world", tier: 1 },
  { name: "Nature News", url: "https://www.nature.com/nature.rss", region: "world", tier: 1 },
  { name: "Science News", url: "https://www.science.org/rss/news_current.xml", region: "world", tier: 1 },
  { name: "Quanta Magazine", url: "https://www.quantamagazine.org/feed/", region: "world", tier: 1 },
  { name: "MIT Technology Review", url: "https://www.technologyreview.com/feed/", region: "world", tier: 1 },
  { name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index", region: "world", tier: 1 },
  { name: "Wired", url: "https://www.wired.com/feed/rss", region: "world", tier: 1 },
  { name: "STAT News", url: "https://www.statnews.com/feed/", region: "world", tier: 1 },
  { name: "NPR World", url: "https://feeds.npr.org/1004/rss.xml", region: "world", tier: 2 },
  { name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", region: "world", tier: 2 },
  { name: "DW World", url: "https://rss.dw.com/rdf/rss-en-world", region: "world", tier: 2 },
  { name: "France 24", url: "https://www.france24.com/en/rss", region: "world", tier: 2 },
  { name: "Euronews", url: "https://www.euronews.com/rss", region: "world", tier: 2 },
  { name: "Bloomberg", url: "https://feeds.bloomberg.com/markets/news.rss", region: "world", tier: 2 },
  { name: "CNBC", url: "https://www.cnbc.com/id/100003114/device/rss/rss.html", region: "world", tier: 2 },
  { name: "The Verge", url: "https://www.theverge.com/rss/index.xml", region: "world", tier: 2 },
  { name: "TechCrunch", url: "https://techcrunch.com/feed/", region: "world", tier: 2 },
  { name: "New Scientist", url: "https://www.newscientist.com/feed/home/", region: "world", tier: 2 },
  { name: "Phys.org", url: "https://phys.org/rss-feed/", region: "world", tier: 2 },
  { name: "Smithsonian", url: "https://www.smithsonianmag.com/rss/latest_articles/", region: "world", tier: 2 },
  { name: "The New York Times World", url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", region: "world", tier: 2 },
  { name: "The Washington Post World", url: "https://feeds.washingtonpost.com/rss/world", region: "world", tier: 2 },
  { name: "CNN World", url: "https://rss.cnn.com/rss/edition_world.rss", region: "world", tier: 2 },
  { name: "ScienceDaily", url: "https://www.sciencedaily.com/rss/top/science.xml", region: "world", tier: 2 },
  { name: "Space.com", url: "https://www.space.com/feeds/all", region: "world", tier: 2 },
  { name: "NASA", url: "https://www.nasa.gov/rss/dyn/breaking_news.rss", region: "world", tier: 2 },
  { name: "ESA", url: "https://www.esa.int/rssfeed/Our_Activities/Space_News", region: "world", tier: 2 },
  { name: "Atlas Obscura", url: "https://www.atlasobscura.com/feeds/latest", region: "world", tier: 3 },
  { name: "Variety", url: "https://variety.com/feed/", region: "world", tier: 3 },
  { name: "Reuters Technology", url: "https://feeds.reuters.com/reuters/technologyNews", region: "world", tier: 1 },
  /* Serbia — 24 */
  { name: "N1 Serbia", url: "https://n1info.rs/feed/", region: "serbia", tier: 1 },
  { name: "Danas", url: "https://danas.rs/feed/", region: "serbia", tier: 1 },
  { name: "RTS", url: "https://www.rts.rs/page/stories/ci/rss/1.xml", region: "serbia", tier: 1 },
  { name: "Nova.rs", url: "https://nova.rs/feed/", region: "serbia", tier: 1 },
  { name: "Balkan Insight", url: "https://balkaninsight.com/feed/", region: "serbia", tier: 1 },
  { name: "Politika", url: "https://www.politika.rs/rss", region: "serbia", tier: 1 },
  { name: "Vreme", url: "https://www.vreme.com/feed/", region: "serbia", tier: 1 },
  { name: "Benchmark.rs", url: "https://www.benchmark.rs/feed/", region: "serbia", tier: 2 },
  { name: "021.rs", url: "https://pcpress.rs/feed/", region: "serbia", tier: 2 },
  { name: "Blic", url: "https://www.blic.rs/rss/vesti", region: "serbia", tier: 3 },
  { name: "Telegraf", url: "https://www.telegraf.rs/rss/vesti", region: "serbia", tier: 3 },
  { name: "Astronomski magazin", url: "https://www.astronomija.org.rs/index.php?format=feed&type=rss", region: "serbia", tier: 2 },
  { name: "Kurir", url: "https://www.kurir.rs/rss/vesti", region: "serbia", tier: 3 },
  { name: "Biznis.rs", url: "https://biznis.rs/feed/", region: "serbia", tier: 2 },
  { name: "Elementarijum CPN", url: "https://elementarium.cpn.rs/feed/", region: "serbia", tier: 2 },
  { name: "Nedeljnik", url: "https://www.nedeljnik.rs/feed/", region: "serbia", tier: 2 },
  { name: "Startit", url: "https://startit.rs/feed/", region: "serbia", tier: 2 },
  { name: "Netokracija", url: "https://www.netokracija.rs/feed", region: "serbia", tier: 2 },
  { name: "Klima101", url: "https://klima101.rs/feed/", region: "serbia", tier: 2 },
  { name: "eKlinika", url: "https://eklinika.telegraf.rs/rss", region: "serbia", tier: 2 },
  { name: "Nova Zdravlje", url: "https://nova.rs/magazin/zdravlje/feed/", region: "serbia", tier: 2 },
  { name: "N1 Kultura", url: "https://n1info.rs/kultura/feed/", region: "serbia", tier: 2 },
  { name: "Peščanik", url: "https://pescanik.net/feed/", region: "serbia", tier: 2 },
  { name: "Mašina", url: "https://masina.rs/feed/", region: "serbia", tier: 2 },
  /* Russia — 24 */
  { name: "Kommersant", url: "https://www.kommersant.ru/RSS/news.xml", region: "russia", tier: 1 },
  { name: "RBC", url: "https://rssexport.rbc.ru/rbcnews/news/30/full.rss", region: "russia", tier: 1 },
  { name: "Vedomosti", url: "https://www.vedomosti.ru/rss/news", region: "russia", tier: 1 },
  { name: "Interfax", url: "https://www.interfax.ru/rss.asp", region: "russia", tier: 1 },
  { name: "TASS", url: "https://tass.ru/rss/v2.xml", region: "russia", tier: 1 },
  { name: "N+1", url: "https://nplus1.ru/rss", region: "russia", tier: 1 },
  { name: "Habr", url: "https://habr.com/ru/rss/news/?fl=ru", region: "russia", tier: 1 },
  { name: "Biomolecula", url: "https://biomolecula.ru/rss", region: "russia", tier: 1 },
  { name: "Naked Science", url: "https://naked-science.ru/rss.xml", region: "russia", tier: 1 },
  { name: "Meduza", url: "https://meduza.io/rss/all", region: "russia", tier: 1 },
  { name: "Novaya Gazeta Europe", url: "https://novayagazeta.eu/feed", region: "russia", tier: 1 },
  { name: "The Moscow Times", url: "https://www.themoscowtimes.com/rss/news", region: "russia", tier: 1 },
  { name: "Forbes Russia", url: "https://www.forbes.ru/rss", region: "russia", tier: 2 },
  { name: "CNews", url: "https://www.cnews.ru/inc/rss/news.xml", region: "russia", tier: 2 },
  { name: "VC.ru", url: "https://vc.ru/rss", region: "russia", tier: 2 },
  { name: "Fontanka", url: "https://www.fontanka.ru/fontanka.rss", region: "russia", tier: 2 },
  { name: "Lenta", url: "https://lenta.ru/rss/news", region: "russia", tier: 2 },
  { name: "DTF", url: "https://dtf.ru/rss", region: "russia", tier: 3 },
  { name: "RT Russian", url: "https://russian.rt.com/rss", region: "russia", tier: 2 },
  { name: "Izvestia", url: "https://iz.ru/xml/rss/all.xml", region: "russia", tier: 2 },
  { name: "Rossiyskaya Gazeta", url: "https://rg.ru/xml/index.xml", region: "russia", tier: 2 },
  { name: "RIA Novosti", url: "https://ria.ru/export/rss2/archive/index.xml", region: "russia", tier: 2 },
  { name: "Kommersant Science", url: "https://www.kommersant.ru/RSS/section-science.xml", region: "russia", tier: 1 },
  { name: "RBC Style", url: "https://style.rbc.ru/rss/", region: "russia", tier: 3 }
]);

/* v5.86 (P1-19): /feed ходит только к известным изданиям — воркер не открытый ретранслятор.
   Второй список повторяет домены NEWS_WORKER_RSS_FEEDS из приложения (это проверяет тест),
   третий — адреса, на которые эти ленты перенаправляют. Свои домены добавляются
   переменной окружения EXTRA_FEED_HOSTS. */
const NEWS_CLIENT_FEED_HOSTS = [
  "021.rs", "3dnews.ru", "anthropic.com", "b92.net", "biopharmadive.com", "blog.google", "boingboing.net",
  "cnet.com", "deepmind.google", "engadget.com", "eurogamer.net", "euronews.rs", "feeds.a.dj.com",
  "feeds.ign.com", "feeds.marketwatch.com", "fiercebiotech.com", "finance.yahoo.com", "forbes.com",
  "gizmodo.com", "gsmarena.com", "hnrss.org", "hollywoodreporter.com", "iflscience.com", "investing.com",
  "kotaku.com", "livescience.com", "medicalnewstoday.com", "mentalfloss.com", "nejm.org", "nih.gov",
  "nme.com", "odditycentral.com", "openai.com", "pcgamer.com", "pitchfork.com", "polygon.com",
  "rollingstone.com", "thelancet.com", "venturebeat.com", "who.int", "zdnet.com"
];
const NEWS_FEED_REDIRECT_HOSTS = ["news.google.com", "feeds.content.dowjones.io", "russiatoday.ru", "bloomberg.com", "ign.com"];
const bareFeedHost = host => String(host || "").trim().toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
const NEWS_FEED_HOSTS = new Set([
  ...NEWS_CURATED_FEEDS.map(feed => new URL(feed.url).hostname),
  ...NEWS_CLIENT_FEED_HOSTS,
  ...NEWS_FEED_REDIRECT_HOSTS
].map(bareFeedHost));

export function isAllowedFeedUrl(value, env = {}) {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = bareFeedHost(url.hostname);
  if (NEWS_FEED_HOSTS.has(host)) return true;
  return String(env?.EXTRA_FEED_HOSTS || "").split(",").map(bareFeedHost).filter(Boolean).includes(host);
}

/* Адрес GitHub Pages приложения. Дополнительные — переменной ALLOWED_ORIGINS. */
export const NEWS_ALLOWED_ORIGINS = Object.freeze(["https://dmitry-merzlyakov-2002.github.io"]);
export function resolveAllowedOrigin(request, env = {}) {
  const origin = String(request?.headers?.get?.("origin") || "").trim();
  if (!origin) return "";
  if (NEWS_ALLOWED_ORIGINS.includes(origin)) return origin;
  if (String(env?.ALLOWED_ORIGINS || "").split(",").map(item => item.trim().replace(/\/+$/, "")).includes(origin)) return origin;
  return /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(origin) ? origin : "";
}

/* Скользящее окно на изолят: дешёвая защита от случайного или чужого потока. */
export const NEWS_RATE_LIMIT = 60;
export const NEWS_RATE_WINDOW_MS = 60000;
const NEWS_RATE_MAX_KEYS = 5000;
const newsRateHits = new Map();
export function checkNewsRateLimit(ip, now = Date.now(), store = newsRateHits) {
  const key = String(ip || "").trim();
  if (!key) return { ok: true, retryAfter: 0 };
  const floor = now - NEWS_RATE_WINDOW_MS;
  const hits = (store.get(key) || []).filter(stamp => stamp > floor);
  if (hits.length >= NEWS_RATE_LIMIT) {
    store.set(key, hits);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((hits[0] + NEWS_RATE_WINDOW_MS - now) / 1000)) };
  }
  hits.push(now);
  store.set(key, hits);
  if (store.size > 1000) {
    for (const [other, list] of store) if (!(list[list.length - 1] > floor)) store.delete(other);
    while (store.size > NEWS_RATE_MAX_KEYS) store.delete(store.keys().next().value);
  }
  return { ok: true, retryAfter: 0 };
}

export const NEWS_WORKER_VERSION = "5.95";

const GOOGLE_TOPIC_QUERIES = Object.freeze({
  world: Object.freeze({
    ai: "artificial intelligence OR OpenAI OR Anthropic OR DeepMind",
    tech: "technology OR software OR semiconductor OR chips",
    science: "science OR research OR physics OR space",
    economy: "economy OR markets OR inflation OR trade",
    biotech: "biotech OR medicine OR clinical trial OR health",
    culture: "culture OR arts OR film OR music",
    unexpected: "unexpected discovery OR bizarre OR mystery"
  }),
  serbia: Object.freeze({
    ai: "(Serbia OR Srbija) AND (artificial intelligence OR AI OR veštačka inteligencija)",
    tech: "(Serbia OR Srbija) AND (technology OR tehnologija OR software OR chips)",
    science: "(Serbia OR Srbija) AND (science OR nauka OR research OR istraživanje)",
    economy: "(Serbia OR Srbija) AND (economy OR ekonomija OR inflation OR inflacija)",
    biotech: "(Serbia OR Srbija) AND (biotech OR medicine OR medicina OR health OR zdravlje)",
    culture: "(Serbia OR Srbija) AND (culture OR kultura OR film OR music OR muzika)",
    unexpected: "(Serbia OR Srbija) AND (unexpected OR bizarno OR mystery OR otkriće)"
  }),
  russia: Object.freeze({
    ai: "искусственный интеллект OR ИИ OR нейросеть OR OpenAI",
    tech: "технологии OR софт OR чипы OR полупроводники",
    science: "наука OR исследование OR физика OR космос",
    economy: "экономика OR рынки OR инфляция OR торговля",
    biotech: "биотех OR медицина OR клинические испытания OR здоровье",
    culture: "культура OR искусство OR кино OR музыка",
    unexpected: "неожиданное OR странное OR загадка OR открытие"
  })
});

const STOP_WORDS = new Set(["the","and","for","with","from","that","this","are","was","were","has","have","will","new","news","after","before","over","into","about","его","она","они","это","как","что","для","или","при","над","под","после","перед","новости","после","более","может","были","будет","свой","свои","своих","The","AND","OR"]);

function normalizeNewsText(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}
function decodeEntities(value) {
  const text = String(value || "");
  return text
    .replace(/&#(\d+);/g, (_, code) => { try { return String.fromCodePoint(Number(code)); } catch { return ""; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => { try { return String.fromCodePoint(parseInt(code, 16)); } catch { return ""; } })
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function trimToCompleteSentence(value, max = 180) {
  const text = normalizeNewsText(value);
  const limit = Math.max(24, Number(max) || 180);
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit + 1);
  const cut = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "), slice.lastIndexOf("; "));
  if (cut >= Math.floor(limit * 0.55)) return slice.slice(0, cut + 1).trim();
  const word = slice.lastIndexOf(" ");
  return `${slice.slice(0, word > 20 ? word : limit).trim()}…`;
}
export function stripPublisherSuffix(title, source = "") {
  const text = normalizeNewsText(title);
  const name = normalizeNewsText(source);
  if (!text) return "";
  const parts = text.split(/\s+[|—-]\s+/);
  if (parts.length > 1) {
    const tail = parts[parts.length - 1].trim();
    if (tail.length <= 42 && (!name || name.toLowerCase().includes(tail.toLowerCase()) || tail.toLowerCase().includes(name.toLowerCase()) || /news|times|post|guardian|reuters|bbc|n1|danas|rts|nova|politika|kommersant|rbc|tass|meduza/i.test(tail))) {
      return parts.slice(0, -1).join(" — ").trim();
    }
  }
  return text;
}
function newsSourceDomain(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return url.hostname.toLowerCase().replace(/^www\./, "").slice(0, 80);
  } catch { return ""; }
}
function stripTrackingParams(rawUrl) {
  const text = String(rawUrl || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    if (!/^https?:$/.test(url.protocol)) return "";
    const drop = [];
    for (const key of url.searchParams.keys()) {
      if (/^(utm_source|utm_medium|utm_campaign|utm_term|utm_content|utm_id|utm_name|at_medium|at_campaign|mc_cid|mc_eid|pk_campaign|mtm_source|hsa_)/i.test(key) || /^(gclid|fbclid|yclid|msclkid|igshid|srsltid|ocid|cmpid|ref|referrer|source|spm|trk|si)$/i.test(key)) drop.push(key);
    }
    for (const key of drop) url.searchParams.delete(key);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.toString();
  } catch { return ""; }
}
function decodeGoogleNewsLink(rawUrl) {
  const text = String(rawUrl || "");
  const match = text.match(/news\.google\.com\/(?:rss\/)?articles\/([A-Za-z0-9_-]+)/);
  if (!match) return "";
  let token = match[1].replace(/-/g, "+").replace(/_/g, "/");
  while (token.length % 4) token += "=";
  try {
    const binary = atob(token);
    const found = binary.match(/https?:\/\/[^\s"'<>\\]+/);
    if (!found) return "";
    return stripTrackingParams(decodeURIComponent(found[0]));
  } catch { return ""; }
}
export function resolveRealNewsUrl(rawUrl, sourceUrl = "") {
  const text = String(rawUrl || "").trim();
  if (!text) return "";
  const decoded = decodeGoogleNewsLink(text);
  if (decoded) return decoded;
  if (/^https?:\/\//i.test(text)) return stripTrackingParams(text);
  if (sourceUrl) {
    try { return stripTrackingParams(new URL(text, sourceUrl).toString()); } catch { return ""; }
  }
  return "";
}
export function canonicalNewsUrl(rawUrl) {
  const clean = stripTrackingParams(rawUrl);
  if (!clean) return "";
  try {
    const url = new URL(clean);
    url.search = "";
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "").toLowerCase();
    return url.toString();
  } catch { return ""; }
}
function newsParseTime(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const text = String(value || "").trim();
  if (!text) return NaN;
  const stamp = Date.parse(text);
  return Number.isFinite(stamp) ? stamp : NaN;
}
function clampNewsPublishedAt(value, now = Date.now()) {
  const stamp = newsParseTime(value);
  if (!Number.isFinite(stamp) || stamp <= 0) return "";
  return new Date(Math.min(stamp, now + 60000)).toISOString();
}
function newsSignificantKeywords(value) {
  return [...new Set(String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/)
    .filter(word => word.length >= 3 && !STOP_WORDS.has(word)).slice(0, 18))];
}
function newsMatrixDomain(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  return raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].slice(0, 80);
}
function newsMatrixSourceDomain(item) {
  const url = stripTrackingParams(item?.url || item?.link || "");
  const fromUrl = url ? newsSourceDomain(url) : "";
  if (fromUrl) return fromUrl;
  const raw = newsMatrixDomain(item?.domain || item?.source || "");
  return AUTHORITY_NAMES[raw] || raw;
}
function newsMatrixTierFor(item) {
  const domain = newsMatrixSourceDomain(item);
  const source = String(item?.source || item?.publisher || "").toLowerCase().replace(/\s+/g, " ").trim();
  const hinted = AUTHORITY_NAMES[source] || "";
  const hosts = [domain, hinted].filter(Boolean);
  const inTier = tier => hosts.some(host => (NEWS_AUTHORITY_TIERS[tier] || []).some(base => host === base || host.endsWith(`.${base}`)));
  if (inTier("tier1")) return { tier: "tier1", weight: NEWS_AUTHORITY_TIERS.weights.tier1 };
  if (inTier("tier2")) return { tier: "tier2", weight: NEWS_AUTHORITY_TIERS.weights.tier2 };
  return { tier: "unknown", weight: NEWS_AUTHORITY_TIERS.weights.unknown };
}
/* v5.95 (4): штраф знает домен. Гороскопы, аниме, светская хроника, «куда
   сходить», обзоры гаджетов, промокоды и подборки гасятся до 0.12 и ниже. */
export const NEWS_PENALIZED_DOMAINS = Object.freeze([
  "atlasobscura.com", "variety.com", "dtf.ru",
  "kurir.rs", "informer.rs", "blic.rs", "telegraf.rs", "style.rbc.ru"
]);
function newsMatrixQualityPenalty(title, domain = "") {
  const text = String(title || "").toLowerCase();
  const host = newsMatrixDomain(domain) || String(domain || "").toLowerCase();
  if (host && NEWS_PENALIZED_DOMAINS.some(base => host === base || host.endsWith(`.${base}`))) return 0.1;
  if (/гороскоп|horoscope|астролог|знак зодиака/.test(text)) return 0.05;
  if (/аниме|манга|отаку|косплей|anime|manga|otaku|viz media|voice actor|cosplay/.test(text)) return 0.06;
  if (/селебрити|голливуд|реалити|reality show|kardashian|инстаграм|тикток|скандал\w*\s+звезд/.test(text)) return 0.08;
  if (/достопримечательн|туристическ|куда сходить|путеводител|atlas obscura|travel guide/.test(text)) return 0.1;
  if (/обзор\s+(смарт|телефон|ноутбук|наушник|проектор)|смарт-проектор|gadget\s+review|hands-on review/.test(text)) return 0.12;
  if (/промокод|promo code|coupon|скидк|распродаж|best deals|deal of the day/.test(text)) return 0.12;
  if (/top\s+\d+|best\s+\d+|лучшие\s+\d+|подборка|listicle|топ-\d+|топ \d+/.test(text)) return 0.12;
  if (/^(review|обзор)\s*:|\breview:/.test(text)) return 0.46;
  return 1;
}
function newsMatrixRecency(publishedAt, now) {
  const stamp = newsParseTime(publishedAt);
  if (!Number.isFinite(stamp) || stamp <= 0) return { factor: 0.55, horizonUsed: "7d", hours: 168 };
  const hours = Math.max(0, (now - stamp) / 3600000);
  if (hours <= 24) return { factor: 1, horizonUsed: "24h", hours };
  if (hours <= 72) return { factor: 0.82, horizonUsed: "72h", hours };
  if (hours <= 168) return { factor: 0.62, horizonUsed: "7d", hours };
  return { factor: 0.22, horizonUsed: "7d", hours };
}
function newsMatrixJaccard(a, b) {
  const left = new Set(Array.isArray(a) ? a : newsSignificantKeywords(a));
  const right = new Set(Array.isArray(b) ? b : newsSignificantKeywords(b));
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / Math.max(1, new Set([...left, ...right]).size);
}
function coverageNewsLabel(value) {
  const count = Math.max(0, Math.floor(Number(value) || 0));
  const mod10 = count % 10, mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "издание" : [2,3,4].includes(mod10) && ![12,13,14].includes(mod100) ? "издания" : "изданий";
  return `${count} ${word}`;
}
function newsMatrixWhyTop(cluster) {
  /* v5.66: никаких роботизированных причин — только честный охват. */
  if (cluster.coverageCount > 1) return `Подтверждено: ${coverageNewsLabel(cluster.coverageCount)}.`;
  return "";
}
function matrixCandidate(raw, now) {
  if (!raw || typeof raw !== "object") return null;
  const title = normalizeNewsText(raw.title || raw.headline || "").slice(0, 240);
  const url = stripTrackingParams(raw.url || raw.link || "");
  if (!title || !url) return null;
  const publishedAt = clampNewsPublishedAt(raw.publishedAt || raw.date || raw.seendate || "", now);
  return {
    ...raw,
    title,
    url,
    publishedAt,
    source: String(raw.source || raw.publisher || newsMatrixSourceDomain(raw) || "").slice(0, 120),
    domain: newsMatrixSourceDomain(raw),
    tokens: newsSignificantKeywords(title)
  };
}

export function scoreAndClusterNewsCandidates(candidates, { regionId = "world", topicId = "ai", now = Date.now() } = {}) {
  const stamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const rows = (Array.isArray(candidates) ? candidates : []).map(raw => matrixCandidate(raw, stamp)).filter(Boolean);
  const parent = rows.map((_, index) => index);
  const find = index => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== index) { const next = parent[index]; parent[index] = root; index = next; }
    return root;
  };
  const merge = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const canonicalA = canonicalNewsUrl(rows[i].url), canonicalB = canonicalNewsUrl(rows[j].url);
      if (canonicalA && canonicalA === canonicalB) { merge(i, j); continue; }
      if (rows[i].domain && rows[j].domain && rows[i].domain === rows[j].domain) continue;
      if (newsMatrixJaccard(rows[i].tokens, rows[j].tokens) >= 0.35) merge(i, j);
    }
  }
  const groups = new Map();
  rows.forEach((row, index) => {
    const root = find(index);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(row);
  });
  const clusters = [];
  for (const group of groups.values()) {
    const sorted = group.slice().sort((a, b) => {
      const authority = newsMatrixTierFor(b).weight - newsMatrixTierFor(a).weight;
      if (authority) return authority;
      return (newsParseTime(b.publishedAt) || 0) - (newsParseTime(a.publishedAt) || 0);
    });
    const representative = sorted[0];
    const domainSet = [...new Set(group.map(row => row.domain).filter(Boolean))];
    const coverageCount = Math.max(1, domainSet.length || group.length);
    const authorityScore = Math.max(...group.map(row => newsMatrixTierFor(row).weight));
    const recency = newsMatrixRecency(representative.publishedAt, stamp);
    const qualityPenalty = Math.min(...group.map(row => newsMatrixQualityPenalty(row.title, row.domain || row.source)));
    const coverageScore = 1 + Math.log2(Math.max(1, coverageCount));
    /* v5.95 (4): подтверждение двумя изданиями или флагманом первого эшелона
       добавляет весу четверть — так сюжет обгоняет одиночные заметки. */
    const corroborated = coverageCount >= 2 || authorityScore >= NEWS_AUTHORITY_TIERS.weights.tier1;
    const importanceScore = Number((coverageScore * authorityScore * recency.factor * qualityPenalty * (corroborated ? 1.25 : 1) * 10).toFixed(3));
    const corroboratingSources = domainSet
      .filter(domain => domain !== representative.domain)
      .sort((a, b) => newsMatrixTierFor({ url: `https://${b}/` }).weight - newsMatrixTierFor({ url: `https://${a}/` }).weight || a.localeCompare(b))
      .slice(0, 4);
    const cluster = {
      cellId: `${regionId}:${topicId}`,
      regionId, topicId, sphereId: regionId,
      title: trimToCompleteSentence(representative.title, 180),
      origTitle: String(representative.origTitle || representative.title || "").slice(0, 240),
      summary: normalizeNewsText(representative.summary || representative.details || "").slice(0, 600),
      details: normalizeNewsText(representative.details || "").slice(0, 900),
      source: representative.source || representative.domain || "",
      url: representative.url,
      publishedAt: representative.publishedAt,
      coverageCount,
      corroboratingSources,
      authorityScore: Number(authorityScore.toFixed(2)),
      coverageScore: Number(coverageScore.toFixed(2)),
      importanceScore,
      horizonUsed: recency.horizonUsed,
      qualityPenalty,
      _members: group.map(row => ({ title: row.title, url: row.url, domain: row.domain, source: row.source }))
    };
    cluster.whyTop = String(representative.whyTop || "").trim() || newsMatrixWhyTop(cluster, topicId);
    clusters.push(cluster);
  }
  clusters.sort((a, b) => b.importanceScore - a.importanceScore || (newsParseTime(b.publishedAt) || 0) - (newsParseTime(a.publishedAt) || 0));
  const top = clusters.slice(0, NEWS_MATRIX_MAX_PER_CELL);
  top.totalPoolScanned = rows.length;
  return top;
}

export function dedupeMatrixStories(stories) {
  const out = [];
  for (const story of Array.isArray(stories) ? stories : []) {
    if (!story || !story.url || !story.title) continue;
    const canonical = canonicalNewsUrl(story.url);
    const tokens = newsSignificantKeywords(story.title);
    const duplicate = out.some(kept => {
      if (canonical && canonical === canonicalNewsUrl(kept.url)) return true;
      return newsMatrixJaccard(tokens, newsSignificantKeywords(kept.title)) >= 0.35;
    });
    if (!duplicate) out.push(story);
  }
  return out;
}

export function dedupeMatrixCells(cells) {
  const list = Array.isArray(cells) ? cells : [];
  const ordered = [];
  for (const cell of list) {
    for (const story of Array.isArray(cell?.stories) ? cell.stories : []) ordered.push(story);
  }
  ordered.sort((a, b) => (Number(b.importanceScore) || 0) - (Number(a.importanceScore) || 0));
  const kept = new Set(dedupeMatrixStories(ordered));
  for (const cell of list) {
    if (Array.isArray(cell?.stories)) cell.stories = cell.stories.filter(story => kept.has(story));
  }
  return list;
}

export function buildGoogleNewsUrl(regionId, topicId, horizon = "1d") {
  const region = NEWS_REGIONS.find(item => item.id === regionId) || NEWS_REGIONS[0];
  const query = (GOOGLE_TOPIC_QUERIES[region.id] || GOOGLE_TOPIC_QUERIES.world)[topicId] || "";
  const when = ["1d", "3d", "7d"].includes(String(horizon)) ? String(horizon) : "1d";
  const q = `${query} when:${when}`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${encodeURIComponent(region.locale)}&gl=${encodeURIComponent(region.gl)}&ceid=${encodeURIComponent(region.ceid)}`;
}
export function buildGdeltUrl(regionId) {
  const region = NEWS_REGIONS.find(item => item.id === regionId) || NEWS_REGIONS[0];
  const query = region.id === "serbia"
    ? '(Serbia OR Srbija) (technology OR economy OR science OR culture)'
    : region.id === "russia"
      ? '(Russia OR Россия) (технологии OR экономика OR наука OR культура)'
      : '(world OR global) (technology OR science OR economy OR culture)';
  return `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=artlist&maxrecords=75&timespan=24h&format=json&sort=hybridrel`;
}
/* v5.80: английские ключи проверяются только целыми словами — иначе «start»
   давал «art», а «embankment» — «bank». Русские основы остаются подстроками:
   \b в JavaScript не понимает кириллицу. */
const NEWS_TOPIC_RULES = [
  ["biotech", /\b(?:biotech(?:nology)?|medicines?|medical|clinical|vaccines?|vaccination|health(?:care)?|genomes?|genomics?|pharma(?:ceuticals?)?|antibiotics?)\b|антибиот|antibiot|биотех|медицин|вакцин|здоров|геном|фарм|biotehnolog|medicin|vakcin|zdravlj|zdravstv|bolnic|lekar|klini\u010dk|klinik|farmac|genom|terapij|onkolog|kardiolog|epidemij|imunolog|hirurg|pacijent|ishran|vitamin|protein|virus|bakterij|lek(?:ov|ar)|\u0437\u0434\u0440\u0430\u0432\u0459|\u0431\u043e\u043b\u043d\u0438\u0446|\u043b\u0435\u043a\u0430\u0440|\u043f\u0430\u0446\u0438\u0458\u0435\u043d\u0442|\u0432\u0438\u0440\u0443\u0441/],
  ["ai", /\b(?:ai|openai|anthropics?|deepmind|artificial intelligence|llms?|(?:chat)?gpt)\b|искусственн|нейросет|openai|deepmind|chatgpt|deepseek|ve\u0161ta\u010dk[a-z\u010d\u0107\u0161\u017e\u0111]*\s+inteligencij|neuronsk|ma\u0161insk[a-z\u010d\u0107\u0161\u017e\u0111]*\s+u\u010denj|\u010detbot|\u0432\u0435\u0448\u0442\u0430\u0447\u043a[^\s]*\s+\u0438\u043d\u0442\u0435\u043b\u0438\u0433\u0435\u043d\u0446\u0438\u0458|\u043d\u0435\u0443\u0440\u043e\u043d\u0441\u043a/],
  ["economy", /\b(?:econom(?:y|ies|ic|ics|ists?)|markets?|inflation|financ(?:e|es|ial)|trad(?:e|es|ing|ers?)|bank(?:s|ing|ers?)?|wages?|salar(?:y|ies))\b|zarad[aeiu]|зарплат|\u0437\u0430\u0440\u0430\u0434[\u0430\u0435\u0438\u0443]|экономик|рынок|инфляц|финанс|торгов|банк|ekonom|privred|tr\u017ei\u0161t|inflacij|finans|trgovin|bankar|\bbank[aeui]\b|\bberz|investicij|\bbdp\b|\bdinar[a-z]*\b|poslovanj|preduze\u0107|\u0435\u043a\u043e\u043d\u043e\u043c|\u043f\u0440\u0438\u0432\u0440\u0435\u0434|\u0442\u0440\u0436\u0438\u0448\u0442|\u0438\u043d\u0444\u043b\u0430\u0446\u0438\u0458|\u0434\u0438\u043d\u0430\u0440|\u0431\u0434\u043f/],
  ["science", /\b(?:scien(?:ce|ces|tific|tists?)|research(?:ers?)?|physics|space(?:x|craft)?|astronom(?:y|er|ers|ical))\b|наук|исследован|физик|космос|астроном|nauk|nau\u010dn|istra\u017eiv|fizik|svemir|astronom|biolog|hemij|arheolog|laboratorij|otkri\u0107|teleskop|klimat|ekolog|planet|kvantn|\u043d\u0430\u0443\u0447\u043d|\u0438\u0441\u0442\u0440\u0430\u0436\u0438\u0432|\u0441\u0432\u0435\u043c\u0438\u0440|\u0431\u0438\u043e\u043b\u043e\u0433\u0438\u0458|\u043a\u043b\u0438\u043c\u0430\u0442/],
  ["culture", /\b(?:cultur(?:e|es|al)|films?|filmmakers?|music(?:al|ians?)?|arts?|artists?|artworks?|theat(?:re|er)s?|festivals?)\b|литератур|писател|(?:^|[^а-яё])роман(?:а|у|ом|е|ы|ов)?\s+(?:года|писател)|нов(?:ый|ого|ом)\s+роман(?:[^а-яё]|$)|roman\s+godine|культур|кино|музык|искусств|театр|kultur|pozori\u0161|muzik|muzi\u010d|umetn|izlo\u017eb|knji\u017eev|koncert|muzej|bioskop|glumac|glumic|reditelj|galerij|balet|predstav|festival|\u043f\u043e\u0437\u043e\u0440\u0438\u0448|\u0443\u043c\u0435\u0442\u043d|\u0438\u0437\u043b\u043e\u0436\u0431|\u043a\u045a\u0438\u0436\u0435\u0432|\u043a\u043e\u043d\u0446\u0435\u0440\u0442|\u043c\u0443\u0437\u0435\u0458|\u0431\u0430\u043b\u0435\u0442/],
  ["tech", /\b(?:(?:fin)?tech(?:nology|nologies|nological)?|software|chips?|chipmakers?|chipsets?|semiconductors?|gadgets?|internet|computers?|malware|ransomware|hackers?)\b|компьютер|техно|софт|чип|гаджет|интернет|tehnolog|softver|hardver|aplikacij|digitalizacij|digitaln|ra\u010dunar|kompjuter|startap|sajber|kibernet|procesor|\u010dipov|smartfon|telekom|elektronik|robotik|satelit|inovacij|programir|blok\u010dejn|\b(?:android|iphone|samsung|nvidia|huawei|xiaomi|kaspersky)\b|\u0441\u043e\u0444\u0442\u0432\u0435\u0440|\u0434\u0438\u0433\u0438\u0442\u0430\u043b|\u0440\u0430\u0447\u0443\u043d\u0430\u0440|\u0441\u0442\u0430\u0440\u0442\u0430\u043f|\u0441\u0430\u0458\u0431\u0435\u0440|\u0441\u043c\u0430\u0440\u0442\u0444\u043e\u043d/]
];
/* v5.86: «компьютерный вирус» — не медицина (то же правило, что в news.js). */
const NEWS_CYBER_VIRUS_RE = /(?:computer|cyber|kompjutersk[a-z]*|ra(?:č|c)unarsk[a-z]*)[\s-]+virus[a-z]*|(?:компьютерн|рачунарск)[а-яёј]*\s+вирус[а-яё]*|вирус[а-яё]*[\s-]+(?:вымогател|шифровальщик)[а-яё]*|malware|ransomware/g;
export function inferNewsTopic(text) {
  const value = String(text || "").toLowerCase();
  const withoutCyber = value.replace(NEWS_CYBER_VIRUS_RE, " ");
  const hit = NEWS_TOPIC_RULES.find(([topic, pattern]) => pattern.test(topic === "biotech" ? withoutCyber : value));
  if (hit) return hit[0];
  /* v5.78: «Неожиданное» — только явные диковинки (как NEWS_TOPIC_RELEVANCE.unexpected в news.js).
     Обычные новости без темы в ячейки не попадают. */
  if (/unexpected|(?:^|[^a-z])odd(?:ity|ities|ly)?(?:[^a-z]|$)|weird|bizarre|необычн|неожидан|рекорд|редк|находк|курьёз|курьез|загадк|феномен|впервые|удивит|neobičn/.test(value)) return "unexpected";
  return null;
}
function xmlBlocks(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "gi");
  let match;
  while ((match = re.exec(xml))) out.push(match[1]);
  return out;
}
function xmlValue(block, tag) {
  const match = String(block || "").match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  if (!match) return "";
  return normalizeNewsText(decodeEntities(match[1].replace(/^<!\[CDATA\[|\]\]>$/g, "")));
}
function xmlAttr(block, tag, attr) {
  const match = String(block || "").match(new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["'][^>]*>`, "i"));
  return match ? decodeEntities(match[1]) : "";
}
const CURATED_FEED_DEFAULT_TOPICS = Object.freeze({
  "Benchmark.rs": "tech", "PC Press": "tech", "Startit": "tech", "Netokracija": "tech",
  "Elementarijum CPN": "science", "Astronomski magazin": "science", "Klima101": "science",
  "eKlinika": "biotech", "Nova Zdravlje": "biotech", "N1 Kultura": "culture"
});
export function parseFeedXml(xml, { regionId = "world", topicId = "", defaultTopic = "", source = "" } = {}) {
  const text = String(xml || "");
  if (!text) return [];
  const items = xmlBlocks(text, "item").length ? xmlBlocks(text, "item") : xmlBlocks(text, "entry");
  const out = [];
  for (const block of items.slice(0, 40)) {
    const rawTitle = xmlValue(block, "title");
    const link = xmlValue(block, "link") || xmlAttr(block, "link", "href");
    const sourceName = xmlValue(block, "source") || source;
    const sourceUrl = xmlAttr(block, "source", "url") || "";
    const url = resolveRealNewsUrl(link, sourceUrl || "https://news.google.com/");
    const title = stripPublisherSuffix(rawTitle, sourceName);
    if (!title || !url) continue;
    const summary = normalizeNewsText(xmlValue(block, "description") || xmlValue(block, "summary") || xmlValue(block, "content")).slice(0, 420);
    const publishedAt = xmlValue(block, "pubDate") || xmlValue(block, "published") || xmlValue(block, "updated");
    out.push({
      title, origTitle: rawTitle, summary, details: "",
      source: sourceName || newsSourceDomain(sourceUrl) || newsSourceDomain(url),
      url, publishedAt,
      regionId, topicId: topicId || inferNewsTopic(`${title} ${summary}`) || defaultTopic || null,
      domain: newsSourceDomain(url) || newsSourceDomain(sourceUrl)
    });
  }
  return out;
}

function jsonResponse(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      ...extra
    }
  });
}
function textResponse(text, status = 200) {
  return new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}
function createBudget(limit = NEWS_MAX_SUBREQUESTS - 2) { return { left: Math.max(0, limit), used: 0 }; }
function createLimiter(max = 5) {
  let active = 0;
  const queue = [];
  const next = () => {
    while (active < max && queue.length) {
      const job = queue.shift();
      active += 1;
      Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { active -= 1; next(); });
    }
  };
  return fn => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}
async function fetchText(url, budget, timeoutMs = 8000, bucket = null, allowUrl = null) {
  if (!budget || budget.left <= 0) return "";
  budget.left -= 1;
  budget.used += 1;
  const ms = Math.max(1000, Number(timeoutMs) || 8000);
  const controller = new AbortController();
  let timer;
  let done = false;
  const record = status => {
    if (!bucket || done) return;
    done = true;
    const k = String(status);
    bucket.statuses[k] = (bucket.statuses[k] || 0) + 1;
  };
  if (bucket) bucket.req += 1;
  const timeoutPromise = new Promise(resolve => {
    timer = setTimeout(() => {
      try { controller.abort(); } catch { /* already aborted */ }
      record("timeout");
      resolve("");
    }, ms);
  });
  const workPromise = (async () => {
    try {
      let target = url;
      let response;
      for (let hop = 0; ; hop += 1) {
        response = await fetch(target, {
          signal: controller.signal,
          ...(allowUrl ? { redirect: "manual" } : {}),
          headers: {
            "user-agent": "MONOLITH-News-Matrix/5.86 (+https://monolith.local)",
            accept: "application/rss+xml, application/xml, application/json, text/xml, */*"
          }
        });
        if (!allowUrl || response.status < 300 || response.status >= 400) break;
        /* Перенаправление проверяется тем же списком, что и исходный адрес. */
        const location = response.headers.get("location");
        const next = location ? new URL(location, target).href : "";
        if (hop >= 3 || !next || !allowUrl(next)) break;
        try { await response.body?.cancel?.(); } catch { /* body already closed */ }
        target = next;
      }
      if (!response.ok) {
        record(response.status);
        try { await response.body?.cancel?.(); } catch { /* body already closed */ }
        return "";
      }
      record(response.status);
      const text = await response.text();
      if (bucket && text) bucket.ok += 1;
      return text;
    } catch {
      record("neterr");
      return "";
    }
  })();
  try {
    return await Promise.race([workPromise, timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}
function parseGdeltDate(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 14) return "";
  const stamp = Date.UTC(Number(digits.slice(0,4)), Number(digits.slice(4,6)) - 1, Number(digits.slice(6,8)), Number(digits.slice(8,10)), Number(digits.slice(10,12)), Number(digits.slice(12,14)));
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : "";
}
function parseGdeltArticles(text, regionId) {
  let data;
  try { data = JSON.parse(text); } catch { return []; }
  const rows = Array.isArray(data?.articles) ? data.articles : [];
  const out = [];
  for (const row of rows) {
    const title = normalizeNewsText(row?.title || "");
    const url = resolveRealNewsUrl(row?.url || "", row?.sourceurl || row?.url || "");
    if (!title || !url) continue;
    out.push({
      title, origTitle: title, summary: "", details: "", source: normalizeNewsText(row?.domain || newsSourceDomain(url)),
      url, publishedAt: parseGdeltDate(row?.seendate || ""), regionId,
      topicId: inferNewsTopic(`${title} ${row?.domain || ""}`), domain: newsSourceDomain(url)
    });
  }
  return out;
}
/* v5.95 (4): выборка сначала берёт первый эшелон и никогда не тянет третий.
   Ротация по seed осталась, но только внутри равных по авторитету изданий. */
function pickCuratedFeeds(regionId, limit, seed = 0) {
  const pool = NEWS_CURATED_FEEDS.filter(feed => feed.region === regionId && Number(feed.tier || 2) !== 3);
  if (!pool.length || limit <= 0) return [];
  const byTier = new Map();
  for (const feed of pool) {
    const tier = Number(feed.tier || 2);
    if (!byTier.has(tier)) byTier.set(tier, []);
    byTier.get(tier).push(feed);
  }
  const ordered = [];
  for (const tier of [...byTier.keys()].sort((left, right) => left - right)) {
    const group = byTier.get(tier);
    const offset = Math.abs(Math.floor(Number(seed) || 0)) % group.length;
    for (let i = 0; i < group.length; i += 1) ordered.push(group[(offset + i) % group.length]);
  }
  return ordered.slice(0, Math.min(limit, ordered.length));
}
function dedupeRawCandidates(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = canonicalNewsUrl(item?.url || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

async function googleLayer(region, budget, budgetCap, runFetch = null, bucket = null) {
  const t0 = Date.now();
  const doFetch = runFetch || ((u, ms) => fetchText(u, budget, ms, bucket));
  const first = await Promise.all(NEWS_TOPICS.map(async topic => {
    const xml = await doFetch(buildGoogleNewsUrl(region.id, topic.id, "1d"), 3000);
    return { topicId: topic.id, xml };
  }));
  const byTopic = new Map();
  const thin = [];
  for (const entry of first) {
    const rows = parseFeedXml(entry.xml, { regionId: region.id, topicId: entry.topicId });
    byTopic.set(entry.topicId, rows);
    if (rows.length < 4) thin.push(entry.topicId);
  }
  let widened = 0;
  const firstTotal = [...byTopic.values()].reduce((s, r) => s + r.length, 0);
  const wave3d = firstTotal > 0 ? thin.slice(0, Math.max(0, Math.min(budgetCap, budget.left - 2))) : [];
  if (wave3d.length) {
    widened += wave3d.length;
    const extra3 = await Promise.all(wave3d.map(async topicId => ({
      topicId,
      rows: parseFeedXml(await doFetch(buildGoogleNewsUrl(region.id, topicId, "3d"), 5000), { regionId: region.id, topicId })
    })));
    for (const item of extra3) {
      byTopic.set(item.topicId, dedupeRawCandidates([...byTopic.get(item.topicId), ...item.rows]));
    }
  }
  const stillThin = wave3d.filter(topicId => byTopic.get(topicId).length < 4);
  const leftCap = Math.max(0, Math.min(budgetCap - widened, budget.left - 2));
  const wave7d = stillThin.slice(0, leftCap);
  if (wave7d.length) {
    const extra7 = await Promise.all(wave7d.map(async topicId => ({
      topicId,
      rows: parseFeedXml(await doFetch(buildGoogleNewsUrl(region.id, topicId, "7d"), 5000), { regionId: region.id, topicId })
    })));
    for (const item of extra7) {
      byTopic.set(item.topicId, dedupeRawCandidates([...byTopic.get(item.topicId), ...item.rows]));
    }
  }
  const out = [...byTopic.values()].flat();
  if (bucket) { bucket.items = out.length; bucket.ms = Date.now() - t0; }
  return out;
}
async function gdeltLayer(region, budget, runFetch = null, bucket = null) {
  const t0 = Date.now();
  const doFetch = runFetch || ((u, ms) => fetchText(u, budget, ms, bucket));
  const text = await doFetch(buildGdeltUrl(region.id), GDELT_TIMEOUT_MS);
  const out = parseGdeltArticles(text, region.id);
  if (bucket) { bucket.items = out.length; bucket.ms = Date.now() - t0; }
  return out;
}
async function curatedLayer(region, budget, limit, runFetch = null, bucket = null) {
  const t0 = Date.now();
  const doFetch = runFetch || ((u, ms) => fetchText(u, budget, ms, bucket));
  const feeds = pickCuratedFeeds(region.id, limit, Math.floor(Date.now() / 3600000));
  const batches = await Promise.all(feeds.map(async feed => {
    const xml = await doFetch(feed.url, 4500);
    return parseFeedXml(xml, { regionId: region.id, source: feed.name, defaultTopic: CURATED_FEED_DEFAULT_TOPICS[feed.name] || "" });
  }));
  const out = batches.flat();
  if (bucket) { bucket.items = out.length; bucket.ms = Date.now() - t0; }
  return out;
}

export async function buildRegionMatrix(regionId, { budget = createBudget(), now = Date.now(), directLimit = 18, widenCap = 3, includeRaw = false } = {}) {
  const region = NEWS_REGIONS.find(item => item.id === regionId) || NEWS_REGIONS[0];
  const limiter = createLimiter(5);
  const makeBucket = () => ({ req: 0, ok: 0, items: 0, ms: 0, statuses: {} });
  const googleBucket = makeBucket();
  const gdeltBucket = makeBucket();
  const curatedBucket = makeBucket();
  const [curated, google, gdelt] = await Promise.all([
    curatedLayer(region, budget, directLimit, (u, ms) => limiter(() => fetchText(u, budget, ms, curatedBucket)), curatedBucket),
    googleLayer(region, budget, widenCap, (u, ms) => limiter(() => fetchText(u, budget, ms, googleBucket)), googleBucket),
    gdeltLayer(region, budget, (u, ms) => limiter(() => fetchText(u, budget, ms, gdeltBucket)), gdeltBucket)
  ]);
  const tRank = Date.now();
  const candidates = dedupeRawCandidates([...google, ...gdelt, ...curated].map(item => ({ ...item, regionId: region.id })));
  const cells = [];
  for (const topic of NEWS_TOPICS) {
    const pool = candidates.filter(item => item.topicId === topic.id);
    const ranked = scoreAndClusterNewsCandidates(pool, { regionId: region.id, topicId: topic.id, now });
    cells.push({
      cellId: `${region.id}:${topic.id}`,
      regionId: region.id,
      topicId: topic.id,
      title: NEWS_TOPICS.find(item => item.id === topic.id)?.title || topic.id,
      totalPoolScanned: pool.length,
      stories: ranked.slice(0, NEWS_MATRIX_MAX_PER_CELL)
    });
  }
  dedupeMatrixCells(cells);
  const rankMs = Date.now() - tRank;
  const outlets = new Set(candidates.map(item => item.domain || newsSourceDomain(item.url)).filter(Boolean));
  return {
    regionId: region.id,
    generatedAt: new Date(now).toISOString(),
    totalPoolScanned: candidates.length,
    outlets: outlets.size,
    subrequestsUsed: budget.used,
    layerStats: { google: googleBucket, gdelt: gdeltBucket, curated: curatedBucket, rankMs },
    cells,
    ...(includeRaw ? { candidates } : {})
  };
}

async function cachedJson(request, cacheKey, fresh, producer) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache && !fresh) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch { /* cache is best effort */ }
  }
  const response = await producer();
  if (cache && response.ok && response.headers.get("x-monolith-cacheable") !== "0") {
    try {
      const put = cache.put(cacheKey, response.clone());
      if (typeof put?.catch === "function") put.catch(() => {});
    } catch { /* cache is best effort */ }
  }
  return response;
}

async function handleMatrix(request, url) {
  const regionParam = String(url.searchParams.get("region") || "all").toLowerCase();
  const regionId = regionParam === "all" ? "all" : NEWS_REGIONS.some(item => item.id === regionParam) ? regionParam : "world";
  const fresh = url.searchParams.get("fresh") === "1";
  const cacheKey = new Request(`https://monolith-news-cache.internal/matrix?region=${regionId}&v=565`, { method: "GET" });
  return cachedJson(request, cacheKey, fresh, async () => {
    const budget = createBudget(NEWS_MAX_SUBREQUESTS - 2);
    const now = Date.now();
    let result;
    if (regionId === "all") {
      const regions = [];
      for (const region of NEWS_REGIONS) {
        regions.push(await buildRegionMatrix(region.id, { budget, now, directLimit: 6, widenCap: 1 }));
      }
      const cells = dedupeMatrixCells(regions.flatMap(entry => entry.cells));
      result = {
        regionId: "all", generatedAt: new Date(now).toISOString(),
        totalPoolScanned: regions.reduce((sum, entry) => sum + entry.totalPoolScanned, 0),
        outlets: new Set(regions.flatMap(entry => entry.cells.flatMap(cell => cell.stories.map(story => newsSourceDomain(story.url))))).size,
        cells, regions: regions.map(entry => ({ regionId: entry.regionId, totalPoolScanned: entry.totalPoolScanned, outlets: entry.outlets }))
      };
    } else {
      result = await buildRegionMatrix(regionId, { budget, now, directLimit: 24, widenCap: 3 });
    }
    return jsonResponse(result, 200, {
      "cache-control": `public, max-age=${NEWS_CACHE_TTL_SECONDS}`,
      "x-monolith-worker": NEWS_WORKER_VERSION,
      "x-monolith-subrequests": String(budget.used),
      "x-monolith-cacheable": Number(result?.totalPoolScanned) > 0 ? "1" : "0"
    });
  });
}

async function handleDigest(request, url) {
  const regionId = String(url.searchParams.get("region") || "world").toLowerCase();
  const region = NEWS_REGIONS.some(item => item.id === regionId) ? regionId : "world";
  const fresh = url.searchParams.get("fresh") === "1";
  const cacheKey = new Request(`https://monolith-news-cache.internal/digest?region=${region}&v=565`, { method: "GET" });
  return cachedJson(request, cacheKey, fresh, async () => {
    const budget = createBudget(NEWS_MAX_SUBREQUESTS - 2);
    const matrix = await buildRegionMatrix(region, { budget, now: Date.now(), directLimit: 18, widenCap: 2 });
    const items = matrix.cells.flatMap(cell => cell.stories.map(story => ({
      ...story,
      sphereId: story.sphereId || region,
      sphereLabel: NEWS_REGIONS.find(item => item.id === region)?.title || region,
      origin: "live-feed",
      direct: true
    })));
    return jsonResponse({
      items, cards: items, generatedAt: matrix.generatedAt,
      totalPoolScanned: matrix.totalPoolScanned, outlets: matrix.outlets,
      regionId: region, version: NEWS_WORKER_VERSION
    }, 200, { "cache-control": `public, max-age=${NEWS_CACHE_TTL_SECONDS}`, "x-monolith-worker": NEWS_WORKER_VERSION });
  });
}

async function handleFeed(request, url, env = {}) {
  if (request.method !== "POST") return jsonResponse({ error: "POST required", items: [] }, 405);
  let payload = null;
  try { payload = await request.json(); } catch { return jsonResponse({ error: "invalid json", items: [] }, 400); }
  const urls = Array.isArray(payload?.urls) ? payload.urls : [];
  const feeds = [...new Set(urls.map(value => String(value || "").trim()).filter(Boolean))].slice(0, 12);
  const rejected = feeds.filter(value => !isAllowedFeedUrl(value, env));
  if (rejected.length) {
    return jsonResponse({ ok: false, error: "feed host not allowed", rejected: rejected.map(value => value.slice(0, 200)), items: [] }, 403);
  }
  if (!feeds.length) return jsonResponse({ ok: true, items: [], generatedAt: new Date().toISOString(), version: NEWS_WORKER_VERSION });
  const limit = Math.max(1, Math.min(20, Number(payload?.limit) || 12));
  const budget = createBudget(14);
  const settled = await Promise.allSettled(feeds.map(async feedUrl => {
    const xml = await fetchText(feedUrl, budget, 7000, null, next => isAllowedFeedUrl(next, env));
    return parseFeedXml(xml, { regionId: "world", topicId: "" });
  }));
  const seen = new Set();
  const items = [];
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const item of result.value) {
      if (!item.url || seen.has(item.url)) continue;
      seen.add(item.url);
      items.push(item);
      if (items.length >= limit * feeds.length) break;
    }
  }
  return jsonResponse({
    ok: true, items: items.slice(0, limit * feeds.length), generatedAt: new Date().toISOString(),
    version: NEWS_WORKER_VERSION, feeds: feeds.length, subrequests: budget.used
  }, 200, { "cache-control": "no-store", "x-monolith-worker": NEWS_WORKER_VERSION });
}

async function handleTopic(request, url) {
  const query = String(url.searchParams.get("q") || "").slice(0, 160).trim();
  if (!query) return jsonResponse({ error: "q is required", items: [] }, 400);
  const fresh = url.searchParams.get("fresh") === "1";
  const cacheKey = new Request(`https://monolith-news-cache.internal/topic?q=${encodeURIComponent(query)}&v=565`, { method: "GET" });
  return cachedJson(request, cacheKey, fresh, async () => {
    const budget = createBudget(12);
    const searchUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:24h`)}&hl=ru&gl=RU&ceid=RU:ru`;
    const xml = await fetchText(searchUrl, budget, 9000);
    const items = parseFeedXml(xml, { regionId: "world", topicId: inferNewsTopic(query) }).slice(0, Math.max(1, Math.min(10, Number(url.searchParams.get("limit")) || 10)));
    return jsonResponse({ ok: true, items, query, generatedAt: new Date().toISOString(), version: NEWS_WORKER_VERSION }, 200, { "cache-control": `public, max-age=${NEWS_CACHE_TTL_SECONDS}` });
  });
}

async function routeNewsRequest(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" } });
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/feed") {
    try { return await handleFeed(request, url, env); } catch { return jsonResponse({ error: "feed failed", items: [] }, 500); }
  }
  if (!["GET", "HEAD"].includes(request.method)) return jsonResponse({ error: "method not allowed" }, 405);
  try {
    if (path === "/health" || path === "/") {
      return jsonResponse({
        ok: true, version: NEWS_WORKER_VERSION, matrix: NEWS_MATRIX_CELLS.length,
        regions: NEWS_REGIONS.length, topics: NEWS_TOPICS.length,
        curatedOutlets: NEWS_CURATED_FEEDS.length, maxSubrequests: NEWS_MAX_SUBREQUESTS,
        cacheTtlSeconds: NEWS_CACHE_TTL_SECONDS, layers: ["google-news", "gdelt", "tier1-rss"]
      });
    }
    if (path === "/matrix") return await handleMatrix(request, url);
    if (path === "/digest") return await handleDigest(request, url);
    if (path === "/topic") return await handleTopic(request, url);
    return jsonResponse({ error: "not found", endpoints: ["/matrix", "/digest", "/feed", "/topic", "/health"] }, 404);
  } catch {
    return jsonResponse({ error: "news worker failed", version: NEWS_WORKER_VERSION }, 500);
  }
}

/* CORS ставится на каждый ответ заново, в том числе на взятый из кэша. */
function withCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.delete("access-control-allow-origin");
  if (origin) headers.set("access-control-allow-origin", origin);
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env = {}, ctx = {}) {
    const origin = resolveAllowedOrigin(request, env);
    if (request.headers.get("origin") && !origin) return withCors(jsonResponse({ error: "origin not allowed" }, 403), "");
    if (request.method !== "OPTIONS") {
      const rate = checkNewsRateLimit(request.headers.get("cf-connecting-ip"));
      if (!rate.ok) return withCors(jsonResponse({ error: "rate limit exceeded" }, 429, { "retry-after": String(rate.retryAfter) }), origin);
    }
    return withCors(await routeNewsRequest(request, env), origin);
  }
};
