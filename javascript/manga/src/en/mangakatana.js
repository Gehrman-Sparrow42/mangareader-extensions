const mangayomiSources = [{
    "id": 917305446,
    "name": "MangaKatana",
    "lang": "en",
    "baseUrl": "https://mangakatana.com",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=mangakatana.com",
    "typeSource": "single",
    "itemType": 0,
    "version": "0.1.1",
    "pkgPath": "manga/src/en/mangakatana.js"
}];

// MangaKatana serves plain HTML. A chapter page declares two image arrays,
// one a decoy; the real one is the array the page's script hands to
// "data-src". A search with a single hit redirects straight to that series.
// Manga links are "/manga/<slug>.<id>", chapter links "/manga/<slug>.<id>/c<n>".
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

    async get(path) {
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        if (res.statusCode >= 400) throw new Error(`MangaKatana: HTTP ${res.statusCode} for ${path}`);
        return res;
    }

    parseList(doc) {
        const list = [];
        for (const item of doc.select("#book_list .item")) {
            const a = item.selectFirst(".title a");
            const name = a.text.trim();
            if (!name) continue;
            list.push({ name, imageUrl: item.selectFirst(".media img").attr("src"), link: this.path(a.attr("href")) });
        }
        const hasNextPage = doc.selectFirst("a.next.page-numbers").outerHtml !== "";
        return { list, hasNextPage };
    }

    async getPopular(page) {
        const res = await this.get(`/manga/page/${page}?filter=1&order=numc`);
        return this.parseList(new Document(res.body));
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        const res = await this.get(`/latest/page/${page}`);
        return this.parseList(new Document(res.body));
    }

    async search(query, page, filters) {
        // "/page/1?search=" finds nothing: the first page has no /page/ prefix.
        const prefix = parseInt(page) > 1 ? `/page/${page}` : "/";
        const res = await this.get(`${prefix}?search=${encodeURIComponent(query.trim())}&search_by=book_name`);
        const doc = new Document(res.body);
        const single = doc.selectFirst("#single_book h1.heading").text.trim();
        if (single) {
            const canonical = res.body.match(/<meta property="og:url" content="([^"]+)"/);
            return {
                list: [{ name: single, imageUrl: doc.selectFirst("#single_book .cover img").attr("src"), link: this.path(canonical ? canonical[1] : res.request.url) }],
                hasNextPage: false,
            };
        }
        return this.parseList(doc);
    }

    statusCode(text) {
        const t = String(text).toLowerCase();
        if (t.includes("ongoing")) return 0;
        if (t.includes("completed")) return 1;
        return 5;
    }

    async getDetail(url) {
        let path = this.path(url);
        if (!path.startsWith("/manga/")) path = `/manga/${path.replace(/^\/+|\/+$/g, "")}`;
        const html = (await this.get(path)).body;
        const doc = new Document(html);
        // Read the chapter table from the markup itself: the app's HTML
        // parser found no rows in it, though the selectors match in a browser.
        const chapters = [];
        const re = /<div class="chapter">\s*<a href="([^"]+)"[^>]*>([^<]+)<\/a>[\s\S]*?<div class="update_time">([^<]*)<\/div>/g;
        let m;
        while ((m = re.exec(html)) !== null) {
            const date = new Date(m[3].trim().replace(/-/g, " ")).valueOf();
            chapters.push({ name: m[2].trim(), url: this.path(m[1]), dateUpload: String(isNaN(date) ? Date.now() : date) });
        }
        return {
            name: doc.selectFirst("h1.heading").text.trim(),
            imageUrl: doc.selectFirst("#single_book .cover img").attr("src"),
            description: doc.selectFirst(".summary > p").text.trim(),
            author: doc.select(".author").map((a) => a.text.trim()).filter(Boolean).join(", "),
            genre: doc.select(".genres > a").map((a) => a.text.trim()).filter(Boolean),
            status: this.statusCode(doc.selectFirst(".value.status").text),
            chapters,
        };
    }

    async getPageList(url) {
        const html = (await this.get(this.path(url))).body;
        const nameMatch = html.match(/data-src['"]\s*,\s*(\w+)/);
        let arrayText = null;
        if (nameMatch) {
            const m = html.match(new RegExp(`var\\s+${nameMatch[1]}\\s*=\\s*\\[([^\\]]*)\\]`));
            if (m) arrayText = m[1];
        }
        if (arrayText === null) throw new Error("MangaKatana: page list not found");
        const urls = [];
        const re = /'([^']+)'/g;
        let m;
        while ((m = re.exec(arrayText)) !== null) urls.push(m[1]);
        return urls.map((src) => ({ url: src, headers: this.getHeaders() }));
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}
