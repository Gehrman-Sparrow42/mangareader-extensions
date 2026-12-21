const mangayomiSources = [{
    "id": 917305444,
    "name": "Lagoon Scans",
    "lang": "en",
    "baseUrl": "https://lagoonscans.net",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=lagoonscans.net",
    "typeSource": "mangareader",
    "itemType": 0,
    "version": "0.1.0",
    "pkgPath": "manga/src/en/mangathemesia.js"
}];

// Shared by WordPress sites on the MangaThemesia theme (Lagoon Scans, ...):
// each index entry sets its own name and baseUrl. Pages come from the
// reader's ts_reader.run({...}) JSON, never from the page's ad slots.
// Manga links are "/manga/<slug>/", chapter links "/<slug>-chapter-<n>/".
class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    getHeaders(url) {
        return { Referer: `${this.source.baseUrl}/` };
    }

    path(url) {
        return String(url).replace(/^https?:\/\/[^/]+/, "");
    }

    async page(path) {
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        if (res.statusCode >= 400) throw new Error(`${this.source.name}: HTTP ${res.statusCode} for ${path}`);
        return res.body;
    }

    async list(path) {
        const doc = new Document(await this.page(path));
        const list = [];
        for (const item of doc.select(".listupd .bsx, .bs .bsx")) {
            const a = item.selectFirst("a");
            const img = item.selectFirst("img");
            const name = (a.attr("title") || item.selectFirst(".tt").text).trim();
            if (!name) continue;
            list.push({
                name,
                imageUrl: img.attr("data-src") || img.attr("data-lazy-src") || img.attr("src"),
                link: this.path(a.attr("href")),
            });
        }
        const hasNextPage = doc.selectFirst(".hpage a.r, .pagination a.next, a.next.page-numbers").outerHtml !== "";
        return { list, hasNextPage };
    }

    async getPopular(page) {
        return this.list(`/manga/?page=${page}&order=popular`);
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        return this.list(`/manga/?page=${page}&order=update`);
    }

    async search(query, page, filters) {
        return this.list(`/page/${page}/?s=${encodeURIComponent(query.trim())}`);
    }

    statusCode(text) {
        const t = String(text).toLowerCase();
        if (t.includes("ongoing")) return 0;
        if (t.includes("completed")) return 1;
        if (t.includes("hiatus")) return 2;
        if (t.includes("dropped") || t.includes("cancel")) return 3;
        return 5;
    }

    async getDetail(url) {
        let path = this.path(url);
        if (!path.startsWith("/")) path = `/manga/${path.replace(/\/+$/, "")}/`;
        const doc = new Document(await this.page(path));
        const info = {};
        for (const row of doc.select(".imptdt, .infotable tr, .fmed")) {
            const text = row.text.replace(/\s+/g, " ").trim();
            const m = text.match(/^(Status|Author|Artist|Type)\s*:?\s*(.*)$/i) ||
                text.match(/^(.*?)\s+(Status|Author|Artist)$/i);
            if (m) {
                const key = (/^(Status|Author|Artist|Type)$/i.test(m[1]) ? m[1] : m[2]).toLowerCase();
                const value = (/^(Status|Author|Artist|Type)$/i.test(m[1]) ? m[2] : m[1]).trim();
                if (value && value !== "-") info[key] = value;
            }
        }
        const chapters = [];
        for (const li of doc.select("#chapterlist li")) {
            const a = li.selectFirst("a");
            const href = a.attr("href");
            if (!href) continue;
            const date = new Date(li.selectFirst(".chapterdate").text.trim()).valueOf();
            chapters.push({
                name: li.selectFirst(".chapternum").text.trim() || a.text.trim(),
                url: this.path(href),
                dateUpload: String(isNaN(date) ? Date.now() : date),
            });
        }
        const img = doc.selectFirst(".thumb img, .seriestucontl img, .infomanga img");
        return {
            name: doc.selectFirst("h1.entry-title").text.trim(),
            imageUrl: img.attr("data-src") || img.attr("data-lazy-src") || img.attr("src"),
            description: doc.selectFirst(".entry-content[itemprop=description], .seriestuhead .entry-content").text.trim(),
            author: info.author || "",
            artist: info.artist || "",
            genre: doc.select(".mgen a, .seriestugenre a").map((a) => a.text.trim()),
            status: this.statusCode(info.status || ""),
            chapters,
        };
    }

    async getPageList(url) {
        const html = await this.page(this.path(url));
        const m = html.match(/ts_reader\.run\((\{[\s\S]*?\})\);/);
        let images = [];
        if (m) {
            const data = JSON.parse(m[1]);
            images = (data.sources && data.sources[0] && data.sources[0].images) || [];
        } else {
            const doc = new Document(html);
            images = doc.select("#readerarea img").map((img) => img.attr("data-src") || img.attr("src"));
        }
        return images.filter(Boolean).map((src) => ({ url: src.trim(), headers: this.getHeaders() }));
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}
