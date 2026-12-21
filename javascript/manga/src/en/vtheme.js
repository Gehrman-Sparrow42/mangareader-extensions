const mangayomiSources = [{
    "id": 917305442,
    "name": "Vortex Scans",
    "lang": "en",
    "baseUrl": "https://vortexscans.org",
    "apiUrl": "https://api.vortexscans.org",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=vortexscans.org",
    "typeSource": "single",
    "itemType": 0,
    "version": "0.1.1",
    "pkgPath": "manga/src/en/vtheme.js"
}];

// Shared by the sites on the "vtheme" scanlation platform (Vortex Scans,
// Hive Toons, ...): each index entry sets its own name, baseUrl and apiUrl.
// The platform has a JSON API for the catalogue and chapter lists. Its
// chapter API refuses page lists ("open this chapter on the website"), so
// pages come from the chapter's HTML.
// Manga links are "/series/<slug>", chapter links "/series/<slug>/<chapter>".
class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    getHeaders(url) {
        return { Referer: `${this.source.baseUrl}/` };
    }

    // Origin goes to the API only: on site pages it trips a bot shield that
    // answers with a cookie-setting redirect loop.
    async api(path) {
        const headers = { ...this.getHeaders(), Origin: this.source.baseUrl };
        const res = await this.client.get(`${this.source.apiUrl}${path}`, headers);
        if (res.statusCode >= 400) throw new Error(`${this.source.name}: HTTP ${res.statusCode} for ${path}`);
        return JSON.parse(res.body);
    }

    toManga(post) {
        return { name: post.postTitle, imageUrl: post.featuredImage, link: `/series/${post.slug}` };
    }

    // The API lists novels and comics together; this source shows comics.
    async query(params, page) {
        const perPage = 24;
        const data = await this.api(`/api/query?page=${page}&perPage=${perPage}&${params}`);
        const posts = (data.posts || []).filter((p) => !p.isNovel);
        const total = data.totalCount ?? 0;
        return { list: posts.map((p) => this.toManga(p)), hasNextPage: parseInt(page) * perPage < total };
    }

    async getPopular(page) {
        return this.query("orderBy=totalViews", page);
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        return this.query("orderBy=lastChapterAddedAt", page);
    }

    async search(query, page, filters) {
        return this.query(`searchTerm=${encodeURIComponent(query.trim())}`, page);
    }

    statusCode(status) {
        return { ONGOING: 0, COMPLETED: 1, HIATUS: 2, DROPPED: 3, CANCELLED: 3 }[status] ?? 5;
    }

    stripHtml(html) {
        return String(html || "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>\s*/gi, "\n\n")
            .replace(/<[^>]+>/g, "")
            .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
            .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
            .trim();
    }

    slugOf(url) {
        const match = String(url).match(/series\/([^/?#]+)/);
        return match ? match[1] : String(url).replace(/^\/+|\/+$/g, "");
    }

    async getDetail(url) {
        const slug = this.slugOf(url);
        const data = await this.api(`/api/post?postSlug=${encodeURIComponent(slug)}`);
        const post = data.post;
        // The API takes at most 999 chapters a request.
        const take = 999;
        let all = [];
        for (let skip = 0; ; skip += take) {
            const list = await this.api(`/api/chapters?postId=${post.id}&skip=${skip}&take=${take}&order=desc`);
            const batch = (list.post && list.post.chapters) || [];
            all = all.concat(batch);
            if (batch.length < take) break;
        }
        // Locked chapters are paid early access: they open only after buying,
        // so they are left out rather than shown and failing to load.
        const chapters = all
            .filter((c) => c.isAccessible !== false && !c.isLocked)
            .map((c) => ({
                name: `Chapter ${c.number}${c.title ? ` - ${c.title}` : ""}`,
                url: `/series/${slug}/${c.slug}`,
                dateUpload: String(new Date(c.createdAt).valueOf()),
            }));
        return {
            name: post.postTitle,
            imageUrl: post.featuredImage,
            description: this.stripHtml(post.postContent),
            author: post.author || "",
            artist: post.artist || "",
            genre: (post.genres || []).map((g) => g.name),
            status: this.statusCode(post.seriesStatus),
            chapters,
        };
    }

    async getPageList(url) {
        const path = url.startsWith("http") ? url.replace(/^https?:\/\/[^/]+/, "") : url;
        const slug = this.slugOf(path);
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        const doc = new Document(res.body);
        // Story pages live under /upload/series/<slug>/; the cover, logos and
        // any promotional images are stored elsewhere and are skipped.
        const marker = `/upload/series/${slug}/`;
        const seen = new Set();
        const images = [];
        for (const img of doc.select("img")) {
            const src = img.attr("src") || img.attr("data-src");
            if (!src || src.indexOf(marker) === -1 || seen.has(src)) continue;
            seen.add(src);
            images.push({ src, width: parseInt(img.attr("width")) || 0, height: parseInt(img.attr("height")) || 0 });
        }
        return dropBanners(images).map((im) => ({ url: im.src, headers: this.getHeaders() }));
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}


// Chapters may open with a credits / "join our discord" banner: a landscape
// image wider than the story strips. Short pieces of a strip are landscape
// too but as wide as the strip, so they stay.
function dropBanners(images) {
    const widths = images.filter((im) => im.height > im.width).map((im) => im.width).sort((a, b) => a - b);
    if (widths.length < images.length / 2) return images;
    const strip = widths[Math.floor(widths.length / 2)];
    return images.filter((im) => !(im.width > im.height && im.width > strip * 1.3));
}