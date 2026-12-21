const mangayomiSources = [{
    "id": 917305441,
    "name": "Flame Comics",
    "lang": "en",
    "baseUrl": "https://flamecomics.xyz",
    "apiUrl": "",
    "iconUrl": "https://www.google.com/s2/favicons?sz=128&domain=flamecomics.xyz",
    "typeSource": "single",
    "itemType": 0,
    "version": "0.1.0",
    "pkgPath": "manga/src/en/flamecomics.js"
}];

// Flame Comics is a Next.js site: every page carries its data as JSON in
// __NEXT_DATA__, and /api/series lists the whole catalogue in one response.
// Manga links are "/series/<id>", chapter links "/series/<id>/<token>".
class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    get cdn() {
        return "https://cdn.flamecomics.xyz/uploads/images/series";
    }

    getHeaders(url) {
        return { Referer: `${this.source.baseUrl}/` };
    }

    async pageProps(path) {
        const res = await this.client.get(`${this.source.baseUrl}${path}`, this.getHeaders());
        const match = res.body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (!match) throw new Error(`Flame Comics: no page data at ${path} (HTTP ${res.statusCode})`);
        return JSON.parse(match[1]).props.pageProps;
    }

    async catalogue() {
        const res = await this.client.get(`${this.source.baseUrl}/api/series`, this.getHeaders());
        return JSON.parse(res.body).map((s) => ({
            name: s.label,
            imageUrl: `${this.cdn}/${s.id}/${s.image}`,
            link: `/series/${s.id}`,
            status: s.status,
        }));
    }

    paginate(list, page) {
        const size = 30;
        const start = (parseInt(page) - 1) * size;
        return {
            list: list.slice(start, start + size).map(({ name, imageUrl, link }) => ({ name, imageUrl, link })),
            hasNextPage: start + size < list.length,
        };
    }

    async getPopular(page) {
        return this.paginate(await this.catalogue(), page);
    }

    get supportsLatest() {
        return true;
    }

    async getLatestUpdates(page) {
        const props = await this.pageProps("/");
        const latest = (props.latestEntries && props.latestEntries.blocks) || [];
        const seen = new Set();
        const list = [];
        for (const block of latest) {
            for (const s of block.series || []) {
                if (seen.has(s.series_id)) continue;
                seen.add(s.series_id);
                list.push({ name: s.title, imageUrl: `${this.cdn}/${s.series_id}/${s.cover}`, link: `/series/${s.series_id}` });
            }
        }
        if (!list.length) return this.getPopular(page);
        return { list: parseInt(page) === 1 ? list : [], hasNextPage: false };
    }

    async search(query, page, filters) {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const list = (await this.catalogue()).filter((s) => {
            const name = s.name.toLowerCase();
            return words.every((w) => name.includes(w));
        });
        return this.paginate(list, page);
    }

    statusCode(status) {
        return { Ongoing: 0, Completed: 1, Hiatus: 2, Dropped: 3, Cancelled: 3 }[status] ?? 5;
    }

    // Some fields come as Python-style list strings: "['Action', 'Fantasy']".
    listField(value) {
        if (Array.isArray(value)) return value;
        if (!value) return [];
        return String(value)
            .replace(/^\[|\]$/g, "")
            .split(/',\s*'|",\s*"/)
            .map((x) => x.replace(/^['"\s]+|['"\s]+$/g, ""))
            .filter(Boolean);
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

    seriesId(url) {
        const match = String(url).match(/series\/(\d+)/) || String(url).match(/^(\d+)$/);
        return match ? match[1] : url;
    }

    async getDetail(url) {
        const id = this.seriesId(url);
        const props = await this.pageProps(`/series/${id}`);
        const s = props.series;
        const chapters = (props.chapters || []).map((c) => {
            const number = parseFloat(c.chapter);
            let name = `Chapter ${isNaN(number) ? c.chapter : number}`;
            if (c.title) name += ` - ${c.title}`;
            return {
                name,
                url: `/series/${id}/${c.token}`,
                dateUpload: String(parseInt(c.release_date || c.unix_timestamp || 0) * 1000),
            };
        });
        return {
            name: s.title,
            imageUrl: `${this.cdn}/${id}/${s.cover}`,
            description: this.stripHtml(s.description),
            author: this.listField(s.author).join(", "),
            artist: this.listField(s.artist).join(", "),
            genre: this.listField(s.tags).concat(s.type ? [s.type] : []),
            status: this.statusCode(s.status),
            chapters,
        };
    }

    async getPageList(url) {
        const path = url.startsWith("http") ? url.replace(this.source.baseUrl, "") : url;
        const props = await this.pageProps(path.startsWith("/") ? path : `/${path}`);
        const chapter = props.chapter;
        const images = Array.isArray(chapter.images) ? chapter.images : Object.values(chapter.images || {});
        const base = `${this.cdn}/${chapter.series_id}/${chapter.token}`;
        return dropBanners(images).map((im) => ({
            url: `${base}/${im.name}`,
            headers: this.getHeaders(),
        }));
    }

    getFilterList() {
        return [];
    }

    getSourcePreferences() {
        return [];
    }
}


// Each chapter opens with a "scanlation staff / join our discord" banner: a
// landscape image wider than the story strips. Short pieces of a strip are
// landscape too but as wide as the strip, so they stay; so do the spreads of
// a manga whose pages are not tall strips.
function dropBanners(images) {
    const widths = images.filter((im) => im.height > im.width).map((im) => im.width).sort((a, b) => a - b);
    if (widths.length < images.length / 2) return images;
    const strip = widths[Math.floor(widths.length / 2)];
    return images.filter((im) => !(im.width > im.height && im.width > strip * 1.3));
}