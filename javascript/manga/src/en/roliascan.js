const mangayomiSources = [{
    "id": 917305443,
    "name": "Rolia Scan",
    "lang": "en",
    "baseUrl": "https://roliascan.com",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=roliascan.com",
    "typeSource": "single",
    "itemType": 0,
    "version": "0.1.1",
    "pkgPath": "manga/src/en/roliascan.js"
}];

// Rolia Scan is a WordPress theme whose reader fills itself from JSON
// endpoints under /auth/ (they answer without an account): search, the
// chapter list and a chapter's images. Only those images are used, so the
// site's ad slots never reach the reader.
// Manga links are "/manga/<slug>/", chapter links "/read/<slug>/ch<n>-<id>/".
class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    getHeaders(url) {
        return { Referer: `${this.source.baseUrl}/` };
    }

    async json(path, body) {
        const url = `${this.source.baseUrl}${path}`;
        const headers = { ...this.getHeaders(), "Content-Type": "application/json", Accept: "application/json" };
        const res = body === undefined
            ? await this.client.get(url, headers)
            : await this.client.post(url, headers, body);
        if (res.statusCode >= 400) throw new Error(`Rolia Scan: HTTP ${res.statusCode} for ${path}`);
        return JSON.parse(res.body);
    }

    path(url) {
        return String(url).replace(/^https?:\/\/[^/]+/, "");
    }

    // Series appear as links to /manga/<slug>/ wrapping a cover image.
    async listPage(path) {
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        const doc = new Document(res.body);
        const seen = new Set();
        const list = [];
        for (const a of doc.select("a[href*='/manga/']")) {
            const link = this.path(a.attr("href"));
            if (!/^\/manga\/[^/]+\/?$/.test(link) || seen.has(link)) continue;
            const img = a.selectFirst("img");
            const name = (img.attr("alt") || a.attr("title") || a.text).trim();
            if (!name) continue;
            seen.add(link);
            list.push({ name, imageUrl: img.attr("src") || img.attr("data-src"), link });
        }
        return list;
    }

    // The browse page fills itself by script; the home page lists the
    // featured and latest series in its HTML, on a single page.
    async getPopular(page) {
        if (parseInt(page) > 1) return { list: [], hasNextPage: false };
        return { list: await this.listPage("/home"), hasNextPage: false };
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        return this.getPopular(page);
    }

    async search(query, page, filters) {
        if (parseInt(page) > 1) return { list: [], hasNextPage: false };
        const data = await this.json("/auth/search", JSON.stringify({ query: query.trim(), limit: 50 }));
        const list = (data.results || []).map((r) => ({
            name: r.title,
            imageUrl: r.thumbnail,
            link: `/manga/${r.slug}/`,
        }));
        return { list, hasNextPage: false };
    }

    decode(text) {
        return String(text || "")
            .replace(/&#8217;|&#039;|&#39;/g, "'").replace(/&#8216;/g, "'")
            .replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
            .trim();
    }

    meta(html, property) {
        const re = new RegExp(`<meta[^>]+(?:property|name)=['"]${property}['"][^>]+content=['"]([^'"]*)['"]`, "i");
        const m = html.match(re);
        return m ? this.decode(m[1]) : "";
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
        if (!path.startsWith("/manga/")) path = `/manga/${path.replace(/^\/+|\/+$/g, "")}/`;
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        const html = res.body;
        const doc = new Document(html);
        const idMatch = html.match(/data-manga-id="(\d+)"/);
        if (!idMatch) throw new Error(`Rolia Scan: no series at ${path} (HTTP ${res.statusCode})`);
        const mangaId = idMatch[1];

        const genre = [];
        for (const a of doc.select("a[href*='/tag/']")) {
            const g = a.text.trim();
            if (g && !genre.includes(g)) genre.push(g);
        }
        const statusMatch = html.match(/>\s*(Ongoing|Completed|Hiatus|Dropped|Cancelled)\s*</i);

        const chapters = [];
        for (let offset = 0; ; offset += 500) {
            const data = await this.json(`/auth/manga-chapters?manga_id=${mangaId}&offset=${offset}&limit=500&order=DESC`);
            const batch = data.chapters || [];
            for (const c of batch) {
                const title = c.title && c.title !== "N/A" ? ` - ${this.decode(c.title)}` : "";
                chapters.push({
                    name: `Chapter ${c.chapter}${title}`,
                    url: this.path(c.url),
                    dateUpload: String(this.relativeDate(c.date)),
                    scanlator: c.group_name || "",
                });
            }
            if (batch.length < 500) break;
        }

        return {
            name: this.decode(doc.selectFirst("h1").text),
            imageUrl: this.meta(html, "og:image"),
            description: this.meta(html, "og:description") || this.meta(html, "description"),
            genre,
            status: statusMatch ? this.statusCode(statusMatch[1]) : 5,
            chapters,
        };
    }

    // Dates come as "4 days ago" / "1 week ago"; a calendar date is parsed as is.
    relativeDate(text) {
        const now = Date.now();
        const m = String(text || "").match(/(\d+)\s*(second|minute|hour|day|week|month|year)/i);
        if (!m) {
            const t = new Date(text).valueOf();
            return isNaN(t) ? now : t;
        }
        const unit = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[m[2].toLowerCase()];
        return now - parseInt(m[1]) * unit;
    }

    async getPageList(url) {
        const path = this.path(url);
        const idMatch = path.match(/-(\d+)\/?$/);
        let chapterId = idMatch ? idMatch[1] : null;
        if (!chapterId) {
            const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
            const m = res.body.match(/data-chapter-id="(\d+)"/);
            if (!m) throw new Error(`Rolia Scan: no chapter id for ${path}`);
            chapterId = m[1];
        }
        const data = await this.json(`/auth/chapter-content?chapter_id=${chapterId}`);
        if (!data.success) throw new Error(data.message || "Rolia Scan: chapter not available");
        return (data.images || []).map((src) => ({ url: src, headers: this.getHeaders() }));
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}
