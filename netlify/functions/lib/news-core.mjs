// Pure, dependency-free news logic shared by the Netlify functions and the tests: feed list,
// tolerant RSS/Atom parsing, event clustering, fact-check flags, ranking and the archive merge.
// It never fetches anything. Article links are read only to de-duplicate and are never kept in a
// story or sent to the browser. Stories carry no verdict: nothing is marked as confirmed or true.
// The only note is a flag on a claim that independent fact-checkers rated false or unproven.

export const HOUR = 3600000;
export const DAY = 24 * HOUR;

// India first, but globally balanced: Indian outlets from across the spectrum (in English and
// Hindi), plus outlets from many countries so world news is not read only through US or UK eyes
// (two outlets each from those). India's weight comes only from having more sources; no outlet is
// treated as the reference and none is labelled by viewpoint.
// region is the outlet's home region. It only feeds the "covered in several regions" part of the
// Big stories score; ranking does not favour any outlet or country.
// tier: "agency" = relays wire-agency copy, "major" = large newsroom with its own reporting,
// "specialist" = topic outlet. kind "factcheck" feeds only flag claims; they are never listed as news.
// lang: feeds in another language are machine-translated into English (lib/translate.mjs, called
// by news.mjs) before clustering; without an AI key they are skipped. A brand's other-language or
// regional desks share its publisher name, so one newsroom never counts as two outlets.
// Every fetch has its own timeout and all run in parallel, so the list length barely changes the
// build time.
export const FEEDS = [
    // India
    { id: 'hindu-national', publisher: 'The Hindu', url: 'https://www.thehindu.com/news/national/feeder/default.rss', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'hindu-intl', publisher: 'The Hindu', url: 'https://www.thehindu.com/news/international/feeder/default.rss', category: 'International', region: 'India', tier: 'major', kind: 'news' },
    { id: 'hindu-sport', publisher: 'The Hindu', url: 'https://www.thehindu.com/sport/feeder/default.rss', category: 'Sport', region: 'India', tier: 'major', kind: 'news' },
    { id: 'toi-top', publisher: 'Times of India', url: 'https://timesofindia.indiatimes.com/rssfeedstopstories.cms', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'ndtv', publisher: 'NDTV', url: 'https://feeds.feedburner.com/ndtvnews-top-stories', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'indianexpress', publisher: 'The Indian Express', url: 'https://indianexpress.com/section/india/feed/', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'ht-india', publisher: 'Hindustan Times', url: 'https://www.hindustantimes.com/feeds/rss/india-news/rssfeed.xml', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'indiatoday', publisher: 'India Today', url: 'https://www.indiatoday.in/rss/1206578', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'news18', publisher: 'News18', url: 'https://www.news18.com/commonfeeds/v1/eng/rss/india.xml', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'et-top', publisher: 'The Economic Times', url: 'https://economictimes.indiatimes.com/rssfeedstopstories.cms', category: 'Business', region: 'India', tier: 'major', kind: 'news' },
    { id: 'livemint', publisher: 'Mint', url: 'https://www.livemint.com/rss/news', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'scroll', publisher: 'Scroll', url: 'https://feeds.feedburner.com/ScrollinArticles.rss', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'opindia', publisher: 'OpIndia', url: 'https://www.opindia.com/feed/', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    { id: 'dna', publisher: 'DNA India', url: 'https://www.dnaindia.com/feeds/india.xml', category: 'India', region: 'India', tier: 'major', kind: 'news' },
    // India, in Hindi (machine-translated; NDTV's Hindi desk shares the NDTV name)
    { id: 'aajtak', publisher: 'Aaj Tak', url: 'https://www.aajtak.in/rssfeeds/?id=home', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'abp-hindi', publisher: 'ABP News', url: 'https://www.abplive.com/news/india/feed', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'bhaskar', publisher: 'Dainik Bhaskar', url: 'https://www.bhaskar.com/rss-v1--category-1061.xml', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'jagran', publisher: 'Dainik Jagran', url: 'https://rss.jagran.com/rss/news/national.xml', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'ndtv-india', publisher: 'NDTV', url: 'https://feeds.feedburner.com/ndtvkhabar-latest', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'tv9-hindi', publisher: 'TV9 Bharatvarsh', url: 'https://www.tv9hindi.com/feed', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    { id: 'indiatv', publisher: 'India TV', url: 'https://www.indiatv.in/rssnews/topstory.xml', category: 'India', region: 'India', tier: 'major', kind: 'news', lang: 'hi' },
    // South Asia (neighbours)
    { id: 'ary', publisher: 'ARY News', url: 'https://arynews.tv/feed', category: 'International', region: 'South Asia', tier: 'major', kind: 'news' },
    { id: 'prothomalo', publisher: 'Prothom Alo', url: 'https://en.prothomalo.com/stories.rss', category: 'International', region: 'South Asia', tier: 'major', kind: 'news' },
    { id: 'adaderana', publisher: 'Ada Derana', url: 'https://adaderana.lk/rss.xml', category: 'International', region: 'South Asia', tier: 'major', kind: 'news' },
    { id: 'onlinekhabar', publisher: 'OnlineKhabar', url: 'https://english.onlinekhabar.com/feed', category: 'International', region: 'South Asia', tier: 'major', kind: 'news' },
    // Middle East
    { id: 'aljazeera', publisher: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'International', region: 'Middle East', tier: 'major', kind: 'news' },
    { id: 'anadolu', publisher: 'Anadolu Agency', url: 'https://www.aa.com.tr/en/rss/default?cat=guncel', category: 'International', region: 'Middle East', tier: 'agency', kind: 'news' },
    { id: 'gulfnews', publisher: 'Gulf News', url: 'https://gulfnews.com/stories.rss', category: 'International', region: 'Middle East', tier: 'major', kind: 'news' },
    { id: 'jpost', publisher: 'The Jerusalem Post', url: 'https://www.jpost.com/rss/rssfeedsfrontpage.aspx', category: 'International', region: 'Middle East', tier: 'major', kind: 'news' },
    { id: 'khaleej', publisher: 'Khaleej Times', url: 'https://www.khaleejtimes.com/stories.rss', category: 'International', region: 'Middle East', tier: 'major', kind: 'news' },
    { id: 'aawsat', publisher: 'Asharq Al-Awsat', url: 'https://english.aawsat.com/feed', category: 'International', region: 'Middle East', tier: 'major', kind: 'news' },
    // Russia and China (RT India is RT's English India desk)
    { id: 'tass', publisher: 'TASS', url: 'https://tass.com/rss/v2.xml', category: 'International', region: 'Russia', tier: 'agency', kind: 'news' },
    { id: 'rt-news', publisher: 'RT', url: 'https://www.rt.com/rss/news/', category: 'International', region: 'Russia', tier: 'major', kind: 'news' },
    { id: 'rt-india', publisher: 'RT', url: 'https://www.rt.com/rss/india/', category: 'India', region: 'Russia', tier: 'major', kind: 'news' },
    { id: 'cgtn', publisher: 'CGTN', url: 'https://www.cgtn.com/subscribe/rss/section/world.xml', category: 'International', region: 'China', tier: 'major', kind: 'news' },
    // Rest of Asia and Oceania
    { id: 'scmp', publisher: 'South China Morning Post', url: 'https://www.scmp.com/rss/91/feed/', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'japantimes', publisher: 'The Japan Times', url: 'https://www.japantimes.co.jp/feed/', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'mainichi', publisher: 'The Mainichi', url: 'https://mainichi.jp/rss/etc/english_latest.rss', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'yonhap', publisher: 'Yonhap', url: 'https://en.yna.co.kr/RSS/news.xml', category: 'International', region: 'Asia', tier: 'agency', kind: 'news' },
    { id: 'kbs', publisher: 'KBS World', url: 'https://world.kbs.co.kr/rss/rss_news.htm?lang=e', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'cna', publisher: 'CNA', url: 'https://www.channelnewsasia.com/rssfeeds/8395986', category: 'International', region: 'Asia', tier: 'agency', kind: 'news' },
    { id: 'straitstimes', publisher: 'The Straits Times', url: 'https://www.straitstimes.com/news/world/rss.xml', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'antara', publisher: 'Antara', url: 'https://en.antaranews.com/rss/news.xml', category: 'International', region: 'Asia', tier: 'agency', kind: 'news' },
    { id: 'inquirer', publisher: 'Philippine Daily Inquirer', url: 'https://www.inquirer.net/fullfeed/', category: 'International', region: 'Asia', tier: 'major', kind: 'news' },
    { id: 'abc-au', publisher: 'ABC News (Australia)', url: 'https://www.abc.net.au/news/feed/51120/rss.xml', category: 'International', region: 'Oceania', tier: 'major', kind: 'news' },
    // Europe
    { id: 'dw', publisher: 'DW', url: 'https://rss.dw.com/xml/rss-en-all', category: 'International', region: 'Europe', tier: 'major', kind: 'news' },
    { id: 'france24', publisher: 'France 24', url: 'https://www.france24.com/en/rss', category: 'International', region: 'Europe', tier: 'agency', kind: 'news' },
    { id: 'euronews', publisher: 'Euronews', url: 'https://www.euronews.com/rss?level=theme&name=news', category: 'International', region: 'Europe', tier: 'major', kind: 'news' },
    // Africa, Latin America and Canada
    { id: 'allafrica', publisher: 'AllAfrica', url: 'https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf', category: 'International', region: 'Africa', tier: 'agency', kind: 'news' },
    { id: 'punch', publisher: 'Punch', url: 'https://rss.punchng.com/v1/category/latest_news', category: 'International', region: 'Africa', tier: 'major', kind: 'news' },
    { id: 'dailymaverick', publisher: 'Daily Maverick', url: 'https://www.dailymaverick.co.za/dmrss/', category: 'International', region: 'Africa', tier: 'major', kind: 'news' },
    { id: 'standard-ke', publisher: 'The Standard (Kenya)', url: 'https://www.standardmedia.co.ke/rss/headlines.php', category: 'International', region: 'Africa', tier: 'major', kind: 'news' },
    { id: 'mercopress', publisher: 'MercoPress', url: 'https://en.mercopress.com/rss', category: 'International', region: 'Latin America', tier: 'agency', kind: 'news' },
    { id: 'batimes', publisher: 'Buenos Aires Times', url: 'https://www.batimes.com.ar/feed', category: 'International', region: 'Latin America', tier: 'major', kind: 'news' },
    { id: 'telesur', publisher: 'teleSUR English', url: 'https://www.telesurenglish.net/feed/', category: 'International', region: 'Latin America', tier: 'major', kind: 'news' },
    { id: 'mexiconewsdaily', publisher: 'Mexico News Daily', url: 'https://mexiconewsdaily.com/feed/', category: 'International', region: 'Latin America', tier: 'major', kind: 'news' },
    { id: 'globalnews', publisher: 'Global News', url: 'https://globalnews.ca/feed/', category: 'International', region: 'Canada', tier: 'major', kind: 'news' },
    // United Kingdom and United States: two outlets each
    { id: 'bbc-world', publisher: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'International', region: 'United Kingdom', tier: 'major', kind: 'news' },
    { id: 'bbc-tech', publisher: 'BBC News', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', category: 'Technology', region: 'United Kingdom', tier: 'major', kind: 'news' },
    { id: 'telegraph', publisher: 'The Telegraph', url: 'https://www.telegraph.co.uk/rss.xml', category: 'International', region: 'United Kingdom', tier: 'major', kind: 'news' },
    { id: 'nyt-world', publisher: 'The New York Times', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', category: 'International', region: 'United States', tier: 'major', kind: 'news' },
    { id: 'fox-latest', publisher: 'Fox News', url: 'https://moxie.foxnews.com/google-publisher/latest.xml', category: 'International', region: 'United States', tier: 'major', kind: 'news' },
    // Other languages, one outlet per country (machine-translated; Al Jazeera Arabic shares the Al Jazeera name)
    { id: 'meduza', publisher: 'Meduza', url: 'https://meduza.io/rss/all', category: 'International', region: 'Russia', tier: 'major', kind: 'news', lang: 'ru' },
    { id: 'chinanews', publisher: 'China News Service', url: 'https://www.chinanews.com.cn/rss/world.xml', category: 'International', region: 'China', tier: 'agency', kind: 'news', lang: 'zh' },
    { id: 'aljazeera-ar', publisher: 'Al Jazeera', url: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9', category: 'International', region: 'Middle East', tier: 'major', kind: 'news', lang: 'ar' },
    { id: 'lemonde', publisher: 'Le Monde', url: 'https://www.lemonde.fr/international/rss_full.xml', category: 'International', region: 'Europe', tier: 'major', kind: 'news', lang: 'fr' },
    { id: 'tagesschau', publisher: 'Tagesschau', url: 'https://www.tagesschau.de/ausland/index~rss2.xml', category: 'International', region: 'Europe', tier: 'major', kind: 'news', lang: 'de' },
    { id: 'elpais', publisher: 'El País', url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/internacional/portada', category: 'International', region: 'Europe', tier: 'major', kind: 'news', lang: 'es' },
    { id: 'rtp', publisher: 'RTP', url: 'https://www.rtp.pt/noticias/rss/mundo', category: 'International', region: 'Europe', tier: 'major', kind: 'news', lang: 'pt' },
    { id: 'nhk', publisher: 'NHK', url: 'https://www.nhk.or.jp/rss/news/cat6.xml', category: 'International', region: 'Asia', tier: 'major', kind: 'news', lang: 'ja' },
    // Fact-checkers (only used to flag claims)
    { id: 'snopes', publisher: 'Snopes', url: 'https://www.snopes.com/feed/', category: 'Fact check', region: 'United States', tier: 'major', kind: 'factcheck' },
    { id: 'factcheck-org', publisher: 'FactCheck.org', url: 'https://www.factcheck.org/feed/', category: 'Fact check', region: 'United States', tier: 'major', kind: 'factcheck' },
    { id: 'leadstories', publisher: 'Lead Stories', url: 'https://leadstories.com/atom.xml', category: 'Fact check', region: 'United States', tier: 'major', kind: 'factcheck' },
    { id: 'dispatch-factcheck', publisher: 'The Dispatch Fact Check', url: 'https://thedispatch.com/category/fact-check/feed/', category: 'Fact check', region: 'United States', tier: 'major', kind: 'factcheck' },
    { id: 'fullfact', publisher: 'Full Fact', url: 'https://fullfact.org/feed/', category: 'Fact check', region: 'United Kingdom', tier: 'major', kind: 'factcheck' },
    { id: 'boom', publisher: 'BOOM', url: 'https://www.boomlive.in/feed', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' },
    { id: 'altnews', publisher: 'Alt News', url: 'https://www.altnews.in/feed/', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' },
    { id: 'newschecker', publisher: 'Newschecker', url: 'https://newschecker.in/feed', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' },
    { id: 'vishvas', publisher: 'Vishvas News', url: 'https://www.vishvasnews.com/english/feed/', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' },
    { id: 'factly', publisher: 'Factly', url: 'https://factly.in/feed/', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' },
    { id: 'factcrescendo', publisher: 'Fact Crescendo', url: 'https://english.factcrescendo.com/feed/', category: 'Fact check', region: 'India', tier: 'major', kind: 'factcheck' }
];

export const CATEGORIES = ['International', 'India', 'Technology', 'Business', 'Science', 'Health', 'Sport', 'Entertainment'];
// The only note a story can carry: "false" = rated false or misleading, "unproven" = rated
// unproven or missing context, always by named fact-checkers.
export const FLAG_KINDS = ['false', 'unproven'];

/* ---------- Text helpers ---------- */

const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’',
    ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', middot: '·',
    bull: '•', laquo: '«', raquo: '»', eacute: 'é', egrave: 'è', agrave: 'à', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú',
    ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', times: '×', prime: '′', Prime: '″'
};

export function decodeEntities(text) {
    return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity) => {
        if (entity[0] === '#') {
            const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
            return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
        }
        return NAMED[entity] ?? NAMED[entity.toLowerCase()] ?? match;
    });
}

export function stripUrls(text) {
    return String(text ?? '').replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/\s{2,}/g, ' ').trim();
}

export function truncate(text, max) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length <= max) return clean;
    const cut = clean.slice(0, max - 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-–—]+$/, '')}…`;
}

// Feeds put plain text, entity-escaped HTML (The Guardian) or CDATA-wrapped HTML in the same tags.
function textOf(raw) {
    if (raw == null) return '';
    let cdata = false;
    let text = String(raw).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (match, inner) => {
        cdata = true;
        return inner;
    });
    if (!cdata) text = decodeEntities(text);
    text = text
        .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/?(?:p|br|div|li|ul|ol|h\d|figure|figcaption|blockquote)\b[^>]*>/gi, ' ')
        .replace(/<\/?[a-z][^>]*>/gi, ' ');
    return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

function htmlOf(raw) {
    if (raw == null) return '';
    let cdata = false;
    const text = String(raw).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (match, inner) => {
        cdata = true;
        return inner;
    });
    return cdata ? text : decodeEntities(text);
}

function attributes(source) {
    const found = {};
    for (const match of String(source).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) found[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '');
    return found;
}

function tagContent(block, name) {
    const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(block);
    return match ? match[1] : null;
}

const BOILERPLATE = [
    /\s*(?:Continue reading|Read more|Read the full story)\s*(?:\.{3}|…)?\s*$/i,
    /\s*The post .{0,300}? appeared first on .{0,100}$/i,
    /\s*\[(?:…|\.{3})\]\s*$/,
    /\s*\((?:Image|Photo) credit:[^)]*\)\s*/gi
];

function cleanSummary(text) {
    let clean = text;
    for (const pattern of BOILERPLATE) clean = clean.replace(pattern, ' ');
    return clean.replace(/\s+/g, ' ').trim();
}

const BAD_IMAGE = /(?:rss-pixel|\/pixel\.(?:gif|png)|tracking|spacer|\/blank\.|1x1|\/undefined|feedburner|doubleclick|analytics|\.gif(?:\?|$)|\.svg(?:\?|$)|\/avatars?\/|\/logo[^/]*$)/i;

function cleanImageUrl(value) {
    let url = decodeEntities(String(value ?? '')).trim();
    if (url.startsWith('//')) url = `https:${url}`;
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(url) || url.length > 600 || BAD_IMAGE.test(url)) return '';
    return url.replace(/^http:\/\//i, 'https://');
}

const IMAGE_EXTENSION = /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i;

function pickImage(block, htmlParts) {
    const candidates = [];
    for (const match of block.matchAll(/<media:content\b([^>]*)>/gi)) {
        const attr = attributes(match[1]);
        const isImage = /^image\//i.test(attr.type ?? '') || attr.medium === 'image' || (!attr.type && !attr.medium && IMAGE_EXTENSION.test(attr.url ?? ''));
        if (isImage) candidates.push({ url: attr.url, width: Number(attr.width) || 0 });
    }
    for (const match of block.matchAll(/<media:thumbnail\b([^>]*)>/gi)) {
        const attr = attributes(match[1]);
        candidates.push({ url: attr.url, width: Number(attr.width) || 0 });
    }
    for (const match of block.matchAll(/<enclosure\b([^>]*)>/gi)) {
        const attr = attributes(match[1]);
        if (/^image\//i.test(attr.type ?? '')) candidates.push({ url: attr.url, width: 0 });
    }
    const imageTag = tagContent(block, 'image');
    if (imageTag) candidates.push({ url: textOf(imageTag), width: 0 });
    // Prefer the widest picture up to 1400px; unknown widths keep their feed order.
    const usable = candidates.map(item => ({ ...item, url: cleanImageUrl(item.url) })).filter(item => item.url);
    const sized = usable.filter(item => item.width > 0 && item.width <= 1400).sort((a, b) => b.width - a.width);
    if (sized.length) return sized[0].url;
    if (usable.length) return usable[0].url;
    for (const html of htmlParts) {
        for (const match of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
            const url = cleanImageUrl(match[1]);
            if (url) return url;
        }
    }
    return '';
}

const ZONES = [[/\bUT\b/, 'GMT'], [/\bIST\b/, '+0530'], [/\bBST\b/, '+0100'], [/\bCET\b/, '+0100'], [/\bCEST\b/, '+0200']];

function parseDate(value) {
    let text = textOf(value);
    if (!text) return NaN;
    let time = Date.parse(text);
    if (Number.isNaN(time)) {
        for (const [pattern, zone] of ZONES) text = text.replace(pattern, zone);
        time = Date.parse(text);
    }
    return time;
}

function linkOf(block) {
    for (const match of block.matchAll(/<link\b([^>]*)>/gi)) {
        const attr = attributes(match[1]);
        if (attr.href && (!attr.rel || attr.rel === 'alternate')) return attr.href;
    }
    const text = textOf(tagContent(block, 'link'));
    if (/^https?:\/\//i.test(text)) return text;
    const guid = textOf(tagContent(block, 'guid'));
    return /^https?:\/\//i.test(guid) ? guid : '';
}

export function publisherId(name) {
    return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown';
}

// Parses RSS 2.0 and Atom. Entries without a title or a valid date are skipped and dates in the
// future are dropped. Returns the newest `maxItems` entries as plain objects.
export function parseFeed(xmlText, feedMeta = {}, now = Date.now(), maxItems = 60) {
    if (typeof xmlText !== 'string' || !/<(?:item|entry)\b/i.test(xmlText)) return [];
    const items = [];
    for (const match of xmlText.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
        const block = match[2];
        const title = textOf(tagContent(block, 'title')).slice(0, 300);
        if (!title) continue;
        const ts = parseDate(tagContent(block, 'pubDate') ?? tagContent(block, 'published') ?? tagContent(block, 'dc:date') ?? tagContent(block, 'updated') ?? tagContent(block, 'dcterms:issued'));
        if (!Number.isFinite(ts) || ts > now + 5 * 60000) continue;
        const rawSummaries = ['description', 'summary', 'content:encoded', 'content'].map(name => tagContent(block, name)).filter(value => value != null);
        const summary = rawSummaries.map(value => stripUrls(cleanSummary(textOf(value)))).find(value => value.length > 20 && !value.toLowerCase().startsWith(title.toLowerCase().slice(0, 40))) ?? '';
        const feedCategory = feedMeta.category;
        // A newsroom's own "Fact check:" piece flags a claim; it is not a report of an event.
        const kind = /^(?:fact[\s-]?check|fakes? (?:news|alert)|debunked)\b/i.test(title) ? 'factcheck' : feedMeta.kind ?? 'news';
        items.push({
            title,
            link: linkOf(block),
            summary: truncate(summary, 480),
            image: pickImage(block, rawSummaries.map(htmlOf)),
            published: new Date(ts).toISOString(),
            ts,
            publisher: feedMeta.publisher ?? 'Unknown',
            publisherId: publisherId(feedMeta.publisher),
            feedId: feedMeta.id ?? '',
            kind,
            tier: feedMeta.tier ?? 'major',
            region: feedMeta.region ?? '',
            category: feedCategory ?? ''
        });
    }
    return items.sort((a, b) => b.ts - a.ts).slice(0, maxItems);
}

/* ---------- Tokens and similarity ---------- */

const STOP = new Set(`a about above across after again against all almost along also although always am among amid an and any are aren around as at back be because been before being below between both but by can cannot could couldn did didn do does doesn doing don down during each either else even ever every few for from further get gets getting go goes going got had hadn has hasn have haven having he her here hers him his how however i if in into is isn it its itself just last latest least less let like many may me might more most much must my near new next no nor not now of off often on once one only onto or other our out over own per perhaps same say says said she should shouldn since so some still such than that the their them then there these they this those though three through thus till to too two under until up upon us very via vs was wasn we were weren what when where whether which while who whom whose why will with within without won would wouldn yet you your
breaking live watch update updates news report reports reported video photo photos image images shows showing show fact check claim claiming viral week weeks year years day days today tonight morning first second third time times people man woman amid ahead set sets make makes made take takes took back says`.split(/\s+/));

function stemWord(word) {
    let stem = word;
    if (stem.endsWith('ies') && stem.length > 4) stem = `${stem.slice(0, -3)}y`;
    else if (stem.endsWith('s') && !stem.endsWith('ss') && stem.length > 3) stem = stem.slice(0, -1);
    if (stem.endsWith('ing') && stem.length > 5) stem = stem.slice(0, -3);
    else if (stem.endsWith('ed') && stem.length > 4) stem = stem.slice(0, -2);
    if (stem.endsWith('e') && stem.length > 4) stem = stem.slice(0, -1);
    return stem;
}

// Map of significant stems -> whether the word looked like a name, acronym or number.
export function tokenize(title) {
    const text = String(title ?? '')
        .replace(/\b(?:[A-Za-z]\.){2,}/g, match => match.replace(/\./g, ''))
        .replace(/\bUS\b/g, 'USA');
    const tokens = new Map();
    text.split(/[^\p{L}\p{N}'’]+/u).filter(Boolean).forEach((raw, index) => {
        const word = raw.replace(/^['’]+|['’]+$/g, '').replace(/['’]s$/i, '');
        if (!word) return;
        const lower = word.toLowerCase();
        if (/^\d+$/.test(word)) {
            if (word.length >= 2) tokens.set(lower, true);
            return;
        }
        if (lower.length < 3 || STOP.has(lower)) return;
        const entity = (index > 0 && /^\p{Lu}/u.test(word)) || (word.length >= 2 && word === word.toUpperCase() && /\p{L}/u.test(word)) || /\d/.test(word);
        const stem = stemWord(lower);
        if (stem.length < 3 || STOP.has(stem)) return;
        tokens.set(stem, tokens.get(stem) || entity);
    });
    return tokens;
}

function tokenKey(title) {
    const tokens = [...tokenize(title).keys()];
    return tokens.length ? tokens.join(' ') : String(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function hash(text) {
    let a = 0x811c9dc5;
    let b = 0x1b873593;
    for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        a = Math.imul(a ^ code, 0x01000193) >>> 0;
        b = Math.imul(b + code, 0x85ebca6b) >>> 0;
        b ^= b >>> 13;
    }
    return (a.toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0')).slice(0, 14);
}

// Inverse document frequency over a set of titles so that rare names count more than common words.
function createCorpus(titleList) {
    const df = new Map();
    const entries = titleList.map(title => {
        const tokens = tokenize(title);
        for (const token of tokens.keys()) df.set(token, (df.get(token) ?? 0) + 1);
        return tokens;
    });
    const total = Math.max(entries.length, 1);
    const weight = (token, entity) => Math.max(0.3, Math.log((total + 1) / ((df.get(token) ?? 0) + 0.5))) * (entity ? 1.35 : 1);
    return { entries, weight };
}

function compare(a, b, weight) {
    let shared = 0;
    let entities = 0;
    let entityUnion = 0;
    let sharedWeight = 0;
    let unionWeight = 0;
    let weightA = 0;
    let weightB = 0;
    for (const [token, entityA] of a) {
        const entity = entityA || b.get(token) === true;
        const value = weight(token, entity);
        unionWeight += value;
        weightA += value;
        if (entity) entityUnion++;
        if (b.has(token)) {
            shared++;
            sharedWeight += value;
            if (entity) entities++;
        }
    }
    for (const [token, entityB] of b) {
        const value = weight(token, entityB);
        weightB += value;
        if (!a.has(token)) {
            unionWeight += value;
            if (entityB) entityUnion++;
        }
    }
    const jaccard = unionWeight ? sharedWeight / unionWeight : 0;
    const contained = Math.min(weightA, weightB) ? sharedWeight / Math.min(weightA, weightB) : 0;
    return { shared, entities, entityUnion, jaccard, contained };
}

// Same event: enough rare words in common and, among the names/numbers, more shared than not.
function sameEvent(result) {
    if (result.entities < 1) return false;
    const names = result.entityUnion ? result.entities / result.entityUnion : 0;
    if (result.shared >= 3) return (result.jaccard >= 0.36 || (result.contained >= 0.65 && result.jaccard >= 0.24)) && names >= 0.34;
    return result.shared === 2 && result.jaccard >= 0.55 && names >= 0.5;
}

/* ---------- Categories ---------- */

const KEYWORDS = [
    ['Sport', /\b(?:cricket|football|soccer|premier league|champions league|la liga|serie a|bundesliga|fifa|uefa|nba|nfl|nhl|mlb|ipl|olympics?|tennis|wimbledon|golf|formula 1|grand prix|rugby|world cup|wicket|test match|batter|bowler|striker|goalkeeper|transfer window|tournament|medal|athletes?|boxing|ufc|mls|gameweek|innings)\b/gi],
    ['Health', /\b(?:health|hospitals?|doctors?|disease|virus|vaccines?|cancer|covid|outbreak|medical|patients?|nhs|diabetes|mental health|surgery|obesity|flu|measles|dengue|medicine)\b/gi],
    ['Science', /\b(?:nasa|space|astronauts?|spacewalk|planet|asteroid|telescope|climate|species|fossil|scientists?|researchers?|physics|biology|study finds|moon|mars|rocket|satellite|isro|quantum|genome|dinosaur|wildlife|biodiversity)\b/gi],
    ['Technology', /\b(?:AI|openai|chatgpt|google|apple|iphone|microsoft|meta|tesla|nvidia|chips?|semiconductors?|software|apps?|cyber\w*|hack\w*|data breach|robots?|smartphones?|android|windows|startups?|tech|crypto|bitcoin|spacex|starlink|gpu|llm|chatbot|gaming|xbox|playstation)\b/gi],
    ['Business', /\b(?:stocks?|shares|markets?|economy|economic|inflation|gdp|banks?|rbi|fed|tariffs?|trade|oil|rupee|dollar|sensex|nifty|earnings|profits?|ipo|merger|acquisition|investors?|jobs|unemployment|budget|retail)\b/gi],
    ['Entertainment', /\b(?:film|movie|box office|actor|actress|bollywood|hollywood|singer|album|concert|netflix|oscars?|grammys?|celebrity|music|trailer|tv series)\b/gi]
];

const GENERAL = new Set(['International', 'India']);

export function guessCategory(item) {
    const base = item.category && item.category !== 'Fact check' ? item.category : 'International';
    const scores = new Map();
    for (const [category, pattern] of KEYWORDS) {
        const titleHits = (item.title.match(pattern) ?? []).length;
        const summaryHits = ((item.summary ?? '').match(pattern) ?? []).length;
        const score = titleHits * 2 + Math.min(summaryHits, 2);
        if (score) scores.set(category, score);
    }
    const [best, top] = [...scores.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!GENERAL.has(base)) return best === 'Sport' && top >= 4 ? best : base;
    return best && top >= 2 ? best : base;
}

/* ---------- Clustering ---------- */

const NOT_NEWS = /\b(?:crossword|horoscope|sudoku|wordle|giveaway|podcast|newsletter)\b|^(?:opinion|editorial|review|cartoon|letters?)\s*[:|]/i;
const MAX_CLUSTER = 40;

export function isNewsworthy(title) {
    return !NOT_NEWS.test(title);
}

function pickHeadline(items, firstTs) {
    let best = items[0];
    let bestScore = -Infinity;
    for (const item of items) {
        const size = tokenize(item.title).size;
        const length = item.title.length;
        let score = size + (item.tier === 'agency' ? 0.5 : item.tier === 'major' ? 0.3 : 0) - (item.ts - firstTs) / DAY * 0.1;
        if (length < 25 || length > 140) score -= 3;
        if (/\?\s*$/.test(item.title)) score -= 1;
        if (/^(?:watch|live|video|photos?)\b\s*[:|-]/i.test(item.title)) score -= 2;
        if (score > bestScore) {
            best = item;
            bestScore = score;
        }
    }
    return best;
}

function categoryVote(items) {
    const votes = new Map();
    for (const item of items) {
        const category = guessCategory(item);
        votes.set(category, (votes.get(category) ?? 0) + (item.tier === 'specialist' ? 2 : 1));
    }
    return [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'International';
}

// Groups items that report the same event, even from different publishers. Distinct publishers
// (not feeds) are what count as independent outlets.
export function clusterStories(items, { now = Date.now() } = {}) {
    const seen = new Set();
    const news = (items ?? []).filter(item => {
        if (!item || item.kind === 'factcheck' || !item.title || !Number.isFinite(item.ts) || item.ts > now + 5 * 60000 || !isNewsworthy(item.title)) return false;
        const key = `${item.publisherId}|${tokenKey(item.title)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).sort((a, b) => a.ts - b.ts || a.publisherId.localeCompare(b.publisherId) || a.title.localeCompare(b.title));

    const corpus = createCorpus(news.map(item => item.title));
    const clusters = [];
    news.forEach((item, index) => {
        let target = null;
        let targetScore = 0;
        for (const cluster of clusters) {
            if (cluster.members.length >= MAX_CLUSTER) continue;
            for (const member of cluster.members) {
                const result = compare(corpus.entries[index], corpus.entries[member], corpus.weight);
                // A second article from the same outlet is usually a new angle, so it needs a closer match.
                if (news[member].publisherId === item.publisherId && result.jaccard < 0.55) continue;
                if (sameEvent(result) && result.jaccard > targetScore) {
                    target = cluster;
                    targetScore = result.jaccard;
                }
            }
        }
        if (target) target.members.push(index);
        else clusters.push({ members: [index] });
    });

    return clusters.map(cluster => {
        const members = cluster.members.map(index => news[index]);
        const first = members[0];
        const headlineItem = pickHeadline(members, first.ts);
        const bySource = new Map();
        for (const member of members) if (!bySource.has(member.publisherId)) bySource.set(member.publisherId, member);
        const withSummary = [headlineItem, ...members].find(member => member.summary && member.summary.length > 30);
        const withImage = [headlineItem, ...members].find(member => member.image);
        return {
            id: hash(tokenKey(first.title)),
            headline: headlineItem.title,
            snippet: truncate(stripUrls(withSummary?.summary ?? ''), 220),
            image: withImage?.image ?? '',
            imageCredit: withImage?.publisher ?? '',
            category: categoryVote(members),
            firstSeen: first.ts,
            lastSeen: Math.max(...members.map(member => member.ts)),
            sources: [...bySource.values()].map(member => ({
                id: member.publisherId,
                name: member.publisher,
                tier: member.tier,
                title: truncate(stripUrls(member.title), 200),
                snippet: truncate(stripUrls(member.summary ?? ''), 180),
                published: member.ts
            })).sort((a, b) => a.published - b.published || a.name.localeCompare(b.name))
        };
    });
}

/* ---------- Fact-check flags ---------- */

// Stories never get a verdict of their own, and flagging is precision-first: letting a rumour
// through is acceptable, marking a real story as false is not. A story is flagged only when
//  1. its headlines pass a claim on (viral post, "claims", "reportedly", ...) and none of them
//     reports on a debunk or denial (that is a real story about the rumour),
//  2. at least two DIFFERENT fact-checking organisations published a check that strongly matches
//     one of the story's headlines (shared names plus most of the words, see strongMatch), and
//  3. those checks are about the same specific claim (they share names and words with each other),
//  4. no strongly matching check says the claim is genuine.
// "false" needs two organisations that rated it false, fake or misleading; any other mix of
// ratings gives at most the softer "unproven" note. Flags carry FLAG_VERSION so flags stored under
// older, looser rules are dropped.
export const FLAG_VERSION = 2;
const CLAIM_WORDS = /\b(?:viral|claims?|claimed|claiming|alleged(?:ly)?|reportedly|rumou?rs?|rumou?red|purported(?:ly)?|supposedly|unverified|unconfirmed|unsubstantiated|circulating|doing the rounds|social media posts?|netizens)\b/i;
const NOT_CLAIM = /\b(?:insurance|jobless|unemployment|benefits?|warranty|baggage|damages?|safety|compensation|tax|refund|pension|asylum|land|wage|medical|health|disability) claims?\b|\bclaims? (?:process|handler|adjuster|tribunal|settlement|court|world record|a record|the title|victory|win|seat|gold|silver|bronze|medal|wickets?|responsibility|credit|(?:the )?li(?:fe|ves)|\d[\d,]* (?:lives|people|dead))\b/gi;
// A headline like this reports a debunk, denial or clarification, so the story is real news about
// a rumour and is never flagged itself.
const REPORTS_ON_DEBUNK = /\b(?:fact[\s-]?check(?:s|ed|ers?)?|fakes?|false(?:ly)?|misleading|hoax(?:es)?|misinformation|disinformation|conspiracy|debunk(?:s|ed|ing)?|doctored|morphed|deepfakes?|ai[- ]generated|baseless|no truth|not true|untrue|bust(?:s|ed)?|denies|denied|dismiss(?:es|ed)|refut(?:es|ed)|rubbish(?:es|ed)|clarif(?:ies|ied|ication))\b/i;
// Only false, fake or misleading wording counts as "rated false".
const FALSE_RATING = /(?:^no[,:]\s)|\b(?:false|falsely|wrongly|fake|fabricated|hoax|bogus|doctored|morphed|manipulated|deepfake|ai[- ]generated|digitally altered|misleading|misattributed|not true|isn'?t true|untrue|debunk(?:s|ed)?|made[- ]up|old (?:video|footage|clip|photos?|images?)|unrelated (?:video|footage|clip|photos?|images?))\b/i;
const UNPROVEN_RATING = /\b(?:unproven|unverified|unconfirmed|unsubstantiated|cannot be (?:verified|confirmed)|can'?t be (?:verified|confirmed)|no proof|no evidence|baseless|mixture|half[- ]true|partly (?:true|false)|miscaptioned|missing context|lacks context|needs context|out of context|exaggerated|undetermined|insufficient evidence)\b/i;
// A check that says the claim or media is genuine vetoes any flag on the story.
const TRUE_RATING = /^(?:yes|true|correct)\b[,:]?|\b(?:not (?:fake|false|doctored|morphed|edited|manipulated|ai[- ]generated|misleading|a hoax)|(?:is|was|are|were) (?:real|genuine|authentic|true|accurate|correct)|rated (?:true|mostly true|correct))\b/i;

// 'true' (the check says the claim is genuine), 'false', 'unproven' or 'unknown'.
export function classifyFactCheck(item) {
    const text = `${item.title ?? ''} ${(item.summary ?? '').slice(0, 400)}`;
    if (TRUE_RATING.test(item.title ?? '') || TRUE_RATING.test(text)) return 'true';
    if (FALSE_RATING.test(text)) return 'false';
    if (UNPROVEN_RATING.test(text)) return 'unproven';
    return 'unknown';
}

export function prepareFactChecks(items) {
    return (items ?? []).filter(item => item?.title).map(item => item.tokens && item.rating
        ? { ...item, publisherId: item.publisherId ?? publisherId(item.publisher) }
        : { publisher: item.publisher, publisherId: publisherId(item.publisher), title: item.title, ts: item.ts, rating: classifyFactCheck(item), tokens: tokenize(item.title) });
}

// A check strongly matches a headline when it shares at least four significant words with it,
// including at least two thirds of the headline's names (people, places, acronyms, numbers) and
// three quarters of all its words, and those shared words are at least 40% of the check's own
// headline. Sharing just a person's name or a topic is never enough.
const STRONG = { shared: 4, entityShare: 2 / 3, titleCover: 0.75, checkCover: 0.4 };

function strongMatch(title, check) {
    let shared = 0;
    let entities = 0;
    let sharedEntities = 0;
    for (const [token, entity] of title) {
        if (entity) entities++;
        if (!check.has(token)) continue;
        shared++;
        if (entity) sharedEntities++;
    }
    return shared >= STRONG.shared && sharedEntities >= 1 && sharedEntities / entities >= STRONG.entityShare - 1e-9
        && shared / title.size >= STRONG.titleCover && shared / check.size >= STRONG.checkCover;
}

// The words a check shares with the headline it matched. Two checks are about the same specific
// claim when these share at least three words, including a name.
function claimCore(title, check) {
    return new Map([...title].filter(([token]) => check.has(token)));
}

function sameClaim(a, b) {
    let shared = 0;
    let named = false;
    for (const [token, entity] of a) {
        if (!b.has(token)) continue;
        shared++;
        if (entity) named = true;
    }
    return shared >= 3 && named;
}

// For each of the story's headlines, the checks that strongly match it. Checks with no clear
// rating ('unknown') are ignored; 'true' ratings are kept so they can veto a flag.
export function matchFactChecks(story, checks) {
    const titles = [story.headline, ...(story.sources ?? []).map(source => source.title)].filter(Boolean).map(tokenize);
    return titles
        .map(title => ({ title, checks: checks.filter(check => check.rating !== 'unknown' && check.tokens.size >= 3 && strongMatch(title, check.tokens)) }))
        .filter(group => group.checks.length);
}

// Half or more of the outlets (and at least one) pass the story on as a claim, viral post or
// rumour, and no headline reports on a debunk, denial or clarification.
export function readsLikeClaim(story) {
    const all = [story.headline, ...(story.sources ?? []).map(source => source.title)].map(title => String(title ?? '')).filter(Boolean);
    if (!all.length || all.some(title => REPORTS_ON_DEBUNK.test(title))) return false;
    const titles = (story.sources ?? []).length ? story.sources.map(source => String(source.title ?? '')) : all;
    const hits = titles.filter(title => CLAIM_WORDS.test(title.replace(NOT_CLAIM, ' '))).length;
    return hits > 0 && hits * 2 >= titles.length;
}

const joinNames = names => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const checkers = names => `${names.length > 1 ? 'Fact-checkers' : 'Fact-checker'} ${joinNames(names)}`;

// Returns { v, kind, by, text } or null, following the rules at the top of this section. The note
// always names who rated the claim and is never this site's own verdict.
export function flagStory(story, factChecks) {
    if (!story?.headline) return null;
    const checks = prepareFactChecks(factChecks);
    if (!checks.length || !readsLikeClaim(story)) return null;
    const groups = matchFactChecks(story, checks);
    if (groups.some(group => group.checks.some(check => check.rating === 'true'))) return null;
    let best = null;
    for (const group of groups) {
        // One entry per organisation; if its matching checks disagree, the milder rating counts.
        const raters = new Map();
        for (const check of [...group.checks].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0))) {
            const name = truncate(stripUrls(check.publisher ?? ''), 60);
            if (!name || (check.rating !== 'false' && check.rating !== 'unproven')) continue;
            const known = raters.get(check.publisherId);
            if (!known) raters.set(check.publisherId, { name, rating: check.rating, core: claimCore(group.title, check.tokens) });
            else if (check.rating === 'unproven') known.rating = 'unproven';
        }
        const list = [...raters.values()];
        for (const seed of list) {
            const agreeing = list.filter(other => other === seed || sameClaim(seed.core, other.core));
            const falseCount = agreeing.filter(rater => rater.rating === 'false').length;
            if (!best || agreeing.length > best.raters.length || (agreeing.length === best.raters.length && falseCount > best.falseCount)) best = { raters: agreeing, falseCount };
        }
    }
    if (!best || best.raters.length < 2) return null;
    const rated = best.raters.slice(0, 6);
    const falseBy = rated.filter(rater => rater.rating === 'false').map(rater => rater.name);
    const unprovenBy = rated.filter(rater => rater.rating === 'unproven').map(rater => rater.name);
    const parts = [];
    if (falseBy.length) parts.push(`${checkers(falseBy)} rated this claim false or misleading`);
    if (unprovenBy.length) parts.push(falseBy.length ? `${joinNames(unprovenBy)} rated it unproven or missing context` : `${checkers(unprovenBy)} rated this claim unproven or missing context`);
    return { v: FLAG_VERSION, kind: falseBy.length >= 2 ? 'false' : 'unproven', by: [...falseBy, ...unprovenBy], text: `${parts.join('; ')}.` };
}

// A flag from an earlier run is kept only if it was made under the current rules and the story
// (including any newer outlet headlines) still reads like a claim being passed on.
export function keepFlag(story) {
    return story?.flag?.v === FLAG_VERSION && FLAG_KINDS.includes(story.flag.kind) && readsLikeClaim(story) ? story.flag : null;
}

export function buildStories(items, factCheckItems = [], now = Date.now()) {
    const checks = prepareFactChecks(factCheckItems);
    return clusterStories(items, { now }).map(story => ({ ...story, flag: flagStory(story, checks) }));
}

/* ---------- Ranking ---------- */

// No outlet counts as more trustworthy than another: ranking uses only how recent a story is, how
// many different outlets carry it, how long it stays in the news and how many regions cover it.
const REGIONS = new Map(FEEDS.map(feed => [publisherId(feed.publisher), feed.region]));
const breadth = (story, full) => Math.min(1, Math.log(1 + story.sources.length) / Math.log(1 + full));
const decay = (age, halfLife) => 0.5 ** (Math.max(0, age) / halfLife);

export function regionCount(story) {
    return new Set(story.sources.map(source => source.region || REGIONS.get(source.id) || '').filter(Boolean)).size;
}

export function latestScore(story, now = Date.now()) {
    return 100 * (0.6 * decay(now - story.lastSeen, 10 * HOUR) + 0.4 * breadth(story, 8));
}

export function bigScore(story, now = Date.now()) {
    const span = Math.min(1, Math.max(0, story.lastSeen - story.firstSeen) / (4 * DAY));
    const regions = Math.min(1, Math.max(0, regionCount(story) - 1) / 3);
    return 100 * (0.4 * breadth(story, 10) + 0.15 * regions + 0.25 * span + 0.2 * decay(now - story.lastSeen, 7 * DAY));
}

// Stories first reported in the last 48 hours, newest and best covered first. Repeat coverage of
// one topic is pushed down so a single big event does not fill the whole list.
export function rankLatest(stories, now = Date.now(), { hours = 48, limit = 40 } = {}) {
    const ranked = (stories ?? [])
        .filter(story => story.firstSeen <= now + 5 * 60000 && now - story.firstSeen <= hours * HOUR)
        .map(story => ({ ...story, score: latestScore(story, now) }))
        .sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen);
    const seen = [];
    return ranked
        .map(story => {
            const topic = topicEntities(story);
            const repeats = seen.filter(other => [...topic].filter(token => other.has(token)).length >= 2).length;
            seen.push(topic);
            return { story, value: story.score * 0.82 ** repeats };
        })
        .sort((a, b) => b.value - a.value || b.story.lastSeen - a.story.lastSeen)
        .slice(0, limit)
        .map(item => item.story);
}

// Names and numbers that most of a story's headlines share; two stories sharing two of them are
// treated as the same topic in the month-long view.
function topicEntities(story) {
    const counts = new Map();
    for (const source of story.sources) for (const [token, entity] of tokenize(source.title)) if (entity) counts.set(token, (counts.get(token) ?? 0) + 1);
    const needed = Math.max(2, Math.ceil(story.sources.length / 2));
    return new Set([...counts].filter(([, count]) => count >= needed).map(([token]) => token));
}

// Month-long view: stories carried by many different outlets (at least three), ideally across
// several regions, that stayed in the news for days. Stories flagged by fact-checkers are never
// eligible. Several reports about one topic collapse into the best-scoring one, which records how
// many it absorbed.
export function rankBig(stories, now = Date.now(), { days = 30, limit = 20, minPublishers = 3 } = {}) {
    const ranked = (stories ?? [])
        .filter(story => !story.flag && new Set(story.sources.map(source => source.id ?? source.name)).size >= minPublishers && now - story.lastSeen <= days * DAY)
        .map(story => ({ ...story, score: bigScore(story, now) }))
        .sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen);
    const chosen = [];
    for (const story of ranked) {
        const topic = topicEntities(story);
        const twin = chosen.find(other => [...topic].filter(token => other.topic.has(token)).length >= 2);
        if (twin) {
            twin.story.related = (twin.story.related ?? 0) + 1;
            continue;
        }
        chosen.push({ story, topic });
    }
    return chosen.slice(0, limit).map(item => item.story);
}

/* ---------- Archive ---------- */

const ARCHIVE_SOURCES = 12;

function archiveRecord(story) {
    return {
        id: story.id,
        headline: story.headline,
        snippet: story.snippet,
        image: story.image,
        imageCredit: story.imageCredit,
        category: story.category,
        firstSeen: story.firstSeen,
        lastSeen: story.lastSeen,
        sources: story.sources.slice(0, ARCHIVE_SOURCES).map(source => ({ ...source })),
        ...(story.flag ? { flag: { ...story.flag } } : {})
    };
}

// Records written by earlier versions carry verdict fields (label, labelReason, factCheck); they
// are dropped on read so they never reach the page.
function readRecord(record) {
    const { label, labelReason, factCheck, ...rest } = record;
    return { ...rest, sources: record.sources.map(source => ({ ...source })) };
}

// Folds the current clusters into the stored multi-day records. A cluster matches a record by id
// or by headline similarity; the record keeps its id, first sighting and earliest headline per
// outlet. Returns { archive, stories }: `stories` are the current clusters (merged, so their
// source list, first sighting and id are stable across runs); `archive` is the pruned store.
export function mergeArchive(archive, stories, now = Date.now(), { days = 30, cap = 400, minPublishers = 2 } = {}) {
    const cutoff = now - days * DAY;
    const records = (archive?.stories ?? []).filter(record => record?.id && record.headline && Array.isArray(record.sources) && record.lastSeen >= cutoff).map(readRecord);
    const byId = new Map(records.map(record => [record.id, record]));
    const titlesOf = story => [story.headline, ...story.sources.map(source => source.title)];
    const corpus = createCorpus([...records.flatMap(titlesOf), ...stories.flatMap(titlesOf)]);
    const featuresOf = story => titlesOf(story).map(tokenize);
    const recordFeatures = new Map(records.map(record => [record.id, featuresOf(record)]));
    const claimed = new Set();
    const merged = [];

    for (const story of [...stories].sort((a, b) => b.sources.length - a.sources.length || a.firstSeen - b.firstSeen)) {
        let target = byId.get(story.id);
        if (target && claimed.has(target.id)) target = null;
        if (!target) {
            const live = featuresOf(story);
            let best = 0;
            for (const record of records) {
                if (claimed.has(record.id)) continue;
                for (const a of live) {
                    for (const b of recordFeatures.get(record.id)) {
                        const result = compare(a, b, corpus.weight);
                        if (sameEvent(result) && result.jaccard > best) {
                            best = result.jaccard;
                            target = record;
                        }
                    }
                }
            }
        }
        if (target) {
            claimed.add(target.id);
            target.firstSeen = Math.min(target.firstSeen, story.firstSeen);
            target.lastSeen = Math.max(target.lastSeen, story.lastSeen);
            const known = new Set(target.sources.map(source => source.id));
            for (const source of story.sources) if (!known.has(source.id) && target.sources.length < ARCHIVE_SOURCES) target.sources.push({ ...source });
            target.sources.sort((a, b) => a.published - b.published || a.name.localeCompare(b.name));
            if (!target.image && story.image) {
                target.image = story.image;
                target.imageCredit = story.imageCredit;
            }
            if (!target.snippet && story.snippet) target.snippet = story.snippet;
            if (story.flag) target.flag = { ...story.flag };
            merged.push({ story, record: target });
        } else {
            const record = archiveRecord(story);
            if (story.sources.length >= minPublishers) {
                records.push(record);
                byId.set(record.id, record);
                recordFeatures.set(record.id, featuresOf(record));
                claimed.add(record.id);
            }
            merged.push({ story, record });
        }
    }

    const keep = records
        .map(record => ({ record, score: bigScore(record, now) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, cap)
        .map(item => item.record)
        .sort((a, b) => b.lastSeen - a.lastSeen);

    return {
        archive: { version: 1, updatedAt: now, stories: keep },
        stories: merged.map(({ record }) => ({ ...record, sources: record.sources.map(source => ({ ...source })) }))
    };
}

/* ---------- Client shape ---------- */

const iso = ms => new Date(ms).toISOString();

// The only note a story can carry: which fact-checkers rated a matching claim, in their words.
function clientFlag(flag) {
    if (!flag || !FLAG_KINDS.includes(flag.kind)) return null;
    const by = (Array.isArray(flag.by) ? flag.by : []).map(name => truncate(stripUrls(String(name ?? '')), 60)).filter(Boolean).slice(0, 6);
    const text = truncate(stripUrls(String(flag.text ?? '')), 300);
    return by.length && text ? { kind: flag.kind, by, text } : null;
}

// Everything the browser may see. Article links are dropped and stray URLs are stripped from text;
// the only URL kept is the thumbnail address, which the page shows as an image and never links.
// Stories carry no verdict: just how each outlet reported them, plus a fact-check flag when one applies.
export function toClientStory(story) {
    const image = typeof story.image === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(story.image) ? story.image : '';
    return {
        id: story.id,
        headline: truncate(stripUrls(story.headline), 220),
        snippet: truncate(stripUrls(story.snippet), 220),
        image,
        imageCredit: image ? stripUrls(story.imageCredit ?? '') : '',
        sources: story.sources.map(source => ({ name: stripUrls(source.name), title: truncate(stripUrls(source.title ?? ''), 200), published: iso(source.published) })),
        publishedAt: iso(story.firstSeen),
        firstSeen: iso(story.firstSeen),
        lastSeen: iso(story.lastSeen),
        category: story.category,
        related: Math.max(0, Math.min(99, Math.round(story.related ?? 0))),
        flag: clientFlag(story.flag),
        score: Math.round((story.score ?? 0) * 10) / 10
    };
}
