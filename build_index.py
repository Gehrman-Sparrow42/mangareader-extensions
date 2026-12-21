"""Builds index.json, the list Mangayomi reads from an extension repository,
from sources.json.

Each source names its code file ("file", served from this repository) or a
full "sourceCodeUrl" (an upstream template such as Madara). Several sources
may share one file: the index entry gives each its own name and URLs.

    python build_index.py [--base URL]

--base is where this repository is served from; by default the raw GitHub
address in REPO_BASE. While testing, serve the folder locally and pass
--base http://127.0.0.1:8765.
"""

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_BASE = "https://raw.githubusercontent.com/Gehrman-Sparrow42/mangareader-extensions/main"

DEFAULTS = {
    "lang": "en",
    "typeSource": "single",
    "iconUrl": "",
    "dateFormat": "",
    "dateFormatLocale": "",
    "isNsfw": False,
    "hasCloudflare": False,
    "apiUrl": "",
    "isManga": True,
    "itemType": 0,
    "isFullData": False,
    "appMinVerReq": "0.5.0",
    "additionalParams": "",
    "sourceCodeLanguage": 1,
    "notes": "",
}


def build(base: str) -> list[dict]:
    sources = json.loads((ROOT / "sources.json").read_text(encoding="utf-8"))
    ids = [s["id"] for s in sources]
    if len(ids) != len(set(ids)):
        raise SystemExit("sources.json: duplicate id")
    entries = []
    for source in sources:
        entry = {**DEFAULTS, **{k: v for k, v in source.items() if k != "file"}}
        if "file" in source:
            if not (ROOT / source["file"]).is_file():
                raise SystemExit(f"{source['name']}: missing {source['file']}")
            entry["sourceCodeUrl"] = f"{base.rstrip('/')}/{source['file']}"
        if not entry.get("iconUrl"):
            domain = entry["baseUrl"].split("//", 1)[-1]
            entry["iconUrl"] = f"https://www.google.com/s2/favicons?sz=128&domain={domain}"
        entries.append(entry)
    return entries


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base", default=REPO_BASE, help="where this repository is served from")
    args = parser.parse_args()
    entries = build(args.base)
    (ROOT / "index.json").write_text(json.dumps(entries, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"index.json: {len(entries)} sources from {args.base}")


if __name__ == "__main__":
    main()
