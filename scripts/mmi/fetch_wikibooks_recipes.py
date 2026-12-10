#!/usr/bin/env python3
"""Fetch a small, attributable recipe corpus from Wikibooks Cookbook.

Wikibooks text is licensed CC BY-SA 4.0. This script stores the raw extract,
source URL, revision id and licence so downstream dataset builders can keep
provenance. It intentionally uses the public MediaWiki API and does not bypass
rate limits.

Example:
  python scripts/mmi/fetch_wikibooks_recipes.py --limit 300
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://en.wikibooks.org/w/api.php"
USER_AGENT = "MealMateMMI/0.1 (zero-budget research; contact: taztechnologies)"


def api(params: dict) -> dict:
    query = urllib.parse.urlencode({**params, "format": "json", "formatversion": "2"})
    request = urllib.request.Request(f"{API}?{query}", headers={"User-Agent": USER_AGENT})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 3:
                raise
            wait = int(error.headers.get("retry-after", "30")) + 2
            print(f"rate limited; waiting {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError("unreachable")


def category_members(limit: int) -> list[str]:
    titles: list[str] = []
    continuation: dict = {}
    while len(titles) < limit:
        payload = api(
            {
                "action": "query",
                "list": "categorymembers",
                "cmtitle": "Category:Recipes",
                "cmnamespace": "102",
                "cmlimit": "500",
                **continuation,
            }
        )
        for member in payload.get("query", {}).get("categorymembers", []):
            title = member.get("title", "")
            if title.startswith("Cookbook:"):
                titles.append(title)
                if len(titles) >= limit:
                    break
        continuation = payload.get("continue", {})
        if not continuation:
            break
        time.sleep(0.2)
    return titles


def clean_wikitext(value: str) -> str:
    text = re.sub(r"<!--.*?-->", "", value, flags=re.DOTALL)
    text = re.sub(r"<ref[^>]*>.*?</ref>", "", text, flags=re.DOTALL)
    text = re.sub(r"\[\[(?:File|Image|Category):[^\]]*\]\]", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", text)
    text = re.sub(r"\[\[([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(r"'{2,}", "", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def fetch_pages(limit: int) -> list[dict]:
    records: list[dict] = []
    continuation: dict = {}
    while len(records) < limit:
        payload = api(
            {
                "action": "query",
                "generator": "categorymembers",
                "gcmtitle": "Category:Recipes",
                "gcmnamespace": "102",
                "gcmlimit": "50",
                "prop": "revisions",
                "rvprop": "ids|timestamp|content",
                "rvslots": "main",
                "redirects": "1",
                **continuation,
            }
        )
        for page in payload.get("query", {}).get("pages", []):
            title = page.get("title", "")
            if not title.startswith("Cookbook:"):
                continue
            revision = (page.get("revisions") or [{}])[0]
            content = (revision.get("slots", {}).get("main", {}) or {}).get("content") or ""
            text = clean_wikitext(content)
            if not text:
                continue
            records.append(
                {
                    "id": f"wikibooks-{page.get('pageid')}",
                    "title": title,
                    "text": text,
                    "source": {
                        "name": "Wikibooks Cookbook",
                        "url": "https://en.wikibooks.org/wiki/"
                        + urllib.parse.quote(title.replace(" ", "_")),
                        "license": "cc-by-sa",
                        "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
                        "retrievedAt": datetime.now(timezone.utc).isoformat(),
                        "revisionId": revision.get("revid"),
                        "revisionTimestamp": revision.get("timestamp"),
                        "checksumSha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
                    },
                    "provenance": "public-data",
                }
            )
            if len(records) >= limit:
                break
        print(f"fetched {len(records)} / {limit}", flush=True)
        continuation = payload.get("continue", {})
        if not continuation:
            break
        time.sleep(1.0)
    return records


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=300)
    parser.add_argument("--output", default="data/mmi/raw/wikibooks-cookbook.jsonl")
    args = parser.parse_args()

    records = fetch_pages(args.limit)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8") as handle:
        for record in records:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    print(json.dumps({"output": str(output), "records": len(records)}, indent=2))


if __name__ == "__main__":
    main()
