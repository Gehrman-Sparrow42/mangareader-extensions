// Runs a Mangayomi JS extension under Node with stand-ins for the app's
// runtime (Client, Document, Element, MProvider), to test a source from the
// PC before installing it on a device.
//
//   node run.js <extension.js> popular|latest
//   node run.js <extension.js> search "<query>"
//   node run.js <extension.js> detail "<manga link>"
//   node run.js <extension.js> pages "<chapter url>"
//   node run.js <extension.js> all "<query>"   search, then detail and pages
//                                               of the first hit's last chapter
//
// Like the app, selectFirst never returns null: a missing element reads as
// "" for text and attributes. Only attr(), text and the html getters are
// mirrored; the app's regex-based getSrc/getHref are not, so extensions here
// use attr().
const fs = require("fs");
const vm = require("vm");
const cheerio = require("cheerio");

const UA =
  "Mozilla/5.0 (Linux; Android 16; 2311DRK48G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36";

class Client {
  constructor(reqcopyWith) {
    this.reqcopyWith = reqcopyWith;
  }
  async _send(method, url, headers, body) {
    const h = { "User-Agent": UA, ...(headers || {}) };
    let payload;
    if (body !== undefined && body !== null) {
      payload = typeof body === "string" ? body : JSON.stringify(body);
      if (typeof body !== "string" && !Object.keys(h).some((k) => k.toLowerCase() === "content-type"))
        h["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { method, headers: h, body: payload, redirect: "follow" });
    const text = method === "HEAD" ? "" : await res.text();
    if (process.env.HARNESS_TRACE) console.error(`  ${method} ${url} -> ${res.status} (${text.length} bytes)`);
    return { body: text, statusCode: res.status, headers: Object.fromEntries(res.headers), request: { url: res.url } };
  }
  get(url, headers) { return this._send("GET", url, headers); }
  head(url, headers) { return this._send("HEAD", url, headers); }
  post(url, headers, body) { return this._send("POST", url, headers, body); }
  put(url, headers, body) { return this._send("PUT", url, headers, body); }
  delete(url, headers, body) { return this._send("DELETE", url, headers, body); }
  patch(url, headers, body) { return this._send("PATCH", url, headers, body); }
}

class Element {
  constructor($, node) {
    this.$ = $;
    this.node = node;
  }
  get _q() { return this.node ? this.$(this.node) : null; }
  get text() { return this._q ? this._q.text() : ""; }
  get outerHtml() { return this._q ? this.$.html(this.node) : ""; }
  get innerHtml() { return this._q ? this._q.html() ?? "" : ""; }
  get className() { return this.attr("class"); }
  get localName() { return this.node ? this.node.name ?? "" : ""; }
  // The app reads these with regexes over outerHtml; plain attributes are
  // close enough to run upstream extensions here.
  get getSrc() { return this.attr("src"); }
  get getHref() { return this.attr("href"); }
  get getDataSrc() { return this.attr("data-src"); }
  get getImg() { return this._q ? this._q.find("img").attr("src") ?? this.attr("src") : ""; }
  attr(name) { return this._q ? this._q.attr(name) ?? "" : ""; }
  hasAttr(name) { return this._q ? this._q.attr(name) !== undefined : false; }
  selectFirst(sel) { return new Element(this.$, this._q ? this._q.find(sel).get(0) : null); }
  select(sel) { return this._q ? this._q.find(sel).toArray().map((n) => new Element(this.$, n)) : []; }
  get children() { return this._q ? this._q.children().toArray().map((n) => new Element(this.$, n)) : []; }
  get parent() { return new Element(this.$, this._q ? this._q.parent().get(0) : null); }
  get nextElementSibling() { return new Element(this.$, this._q ? this._q.next().get(0) : null); }
  get previousElementSibling() { return new Element(this.$, this._q ? this._q.prev().get(0) : null); }
}

class Document extends Element {
  constructor(html) {
    const $ = cheerio.load(html);
    super($, $.root().get(0));
  }
  get body() { return this.selectFirst("body"); }
  get head() { return this.selectFirst("head"); }
}

function show(label, value) {
  console.log(`\n== ${label}`);
  console.log(JSON.stringify(value, null, 2).slice(0, 4000));
}

async function main() {
  const [file, cmd, arg] = process.argv.slice(2);
  const ctxCode = fs.readFileSync(file, "utf8");
  // Preferences start empty, as on a fresh install: getString answers its default.
  class SharedPreferences {
    get() { return undefined; }
    getString(key, defaultValue) { return defaultValue; }
    setString() {}
  }
  const ctx = { console, Client, Document, Element, SharedPreferences, URL, URLSearchParams, setTimeout, parseDates: () => "", MProvider: class MProvider {} };
  vm.createContext(ctx);
  vm.runInContext(`${ctxCode}\n;globalThis.__sources = mangayomiSources; globalThis.__Ext = DefaultExtension;`, ctx, { filename: file });
  // HARNESS_SOURCE='{"name":..,"baseUrl":..}' stands in for an index entry
  // that reuses this file for another site.
  const meta = { ...ctx.__sources[0], ...JSON.parse(process.env.HARNESS_SOURCE || "{}") };
  const ext = new ctx.__Ext();
  Object.defineProperty(ext, "source", { get: () => meta });
  const filters = () => (typeof ext.getFilterList === "function" ? ext.getFilterList() : []);

  if (cmd === "popular") show("popular", await ext.getPopular(1));
  else if (cmd === "latest") show("latest", await ext.getLatestUpdates(1));
  else if (cmd === "search") show("search", await ext.search(arg, 1, filters()));
  else if (cmd === "detail") {
    const d = await ext.getDetail(arg);
    show("detail", { ...d, chapters: `${d.chapters.length} chapters`, first: d.chapters.slice(0, 3), last: d.chapters.slice(-2) });
  } else if (cmd === "pages") show("pages", await ext.getPageList(arg));
  else if (cmd === "all") {
    const s = await ext.search(arg, 1, filters());
    console.log(`search "${arg}": ${s.list.length} results, hasNextPage=${s.hasNextPage}`);
    s.list.slice(0, 3).forEach((m) => console.log(`  ${m.name} | ${m.link} | ${m.imageUrl}`));
    if (!s.list.length) process.exit(1);
    const d = await ext.getDetail(s.list[0].link);
    console.log(`detail: status=${d.status} author=${d.author} genres=${(d.genre || []).length} desc=${(d.description || "").length}ch img=${d.imageUrl}`);
    console.log(`chapters: ${d.chapters.length}`);
    d.chapters.slice(0, 2).concat(d.chapters.slice(-1)).forEach((c) => console.log(`  ${c.name} | ${c.url} | ${c.dateUpload}`));
    if (!d.chapters.length) process.exit(1);
    const p = await ext.getPageList(d.chapters[0].url);
    console.log(`pages of "${d.chapters[0].name}": ${p.length}`);
    p.slice(0, 2).concat(p.slice(-1)).forEach((x) => console.log(`  ${typeof x === "string" ? x : x.url}`));
    if (!p.length) process.exit(1);
  } else {
    console.error("usage: node run.js <ext.js> popular|latest|search|detail|pages|all [arg]");
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
