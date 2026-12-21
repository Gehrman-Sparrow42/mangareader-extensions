# Personal Mangayomi extensions

Sources for the sites I read that the public repository lacks or gets wrong.
The app reads them from an `index.json` built from `sources.json`.

| Source | Site | File |
| --- | --- | --- |
| Flame Comics | flamecomics.xyz | `javascript/manga/src/en/flamecomics.js` |
| Vortex Scans | vortexscans.org | `javascript/manga/src/en/vtheme.js` |
| Hive Toons (was Void Scans) | hivetoons.org | `javascript/manga/src/en/vtheme.js` |
| Rolia Scan | roliascan.com | `javascript/manga/src/en/roliascan.js` |
| Lagoon Scans | lagoonscans.net | `javascript/manga/src/en/mangathemesia.js` |
| Mgeko | mgeko.cc | `javascript/manga/src/en/mgeko.js` |
| MangaKatana | mangakatana.com | `javascript/manga/src/en/mangakatana.js` |
| ManhuaPlus | manhuaplus.com | upstream Madara template |

Several entries share one file (a site platform); each entry's `baseUrl`
and `apiUrl` say which site it reads.

## Build and serve

```sh
python build_index.py --base http://127.0.0.1:8765
python -m http.server 8765 --bind 127.0.0.1
adb reverse tcp:8765 tcp:8765
```

Then in the app: Settings > Browse > Manga extensions repo > Add, with
`http://127.0.0.1:8765/index.json`. Installed sources keep working after the
server stops. For a hosted copy, build with `--base` set to its raw URL.
Bump a source's `version` (in `sources.json` and the file) so installed
copies update.

## Test

`harness/run.js` runs a source in Node the way the app does (cheerio for the
DOM):

```sh
cd harness && npm install
node run.js ../javascript/manga/src/en/mgeko.js all "Evil God"
```

Commands: `popular`, `latest`, `search <q>`, `detail <url>`, `pages <url>`,
`all <q>`. `HARNESS_SOURCE` (JSON) overrides the source entry, for shared
files.
