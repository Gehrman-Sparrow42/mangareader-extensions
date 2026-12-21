"""Fetches a page like a phone browser and prints what helps write a source:
the status, final URL, JSON blobs (__NEXT_DATA__, astro props) and selector
hints. Usage: python peek.py URL [regex-to-grep ...]"""

import json
import re
import sys
import urllib.request

UA = (
    "Mozilla/5.0 (Linux; Android 16; 2311DRK48G) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36"
)


def fetch(url: str) -> tuple[int, str, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, res.url, res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        return err.code, url, err.read().decode("utf-8", "replace")


def main() -> None:
    url, *patterns = sys.argv[1:]
    status, final, body = fetch(url)
    print(f"{status} {final} {len(body)} bytes")
    next_data = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', body, re.S)
    if next_data:
        data = json.loads(next_data.group(1))
        print("__NEXT_DATA__ pageProps keys:", list(data.get("props", {}).get("pageProps", {}).keys()))
        print("buildId:", data.get("buildId"))
    for pattern in patterns:
        for match in list(re.finditer(pattern, body, re.S))[:6]:
            start = max(0, match.start() - 150)
            print(f"--- /{pattern}/ @{match.start()}")
            print(re.sub(r"\s+", " ", body[start : match.end() + 350]))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
