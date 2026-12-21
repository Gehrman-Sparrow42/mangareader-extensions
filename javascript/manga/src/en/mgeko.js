const mangayomiSources = [{
    "id": 917305445,
    "name": "Mgeko",
    "lang": "en",
    "baseUrl": "https://www.mgeko.cc",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=mgeko.cc",
    "typeSource": "single",
    "itemType": 0,
    "version": "0.1.0",
    "pkgPath": "manga/src/en/mgeko.js"
}];

// Mgeko (formerly MangaGeko) serves plain HTML. A series' full chapter list
// is on /manga/<slug>/all-chapters/; a chapter's pages are the img.mgr-page
// elements of #chapter-reader, less the "Mgeko credits" image the site puts
// between and after them.
// Manga links are "/manga/<slug>/", chapter links "/reader/en/<chapter>/".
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

    abs(url) {
        if (!url) return "";
        if (url.startsWith("//")) return `https:${url}`;
        return url.startsWith("/") ? `${this.source.baseUrl}${url}` : url;
    }

    async doc(path) {
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        if (res.statusCode >= 400) throw new Error(`Mgeko: HTTP ${res.statusCode} for ${path}`);
        return new Document(res.body);
    }

    async list(path) {
        const doc = await this.doc(path);
        const list = [];
        for (const item of doc.select("li.novel-item")) {
            const a = item.selectFirst("a");
            const img = item.selectFirst("img");
            const name = (a.attr("title") || item.selectFirst(".novel-title").text).trim();
            if (!name) continue;
            list.push({
                name,
                imageUrl: this.abs(img.attr("data-src") || img.attr("src")),
                link: this.path(a.attr("href")),
            });
        }
        const hasNextPage = doc.selectFirst(".pagination a[rel=next], .pagination li.PagedList-skipToNext a").outerHtml !== "";
        return { list, hasNextPage };
    }

    // The browse page fills itself from this JSON endpoint.
    async browse(sort, page) {
        const res = await this.client.get(`${this.source.baseUrl}/browse-comics/ink/?page=${page}${sort ? `&sort=${sort}` : ""}`, this.getHeaders());
        const data = JSON.parse(res.body);
        const list = (data.results || []).map((r) => ({ name: r.title, imageUrl: this.abs(r.cover), link: this.path(r.url) }));
        return { list, hasNextPage: parseInt(data.page) < parseInt(data.pages) };
    }

    async getPopular(page) {
        return this.browse("views", page);
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        return this.browse("", page);
    }

    async search(query, page, filters) {
        if (parseInt(page) > 1) return { list: [], hasNextPage: false };
        const result = await this.list(`/search/?search=${encodeURIComponent(query.trim())}`);
        return { list: result.list, hasNextPage: false };
    }

    statusCode(text) {
        const t = String(text).toLowerCase();
        if (t.includes("ongoing")) return 0;
        if (t.includes("completed")) return 1;
        if (t.includes("hiatus")) return 2;
        if (t.includes("dropped") || t.includes("cancel")) return 3;
        return 5;
    }

    // "/reader/en/i-m-an-evil-god-xxa-chapter-567-5-eng-li/" -> "567.5"
    chapterNumber(href) {
        const m = String(href).match(/chapter-(\d+)(?:-(\d+))?/);
        return m ? (m[2] ? `${m[1]}.${m[2]}` : m[1]) : "";
    }

    async getDetail(url) {
        let path = this.path(url);
        if (!path.startsWith("/manga/")) path = `/manga/${path.replace(/^\/+|\/+$/g, "")}/`;
        if (!path.endsWith("/")) path += "/";
        const doc = await this.doc(path);
        const statusText = doc.select(".header-stats span, .novel-info span")
            .map((s) => s.text).find((t) => /ongoing|completed|hiatus|dropped/i.test(t)) || "";
        const all = await this.doc(`${path}all-chapters/`);
        const chapters = [];
        for (const li of all.select("ul.chapter-list li")) {
            const a = li.selectFirst("a");
            const href = a.attr("href");
            if (!href) continue;
            const number = this.chapterNumber(href);
            const date = new Date(li.selectFirst("time").attr("datetime").replace(/\b(a|p)\.m\./, "$1m")).valueOf();
            chapters.push({
                name: number ? `Chapter ${number}` : a.text.trim(),
                url: this.path(href),
                dateUpload: String(isNaN(date) ? Date.now() : date),
            });
        }
        const img = doc.selectFirst("figure.cover img, .fixed-img img");
        return {
            name: doc.selectFirst("h1.novel-title").text.trim(),
            imageUrl: this.abs(img.attr("data-src") || img.attr("src")),
            description: doc.selectFirst(".summary .content, p.description").text.trim(),
            author: doc.select(".author a").map((a) => a.text.trim()).filter(Boolean).join(", "),
            genre: doc.select(".categories a").map((a) => a.text.trim()).filter(Boolean),
            status: this.statusCode(statusText),
            chapters,
        };
    }

    async getPageList(url) {
        const doc = await this.doc(this.path(url));
        const pages = [];
        const seen = new Set();
        for (const img of doc.select("#chapter-reader img.mgr-page")) {
            const src = img.attr("src") || img.attr("data-src");
            if (!src || seen.has(src) || /credits/i.test(src) || /credits/i.test(img.attr("alt"))) continue;
            seen.add(src);
            pages.push({ url: this.abs(src), headers: this.getHeaders() });
        }
        return pages;
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}
