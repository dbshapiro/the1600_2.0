#!/usr/bin/env python3
"""
Turn an exported newspaper archive back into a website.

You need Python 3.8 or newer (free, from https://www.python.org) and nothing
else: no internet connection, no extra packages, no CMS.

HOW TO RUN IT
  1. Unzip the archive. This script is inside, next to manifest.json.
  2. Open a terminal in that folder:
       Mac:      right-click the folder > Services > New Terminal at Folder
       Windows:  open the folder, type  cmd  in the address bar, press Enter
       Linux:    right-click inside the folder > Open in Terminal
  3. Type this and press Enter:
       Mac and Linux:  python3 rebuild_website.py
       Windows:        py rebuild_website.py

A new folder called "rebuilt-website" appears beside the archive folder. Open
website/index.html inside it. Nothing that already exists is changed.

You can also name what to read (a .zip, a folder, or one article's .json):
       python3 rebuild_website.py "my archive.zip"
       python3 rebuild_website.py "my archive.zip" --output "somewhere else"
       python3 rebuild_website.py --include-drafts

HOW THIS FILE IS ORGANISED (for whoever maintains it)
  1. Small helpers       2. Opening the archive    3. Tidying the data
  4. Cleaning HTML       5. Building the website   6. Database and CSV
  7. The "about" file    8. Running it all
The input format is described in ARCHIVE-FORMAT.md, also in the zip.
"""

import argparse
import base64
import csv
import hashlib
import json
import os
import posixpath
import re
import shutil
import sqlite3
import sys
import tempfile
import textwrap
import zipfile
import zlib
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from string import Template
from urllib.parse import quote, urlsplit

NEWEST_VERSION = 1  # the highest formatVersion this script understands

# One description of every table drives three things: tidying the JSON, the
# SQLite database and the CSV files. (column name, name in the JSON, SQL type)
TABLES = {
    "images": [
        ("id", "id", "TEXT PRIMARY KEY"), ("url", "url", "TEXT"), ("file", "file", "TEXT"),
        ("mime", "mime", "TEXT"), ("width", "width", "INTEGER"), ("height", "height", "INTEGER"),
        ("alt", "alt", "TEXT"), ("created_at", "createdAt", "TEXT"),
    ],
    "editions": [
        ("id", "id", "TEXT PRIMARY KEY"), ("slug", "slug", "TEXT"), ("label", "label", "TEXT"),
        ("season", "season", "TEXT"), ("year", "year", "INTEGER"),
        ("sort_order", "sortOrder", "INTEGER"), ("created_at", "createdAt", "TEXT"),
    ],
    "categories": [
        ("id", "id", "TEXT PRIMARY KEY"), ("slug", "slug", "TEXT"), ("name", "name", "TEXT"),
        ("description", "description", "TEXT"), ("type", "type", "TEXT"),
        ("show_in_nav", "showInNav", "INTEGER"), ("sort_order", "sortOrder", "INTEGER"),
        # Deferred: a subcategory may be stored before its parent.
        ("parent_id", "parentId", "TEXT REFERENCES categories(id) DEFERRABLE INITIALLY DEFERRED"),
        ("created_at", "createdAt", "TEXT"),
    ],
    "writers": [
        ("id", "id", "TEXT PRIMARY KEY"), ("slug", "slug", "TEXT"), ("name", "name", "TEXT"),
        ("bio", "bio", "TEXT"), ("photo_id", "photoId", "TEXT REFERENCES images(id)"),
        ("created_at", "createdAt", "TEXT"),
    ],
    "articles": [
        ("id", "id", "TEXT PRIMARY KEY"), ("status", "status", "TEXT NOT NULL"),
        ("title", "title", "TEXT"), ("subtitle", "subtitle", "TEXT"),
        ("slug", "slug", "TEXT"), ("path", "path", "TEXT"),
        ("published_at", "publishedAt", "TEXT"), ("show_date", "showDate", "INTEGER"),
        ("created_at", "createdAt", "TEXT"),
        ("updated_at", "updatedAt", "TEXT"),
        ("edition_id", "editionId", "TEXT REFERENCES editions(id)"),
        ("image_id", "imageId", "TEXT REFERENCES images(id)"),
        ("image_caption", "imageCaption", "TEXT"), ("image_attribution", "imageAttribution", "TEXT"),
        ("body_html", "bodyHtml", "TEXT"), ("body_text", "bodyText", "TEXT"),
        ("citations_html", "citationsHtml", "TEXT"), ("citations_text", "citationsText", "TEXT"),
        ("embed_html", "embedHtml", "TEXT"),
    ],
    "article_writers": [
        ("article_id", "articleId", "TEXT NOT NULL REFERENCES articles(id)"),
        ("writer_id", "writerId", "TEXT NOT NULL REFERENCES writers(id)"),
        ("position", "position", "INTEGER"),
    ],
    "article_categories": [
        ("article_id", "articleId", "TEXT NOT NULL REFERENCES articles(id)"),
        ("category_id", "categoryId", "TEXT NOT NULL REFERENCES categories(id)"),
        ("position", "position", "INTEGER"),
    ],
    "custom_fields": [
        ("article_id", "articleId", "TEXT NOT NULL REFERENCES articles(id)"),
        ("key", "key", "TEXT"), ("label", "label", "TEXT"), ("type", "type", "TEXT"),
        ("value", "value", "TEXT"), ("html", "html", "TEXT"), ("text", "text", "TEXT"),
        ("position", "position", "INTEGER"),
    ],
}


# ---------------------------------------------------------------- 1. helpers

class Problem(Exception):
    """Something the person running the script can understand and fix."""


warnings = []


def warn(message):
    if message not in warnings:
        warnings.append(message)


def text(value):
    """Any JSON value as a string that is always safe to write to a file."""
    if value is None:
        return ""
    if not isinstance(value, str):
        value = json.dumps(value, ensure_ascii=False)
    # Half of a broken emoji is legal in JSON but cannot be saved as UTF-8.
    return value.encode("utf-8", "replace").decode("utf-8")


def esc(value):
    """Plain text made safe to put in a web page."""
    return escape(text(value))


def whole_number(value):
    """An int, or None if it isn't a number the database can hold."""
    try:
        number = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if abs(number) < 2 ** 63 else None


def dicts(value):
    """The objects in a list, ignoring anything malformed."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def as_dict(value):
    return value if isinstance(value, dict) else {}


def inside(root, relative):
    """The full path of a file in the archive, or None if it would be outside."""
    try:
        path = (root / text(relative)).resolve()
    except (OSError, ValueError, RuntimeError):
        return None
    return path if root.resolve() in path.parents else None


def human_date(iso):
    """'2026-12-30T20:00:00Z' -> 'December 30, 2026'"""
    months = ("January February March April May June July August "
              "September October November December").split()
    match = re.match(r"(\d{4})-(\d\d)-(\d\d)", text(iso))
    if not match or not 1 <= int(match[2]) <= 12:
        return ""
    return f"{months[int(match[2]) - 1]} {int(match[3])}, {match[1]}"


def safe_name(value, keep_dots=False):
    """A file or folder name that works on Mac, Windows and Linux."""
    name = re.sub(r"[^\w.-]+" if keep_dots else r"[^\w-]+", "-", text(value)).strip("-.")
    if re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)", name.split(".")[0], re.I):
        name = "_" + name  # Windows refuses these names
    return name[-120:] or "untitled"


# ---------------------------------------------------- 2. opening the archive

def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError, RecursionError) as error:
        raise Problem(f"Could not read {path.name}: {error}") from error


def check_version(data, expected_format):
    if data.get("format") != expected_format:
        raise Problem("This doesn't look like a newspaper archive "
                      f'(expected "format": "{expected_format}").')
    version = whole_number(data.get("formatVersion"))
    if version is None:
        raise Problem("This archive doesn't say which format version it uses, so it may be damaged.")
    if version > NEWEST_VERSION:
        raise Problem(f"This archive uses format version {version}, but this script only understands "
                      f"up to version {NEWEST_VERSION}. Use the rebuild_website.py that came inside "
                      "that archive.")


def unzip(zip_path, folder):
    """Unzip into folder, refusing any archive that tries to write elsewhere."""
    try:
        archive = zipfile.ZipFile(zip_path)
    except (zipfile.BadZipFile, OSError) as error:
        raise Problem(f"Could not open {zip_path.name}. It may be damaged or only partly "
                      f"downloaded ({error}).") from error
    with archive:
        for name in archive.namelist():
            parts = name.replace("\\", "/")
            if parts.startswith("/") or ".." in parts.split("/") or re.match(r"[A-Za-z]:", parts):
                raise Problem(f'This zip is not safe to open: it contains "{name}", which tries to '
                              "write outside its own folder. Nothing was unpacked.")
        for member in archive.infolist():
            try:
                archive.extract(member, folder)
            except (zipfile.BadZipFile, zlib.error, OSError, EOFError,
                    RuntimeError, NotImplementedError) as error:
                warn(f"Could not unzip {member.filename}: {error}")


def find_root(folder):
    """The folder holding manifest.json: this one or one directly inside it."""
    if (folder / "manifest.json").is_file():
        return folder
    found = sorted(p.parent for p in folder.glob("*/manifest.json"))
    if len(found) == 1:
        return found[0]
    if found:
        raise Problem("There is more than one archive here. Name the one you want: "
                      + ", ".join(p.name for p in found))
    raise Problem(f'There is no manifest.json in "{folder}". Put this script in the unzipped archive '
                  'folder, or name the archive: python3 rebuild_website.py "my archive.zip"')


def verify_files(root, manifest):
    """Compare every file with the checksum recorded when it was exported."""
    for entry in dicts(manifest.get("files")):
        name = text(entry.get("path"))
        path = inside(root, name)
        if path is None or not path.is_file():
            warn(f"Missing file: {name}")
            continue
        try:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError as error:
            warn(f"Could not read {name}: {error}")
            continue
        if digest != text(entry.get("sha256")).lower():
            warn(f"Damaged or edited since the export (checksum differs): {name}")


def load_folder(root):
    manifest = as_dict(read_json(root / "manifest.json"))
    check_version(manifest, "the-1600-archive")
    verify_files(root, manifest)
    problems = manifest.get("problems")
    for problem in problems if isinstance(problems, list) else []:
        warn(f"Noted when the archive was made: {text(problem)}")

    data = {"root": root, "exportedAt": manifest.get("exportedAt"), "articles": []}
    for name in ("editions", "categories", "writers", "images", "fields", "files", "site"):
        try:
            data[name] = read_json(root / "data" / f"{name}.json")
        except Problem as problem:
            warn(str(problem))
            data[name] = None
    for path in sorted((root / "data" / "articles").rglob("*.json")):
        try:
            data["articles"].append((path.name, read_json(path)))
        except Problem as problem:
            warn(f"Skipped an article. {problem}")
    return data


def load_single_article(path, folder):
    """One article saved as .json, with its photos stored inside as base64."""
    saved = as_dict(read_json(path))
    if saved.get("format") == "the-1600-archive":
        raise Problem("That is an archive's manifest. Name the folder it is in instead.")
    check_version(saved, "the-1600-article")
    for item in dicts(saved.get("files")):
        target = inside(folder, item.get("file"))
        try:
            if target is None:
                raise ValueError("unsafe file name")
            content = base64.b64decode(text(item.get("dataBase64")), validate=True)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        except (OSError, ValueError) as error:
            warn(f"Could not unpack the photo {text(item.get('file'))}: {error}")
    return dict(saved, root=folder, articles=[(path.name, saved.get("article"))])


def load(source, temp):
    if not source.exists():
        raise Problem(f'Could not find "{source}". Check the spelling, or drag the file onto the '
                      "terminal window to fill in its full name.")
    if source.is_dir():
        return load_folder(find_root(source))
    if source.suffix.lower() == ".json":
        return load_single_article(source, temp)
    unzip(source, temp)
    return load_folder(find_root(temp))


# ------------------------------------------------------ 3. tidying the data

def tidy(table, record):
    """Keep the columns we know about, each with a dependable type."""
    clean = {}
    for _, key, sql_type in TABLES[table]:
        value = record.get(key)
        if sql_type.startswith("INTEGER"):
            clean[key] = whole_number(value)
        else:
            clean[key] = None if value is None else text(value)
    return clean


class Archive:
    """The archive's contents, checked and cross-referenced by id."""

    def __init__(self, data):
        self.root = data["root"]
        self.exported_at = data.get("exportedAt")
        self.site = as_dict(data.get("site"))
        self.fields = sorted(dicts(data.get("fields")), key=lambda f: whole_number(f.get("sortOrder")) or 0)
        self.files = {text(f.get("url")): text(f.get("file")) for f in dicts(data.get("files")) if f.get("file")}
        self.images, self.editions, self.categories, self.writers = {}, {}, {}, {}
        for table in ("images", "editions", "categories", "writers"):
            for record in dicts(data.get(table)):
                self.remember(table, record)
        self.articles = {}
        for name, raw in data["articles"]:
            try:
                self.add_article(raw)
            except ValueError as error:
                warn(f"Skipped the article in {name}: {error}")
        self.drop_dangling_links()

    def remember(self, table, record):
        """Store a record unless we have it, and return its id.

        Articles carry a short copy of their edition, writers and so on. Using
        those copies too means a damaged writers.json doesn't lose the bylines.
        """
        record = tidy(table, as_dict(record))
        if record["id"]:
            getattr(self, table).setdefault(record["id"], record)
        return record["id"] or None

    def add_article(self, raw):
        if not isinstance(raw, dict) or not (raw.get("id") or raw.get("slug")):
            raise ValueError("it has no id or slug")
        body, citations = as_dict(raw.get("body")), as_dict(raw.get("citations"))
        article = tidy("articles", dict(
            raw,
            id=raw.get("id") or raw.get("path") or raw["slug"],
            title=raw.get("title") or "Untitled",
            # Anything not clearly published counts as a draft, so nothing leaks.
            status="PUBLISHED" if raw.get("status") == "PUBLISHED" else "DRAFT",
            # The paper chooses whether readers see the date. Older archives don't say, so it's hidden.
            showDate=raw.get("showDate") is True,
            editionId=self.remember("editions", raw.get("edition")),
            imageId=self.remember("images", raw.get("image")),
            bodyHtml=body.get("html"), bodyText=body.get("text"),
            citationsHtml=citations.get("html"), citationsText=citations.get("text"),
        ))
        if article["id"] in self.articles:
            raise ValueError("another article has the same id")
        # dict.fromkeys removes repeats but keeps the byline order.
        for table in ("writers", "categories"):
            ids = [self.remember(table, item) for item in dicts(raw.get(table))]
            article[table] = [i for i in dict.fromkeys(ids) if i]
        article["customFields"] = [tidy("custom_fields", f) for f in dicts(raw.get("customFields"))]
        self.articles[article["id"]] = article

    def drop_dangling_links(self):
        # Normal in a partial export: a subcategory can arrive without its parent.
        for category in self.categories.values():
            if category["parentId"] not in self.categories:
                category["parentId"] = None
        for writer in self.writers.values():
            if writer["photoId"] not in self.images:
                writer["photoId"] = None

    def upload_for(self, url):
        """The archive file that used to live at this web address, or None."""
        path = urlsplit(url).path if "/uploads/" in url else ""
        return self.files.get(url) or self.files.get(path)

    def image_file(self, image):
        return image["file"] or self.files.get(image["url"])


# --------------------------------------------------------- 4. cleaning HTML

class HtmlCleaner(HTMLParser):
    """Copies article HTML, keeping only harmless tags and fixing addresses."""

    KEEP = set("p br hr h1 h2 h3 h4 h5 h6 strong b em i u s del ins mark code pre blockquote ul ol li "
               "a img sub sup span div figure figcaption table thead tbody tfoot tr th td".split())
    VOID = {"br", "hr", "img"}
    DROP_WITH_CONTENTS = {"script", "style", "iframe", "object", "template", "svg", "math", "noscript"}

    def __init__(self, image_html, link_target):
        super().__init__(convert_charrefs=True)
        self.image_html, self.link_target = image_html, link_target
        self.out, self.open_tags, self.dropping = [], [], []

    def handle_starttag(self, tag, attrs):
        if self.dropping or tag in self.DROP_WITH_CONTENTS:
            if tag in self.DROP_WITH_CONTENTS:
                self.dropping.append(tag)
            return
        if tag not in self.KEEP:
            return
        attrs = dict(attrs)
        if tag == "img":
            self.out.append(self.image_html(attrs.get("src") or "", attrs.get("alt") or ""))
            return
        target = self.link_target(attrs.get("href") or "") if tag == "a" else None
        self.out.append(f'<a href="{esc(target)}" rel="noopener noreferrer">' if target else f"<{tag}>")
        if tag not in self.VOID:
            self.open_tags.append(tag)

    def handle_endtag(self, tag):
        if self.dropping:
            if tag == self.dropping[-1]:
                self.dropping.pop()
        elif tag in self.open_tags:
            self.close_until(tag)

    def close_until(self, tag):
        while self.open_tags:
            closing = self.open_tags.pop()
            self.out.append(f"</{closing}>")
            if closing == tag:
                break

    def handle_data(self, data):
        if not self.dropping:
            self.out.append(esc(data))

    def result(self):
        self.close()
        self.close_until(None)
        return "".join(self.out)


def paragraphs(plain):
    """Plain text as HTML paragraphs."""
    blocks = [b.strip() for b in re.split(r"\n\s*\n", text(plain)) if b.strip()]
    return "".join(f"<p>{esc(b)}</p>".replace("\n", "<br>") for b in blocks)


def is_blank(html):
    return "<img" not in html and not re.sub(r"<[^>]*>|&nbsp;|\s", "", html)


# --------------------------------------------------- 5. building the website

PAGE = Template("""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>$title</title>
<link rel="stylesheet" href="$css">
</head>
<body>
<header class="masthead">
<a class="name" href="$home">$name</a>
$tagline
</header>
<nav aria-label="Sections">$nav</nav>
<main>
$body
</main>
<footer>$footer</footer>
</body>
</html>
""")

CSS = Template("""*{box-sizing:border-box}
body{margin:0;background:$bg;color:$text;font:18px/1.65 $body_font}
a{color:inherit}a:hover{color:$accent}
img{max-width:100%;height:auto}
h1,h2,h3,h4{font-family:$heading_font;line-height:1.2;color:$primary}
.masthead{text-align:center;padding:1.5rem 1rem 1rem}
.masthead .name{font:bold clamp(2.2rem,8vw,4.5rem)/1.1 $heading_font;color:$primary;text-decoration:none}
.masthead img{height:110px;width:auto;object-fit:contain}
.masthead p{margin:.4rem 0 0;color:$muted;font-style:italic}
nav{border-top:3px double $border;border-bottom:1px solid $border;padding:.6rem 1rem;text-align:center;
 font:15px $ui_font}
nav a{display:inline-block;margin:.2rem .7rem;text-decoration:none}
main{max-width:1080px;margin:0 auto;padding:1.5rem 1rem 3rem}
footer{border-top:1px solid $border;padding:1.5rem 1rem;text-align:center;color:$muted;font:14px $ui_font}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:2rem;padding:0;list-style:none}
.card h3{margin:.4rem 0;font-size:1.35rem}.card p{margin:.3rem 0;font-size:1rem}
.card a{text-decoration:none}
.lead{border-bottom:1px solid $border;padding-bottom:1.5rem;margin-bottom:2rem}
.lead h3{font-size:clamp(1.8rem,5vw,2.8rem)}
.meta,.label,.credit{color:$muted;font:14px/1.5 $ui_font}
.label{text-transform:uppercase;letter-spacing:.08em;color:$accent}
article{max-width:680px;margin:0 auto}
article h1{font-size:clamp(2rem,6vw,3rem);margin:.4rem 0}
.subtitle{font-size:1.3rem;line-height:1.4;color:$muted;margin:.5rem 0}
figure{margin:1.5rem 0}figcaption{font-size:.9rem;line-height:1.4;margin-top:.4rem}
blockquote{margin:1.5rem 0;padding-left:1rem;border-left:3px solid $accent}
pre{overflow-x:auto}table{display:block;overflow-x:auto}
.citations{border-top:1px solid $border;margin-top:2.5rem;font-size:.9rem;overflow-wrap:anywhere}
.missing{color:$muted;font-style:italic}
.draft{background:#fff3cd;color:#000;padding:.4rem .8rem}
iframe{width:100%;height:80vh;min-height:500px;border:1px solid $border;background:#fff}
.plain{white-space:pre-line}.portrait{max-width:220px}
""")


class Website:
    IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif"}

    def __init__(self, archive, folder, include_drafts):
        self.archive, self.folder = archive, folder
        self.articles = sorted(
            (a for a in archive.articles.values() if include_drafts or a["status"] == "PUBLISHED"),
            key=self.newest_first, reverse=True)
        self.claimed = set()   # addresses already used by a page or file
        self.pages = {}        # record id -> its page
        self.old_pages = {}    # address on the original site -> its page here
        self.copied = {}       # file in the archive -> its copy here
        self.plan_pages()

    def newest_first(self, article):
        edition = self.archive.editions.get(article["editionId"])
        order = (edition["sortOrder"] or 0) if edition else -1
        return edition is not None, order, article["publishedAt"] or "", article["createdAt"] or ""

    # ----- addresses

    def claim(self, path):
        """Reserve an address, adding -2, -3... if it's taken.

        Compared in lowercase because Mac and Windows treat A.jpg and a.jpg as
        the same file.
        """
        stem, extension = posixpath.splitext(path)
        candidate, number = path, 2
        while candidate.lower() in self.claimed:
            candidate, number = f"{stem}-{number}{extension}", number + 1
        self.claimed.add(candidate.lower())
        return candidate

    def add_page(self, record_id, old_path):
        folder = "/".join(safe_name(part) for part in old_path.split("/") if part)
        self.pages[record_id] = self.claim(folder) + "/index.html"
        self.old_pages[old_path.rstrip("/")] = self.pages[record_id]

    def plan_pages(self):
        """Decide every address first, so pages can link to each other.

        Editions, sections and writers only get a page if a visible article
        uses them; otherwise a draft's edition could be revealed.
        """
        self.claim("articles")
        for article in self.articles:
            path = article["path"] or ""
            self.add_page(article["id"], path if path.strip("/") else f"/article/{article['slug']}")
        for kind, records in (("edition", self.archive.editions), ("category", self.archive.categories),
                              ("writer", self.archive.writers)):
            for record in records.values():
                if self.articles_in(kind, record["id"]):
                    name = record["slug"] or record.get("name") or record.get("label") or record["id"]
                    self.add_page(record["id"], f"/{kind}/{name}")

    def articles_in(self, kind, record_id):
        if kind == "edition":
            return [a for a in self.articles if a["editionId"] == record_id]
        if kind == "writer":
            return [a for a in self.articles if record_id in a["writers"]]
        family = self.category_and_below(record_id)
        return [a for a in self.articles if family.intersection(a["categories"])]

    def category_and_below(self, category_id):
        family, waiting = set(), [category_id]
        while waiting:
            current = waiting.pop()
            if current not in family:  # guards against a loop in damaged data
                family.add(current)
                waiting += [c["id"] for c in self.archive.categories.values() if c["parentId"] == current]
        return family

    @staticmethod
    def href(target, page):
        """A relative link, so it works from a folder as well as a web host."""
        return quote(posixpath.relpath(target, posixpath.dirname(page) or "."))

    def link(self, record_id, label, page):
        if record_id not in self.pages:
            return esc(label)
        return f'<a href="{self.href(self.pages[record_id], page)}">{esc(label)}</a>'

    # ----- photos and article HTML

    def copy_upload(self, name, extra_types=()):
        """Copy one file into the website the first time a page needs it."""
        if name in self.copied:
            return self.copied[name]
        self.copied[name] = None
        source = inside(self.archive.root, name)
        if posixpath.splitext(name)[1].lower() not in self.IMAGE_TYPES.union(extra_types):
            warn(f"Not copied, because it isn't a kind of file the website can show: {name}")
        elif source is None or not source.is_file():
            warn(f"A page needs this file but it isn't in the archive: {name}")
        else:
            target = self.claim("/".join(safe_name(p, keep_dots=True) for p in name.split("/") if p))
            try:
                (self.folder / target).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, self.folder / target)
                self.copied[name] = target
            except OSError as error:
                warn(f"Could not copy {name}: {error}")
        return self.copied[name]

    def image_html(self, image_id, page, alt=""):
        """An <img> for an image record, or "" if its file is missing."""
        image = self.archive.images.get(image_id)
        name = image and self.archive.image_file(image)
        copy = name and self.copy_upload(name)
        if not copy:
            return ""
        size = "".join(f' {side}="{image[side]}"' for side in ("width", "height") if (image[side] or 0) > 0)
        return f'<img src="{self.href(copy, page)}" alt="{esc(image["alt"] or alt)}"{size}>'

    def article_html(self, html, plain, page, title):
        """Rich text from the archive, safe to use and pointing at local files."""
        def image(src, alt):
            if re.match(r"data:image/(png|jpeg|gif|webp);base64,", src):
                return f'<img src="{esc(src)}" alt="{esc(alt)}">'
            name = self.archive.upload_for(src)
            copy = name and self.copy_upload(name)
            if copy:
                return f'<img src="{self.href(copy, page)}" alt="{esc(alt or "Image in: " + title)}">'
            warn(f'A picture inside "{title}" isn\'t in the archive: {src[:200]}')
            return f'<span class="missing">[Picture not in the archive{": " + esc(alt) if alt else ""}]</span>'

        def target(address):
            address = address.strip()
            name = self.archive.upload_for(address)
            if name:
                copy = self.copy_upload(name, extra_types={".pdf"})
                return self.href(copy, page) if copy else None
            if re.match(r"(https?://|mailto:)", address, re.I):
                return address
            # Links to pages that aren't here become plain words, not dead ends.
            old = self.old_pages.get(re.split(r"[?#]", address)[0].rstrip("/"))
            return self.href(old, page) if old else None

        try:
            cleaner = HtmlCleaner(image, target)
            cleaner.feed(text(html))
            result = cleaner.result()
        # What HTMLParser (it varies by Python version) and urlsplit raise on garbage.
        except (AssertionError, NotImplementedError, ValueError) as error:
            warn(f'Used the plain-text version of part of "{title}" because its HTML is damaged: {error}')
            result = ""
        return paragraphs(plain) if is_blank(result) else result

    # ----- building blocks of pages

    def write_page(self, page, title, body):
        site = self.archive.site
        name = text(site.get("siteName")) or "Newspaper archive"
        logo = self.image_html(text(site.get("logoId")), page, alt=name)
        tagline = f"<p>{esc(site['tagline'])}</p>" if site.get("tagline") else ""
        date = human_date(self.archive.exported_at)
        footer = [f'<p class="plain">{esc(site["footerText"])}</p>'] if site.get("footerText") else []
        footer.append(f"<p>Rebuilt from an archive{' saved on ' + date if date else ''}.</p>")
        path = self.folder / page
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(PAGE.substitute(
            title=esc(title if title == name else f"{title} | {name}"),
            css=self.href("style.css", page), home=self.href("index.html", page),
            name=logo or esc(name), tagline=tagline, nav=self.nav(page), body=body,
            footer="".join(footer)), encoding="utf-8")

    def nav(self, page):
        sections = [c for c in self.children_of(None) if c["showInNav"] != 0]
        links = [f'<a href="{self.href("index.html", page)}">Home</a>']
        links += [self.link(c["id"], c["name"], page) for c in sections]
        links.append(f'<a href="{self.href("articles/index.html", page)}">All articles</a>')
        return " ".join(links)

    def children_of(self, parent_id):
        found = [c for c in self.archive.categories.values()
                 if c["parentId"] == parent_id and c["id"] in self.pages]
        return sorted(found, key=lambda c: (c["sortOrder"] or 0, c["name"] or ""))

    def byline(self, article, page):
        names = [self.link(w, self.archive.writers[w]["name"], page) for w in article["writers"]]
        if len(names) > 1:
            names = [", ".join(names[:-1]) + " and " + names[-1]]
        return "By " + names[0] if names else ""

    def card(self, article, page, lead=False):
        summary = text(article["subtitle"]) or (
            textwrap.shorten(text(article["bodyText"]), 220, placeholder="...") if lead else "")
        target = self.href(self.pages[article["id"]], page)
        # The headline right below names the link, so the photo link is hidden
        # from screen readers instead of being announced twice.
        photo = self.image_html(article["imageId"], page)
        if photo:
            photo = f'<a href="{target}" tabindex="-1" aria-hidden="true">{photo}</a>'
        parts = [photo, f'<h3><a href="{target}">{esc(article["title"])}</a></h3>']
        if summary:
            parts.append(f"<p>{esc(summary)}</p>")
        parts.append(f'<p class="meta">{self.byline(article, page)}</p>')
        return f'<div class="card{" lead" if lead else ""}">{"".join(parts)}</div>'

    def cards(self, articles, page):
        return '<div class="cards">' + "\n".join(self.card(a, page) for a in articles) + "</div>"

    def shown_date(self, article):
        return human_date(article["publishedAt"]) if article["showDate"] else ""

    def headline_list(self, articles, page):
        items = []
        for a in articles:
            details = " · ".join(x for x in (self.byline(a, page), self.shown_date(a)) if x)
            items.append(f'<li>{self.link(a["id"], a["title"], page)} <span class="meta">{details}</span></li>')
        return "<ul>" + "\n".join(items) + "</ul>"

    # ----- the pages themselves

    def build(self):
        self.folder.mkdir(parents=True)
        (self.folder / "style.css").write_text(self.css(), encoding="utf-8")
        self.write_home()
        self.write_all_articles()
        for article in self.articles:
            self.write_article(article)
        for edition in self.visible_editions():
            self.write_listing("edition", edition, edition["label"])
        for category in self.archive.categories.values():
            self.write_listing("category", category, category["name"], self.category_intro)
        for writer in self.archive.writers.values():
            self.write_listing("writer", writer, writer["name"], self.writer_intro)

    def css(self):
        site = self.archive.site

        def color(key, default):
            value = text(site.get(key))
            return value if re.fullmatch(r"#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})", value) else default

        def font(key, fallback):
            name = text(site.get(key))
            return f'"{name}",{fallback}' if re.fullmatch(r"[A-Za-z0-9 -]+", name) else fallback

        serif = 'Georgia,"Times New Roman",serif'
        return CSS.substitute(
            primary=color("colorPrimary", "#111111"), accent=color("colorAccent", "#8b0000"),
            bg=color("colorBg", "#ffffff"), text=color("colorText", "#1a1a1a"),
            muted=color("colorMuted", "#666666"), border=color("colorBorder", "#cccccc"),
            heading_font=font("headingFont", serif), body_font=font("bodyFont", serif),
            ui_font=font("uiFont", "Helvetica,Arial,sans-serif"))

    def visible_editions(self):
        found = [e for e in self.archive.editions.values() if e["id"] in self.pages]
        return sorted(found, key=lambda e: (e["sortOrder"] or 0, e["createdAt"] or ""), reverse=True)

    def write_home(self):
        page, editions = "index.html", self.visible_editions()
        featured = self.articles_in("edition", editions[0]["id"]) if editions else self.articles[:12]
        loose = [a for a in self.articles if not a["editionId"]] if editions else []
        body = [f'<h1>{self.link(editions[0]["id"], editions[0]["label"], page) if editions else "Stories"}</h1>']
        if featured:
            lead = next((a for a in featured if self.image_html(a["imageId"], page)), featured[0])
            body += [self.card(lead, page, lead=True), self.cards([a for a in featured if a is not lead], page)]
        else:
            body.append("<p>This archive has no published stories.</p>")
        if editions[1:]:
            links = "".join(f'<li>{self.link(e["id"], e["label"], page)}</li>' for e in editions[1:])
            body.append(f"<h2>Other editions</h2><ul>{links}</ul>")
        if loose:
            body.append("<h2>Other stories</h2>" + self.headline_list(loose[:10], page))
        body.append('<p><a href="articles/index.html">See all articles</a></p>')
        self.write_page(page, text(self.archive.site.get("siteName")) or "Newspaper archive", "\n".join(body))

    def write_all_articles(self):
        page, body = "articles/index.html", ["<h1>All articles</h1>"]
        for edition in self.visible_editions():
            body.append(f'<h2>{self.link(edition["id"], edition["label"], page)}</h2>')
            body.append(self.headline_list(self.articles_in("edition", edition["id"]), page))
        loose = [a for a in self.articles if not a["editionId"]]
        if loose:
            body.append("<h2>Not in an edition</h2>" + self.headline_list(loose, page))
        self.write_page(page, "All articles", "\n".join(body))

    def write_listing(self, kind, record, title, intro=None):
        if record["id"] not in self.pages:
            return
        page = self.pages[record["id"]]
        body = [f"<h1>{esc(title)}</h1>", intro(record, page) if intro else "",
                self.cards(self.articles_in(kind, record["id"]), page)]
        self.write_page(page, text(title), "\n".join(body))

    def category_intro(self, category, page):
        children = " · ".join(self.link(c["id"], c["name"], page) for c in self.children_of(category["id"]))
        return paragraphs(category["description"]) + (f'<p class="label">{children}</p>' if children else "")

    def writer_intro(self, writer, page):
        photo = self.image_html(writer["photoId"], page, alt=f"Photo of {text(writer['name'])}")
        return (f'<div class="portrait">{photo}</div>' if photo else "") + paragraphs(writer["bio"])

    # ----- the article page

    def write_article(self, article):
        page = self.pages[article["id"]]
        shown = {text(f.get("key")): f.get("showOnArticlePage") is not False for f in self.archive.fields}
        blocks = [
            ("categories", self.categories_block(article, page)),
            ("title", f"<h1>{esc(article['title'])}</h1>"),
            ("subtitle", f'<p class="subtitle">{esc(article["subtitle"])}</p>' if article["subtitle"] else ""),
            ("writers", self.byline_block(article, page)),
            ("edition", self.edition_block(article, page)),
            ("image", self.photo_block(article, page, shown)),
            ("body", self.article_html(article["bodyHtml"], article["bodyText"], page, article["title"])),
        ]
        blocks += [(f["key"], self.custom_block(f, page, article)) for f in self.in_form_order(article)]
        blocks += [("embedHtml", self.embed_block(article)), ("citations", self.citations_block(article, page))]
        draft = '<p class="draft">Draft: this was never published.</p>' if article["status"] == "DRAFT" else ""
        body = "\n".join(html for key, html in blocks if html and shown.get(key, True))
        self.write_page(page, article["title"], f"<article>{draft}\n{body}\n</article>")

    def in_form_order(self, article):
        order = [text(f.get("key")) for f in self.archive.fields]
        return sorted(article["customFields"], key=lambda f: order.index(f["key"]) if f["key"] in order else 999)

    def categories_block(self, article, page):
        links = [self.link(c, self.archive.categories[c]["name"], page) for c in article["categories"]]
        return f'<p class="label">{" · ".join(links)}</p>' if links else ""

    def byline_block(self, article, page):
        parts = [x for x in (self.byline(article, page), self.shown_date(article)) if x]
        return f'<p class="meta">{" · ".join(parts)}</p>' if parts else ""

    def edition_block(self, article, page):
        edition = self.archive.editions.get(article["editionId"])
        return f'<p class="meta">{self.link(edition["id"], edition["label"], page)}</p>' if edition else ""

    def photo_block(self, article, page, shown):
        if not article["imageId"]:
            return ""
        caption = article["imageCaption"] if shown.get("imageCaption", True) else ""
        credit = article["imageAttribution"] if shown.get("imageAttribution", True) else ""
        photo = self.image_html(article["imageId"], page, alt=caption or f"Photo for: {article['title']}")
        words = f'<span class="plain">{esc(caption)}</span> ' if caption else ""
        words += f'<span class="credit">{esc(credit)}</span>' if credit else ""
        if not photo:
            warn(f'The photo for "{article["title"]}" is missing from the archive.')
            photo = '<p class="missing">[Photo not in the archive]</p>'
        return f"<figure>{photo}{f'<figcaption>{words}</figcaption>' if words else ''}</figure>"

    def custom_block(self, field, page, article):
        value = field["value"] or ""
        if field["type"] == "IMAGE":
            content = self.image_html(value, page, alt=field["label"])
        elif field["type"] == "URL" and re.match(r"https?://", value, re.I):
            content = f'<p><a href="{esc(value)}" rel="noopener noreferrer">{esc(value)}</a></p>'
        elif field["type"] == "DATE":
            content = esc(human_date(value) or value)
        else:
            content = self.article_html(field["html"], field["text"] or value, page, article["title"])
        return f'<section><h2 class="label">{esc(field["label"])}</h2><div>{content}</div></section>' if content else ""

    @staticmethod
    def embed_block(article):
        if not text(article["embedHtml"]).strip():
            return ""
        # Pasted code from another website. The sandbox lets a game run without
        # being able to touch the rest of the page, so never put it in directly.
        return (f'<iframe sandbox="allow-scripts allow-popups allow-forms" title="{esc(article["title"])}" '
                f'srcdoc="{esc(article["embedHtml"])}"></iframe>')

    def citations_block(self, article, page):
        content = self.article_html(article["citationsHtml"], article["citationsText"], page, article["title"])
        return f'<section class="citations"><h2 class="label">Citations</h2>{content}</section>' if content else ""


# ------------------------------------------------------- 6. database and CSV

def table_rows(archive):
    """Every table as a list of records, drafts included."""
    articles = list(archive.articles.values())
    rows = {name: list(getattr(archive, name).values()) for name in ("images", "editions", "categories", "writers")}
    rows["articles"] = articles
    rows["article_writers"] = [
        {"articleId": a["id"], "writerId": w, "position": i} for a in articles for i, w in enumerate(a["writers"])]
    rows["article_categories"] = [
        {"articleId": a["id"], "categoryId": c, "position": i} for a in articles for i, c in enumerate(a["categories"])]
    rows["custom_fields"] = [
        dict(f, articleId=a["id"], position=i) for a in articles for i, f in enumerate(a["customFields"])]
    return rows


def write_database(path, rows):
    database = sqlite3.connect(str(path))
    try:
        database.execute("PRAGMA foreign_keys = ON")
        with database:  # one transaction: all or nothing
            for table, columns in TABLES.items():
                database.execute(f"CREATE TABLE {table} ({', '.join(f'{c} {t}' for c, _, t in columns)})")
                marks = ", ".join("?" for _ in columns)
                database.executemany(f"INSERT INTO {table} VALUES ({marks})",
                                     [[row[key] for _, key, _ in columns] for row in rows[table]])
    finally:
        database.close()


def write_csv_files(folder, rows):
    folder.mkdir()
    for table, columns in TABLES.items():
        # "utf-8-sig" adds a marker that makes Excel show accents correctly.
        with open(folder / f"{table}.csv", "w", encoding="utf-8-sig", newline="") as file:
            writer = csv.writer(file)
            writer.writerow([column for column, _, _ in columns])
            writer.writerows([row[key] for _, key, _ in columns] for row in rows[table])


# ------------------------------------------------------- 7. the "about" file

ABOUT = """ABOUT THIS FOLDER
=================

This is {name}, rebuilt from an archive by rebuild_website.py.
{drafts}

website/        The website. Open website/index.html in any browser. It needs
                no internet connection, except for games or crosswords that
                came from another site, which may no longer exist.
the1600.sqlite  Everything in the archive as a database.
csv/            The same tables as spreadsheets.

PUTTING THE WEBSITE ONLINE
--------------------------
It is made of ordinary files, so any web host will do. Upload everything
INSIDE the website folder, so that index.html is at the top level. Many hosts
let you drag the folder onto their page; search for "static website hosting".
Upload only the website folder, not the database or csv folder: those
include drafts, which were never public.

GIVING THE DATA TO A DEVELOPER
------------------------------
Give them the1600.sqlite AND the original archive zip. The zip has all the
original photos, and its ARCHIVE-FORMAT.md explains every field.
- The articles table has body_html (for a website) and body_text (plain).
- status is PUBLISHED or DRAFT. Leave drafts out of anything public.
- article_writers and article_categories link articles to writers and
  sections. position 0 comes first.
- images.file is the photo's place inside the original archive.
- "DB Browser for SQLite" is a free program for looking inside the database.

OPENING THE CSV FILES
---------------------
Excel, Numbers and Google Sheets can all open them. Two cautions: Excel cuts
off very long articles, so use the database for full text; and text that
starts with = is kept exactly as written, which a spreadsheet may treat as a
formula.

PROBLEMS FOUND
--------------
{problems}
"""


def draft_note(archive, include_drafts):
    count = sum(a["status"] == "DRAFT" for a in archive.articles.values())
    if not count:
        return "The archive has no drafts."
    drafts = "1 draft" if count == 1 else f"{count} drafts"
    if include_drafts:
        return f"{drafts} (never public) included in the website, because you asked, and in the database and csv."
    return f"{drafts} (never public) left out of the website, but kept in the database and csv."


# --------------------------------------------------------- 8. running it all

def choose_output(wanted):
    """The folder to write to: never one that already has something in it."""
    folder, number = wanted, 2
    while folder.exists() and not (folder.is_dir() and not any(folder.iterdir())):
        folder, number = wanted.with_name(f"{wanted.name}-{number}"), number + 1
    return folder


def rebuild(source, output=None, include_drafts=False):
    """Do everything. Returns (output folder, Archive, Website)."""
    warnings.clear()
    source = Path(source).expanduser().resolve()
    with tempfile.TemporaryDirectory() as temp:
        archive = Archive(load(source, Path(temp)))
        if not archive.articles:
            raise Problem("No readable articles were found, so there is nothing to rebuild.\n"
                          + "\n".join(warnings[:10]))
        wanted = Path(output).expanduser().resolve() if output else source.parent / "rebuilt-website"
        folder = choose_output(wanted)
        folder.mkdir(parents=True, exist_ok=True)
        website = Website(archive, folder / "website", include_drafts)
        website.build()
        rows = table_rows(archive)
        write_database(folder / "the1600.sqlite", rows)
        write_csv_files(folder / "csv", rows)
        (folder / "ABOUT THIS FOLDER.txt").write_text(ABOUT.format(
            name=text(archive.site.get("siteName")) or "a newspaper website",
            drafts=draft_note(archive, include_drafts),
            problems="\n".join(f"- {w}" for w in warnings) or "None."), encoding="utf-8")
    return folder, archive, website


def print_summary(folder, archive, website, include_drafts):
    print(f"\nDone. Everything is in:\n  {folder}\n")
    print(f"  website/         {len(website.articles)} articles as web pages")
    print(f"  the1600.sqlite   all {len(archive.articles)} articles as a database")
    print("  csv/             the same data as spreadsheets")
    print("  ABOUT THIS FOLDER.txt\n")
    print(draft_note(archive, include_drafts))
    if warnings:
        print(f"\n{len(warnings)} thing(s) to know about:")
        for message in warnings[:15]:
            print(f"  - {message}")
        if len(warnings) > 15:
            print(f"  ...and {len(warnings) - 15} more, listed in ABOUT THIS FOLDER.txt")
    print(f"\nNext step: open website/index.html in your browser:\n  {folder / 'website' / 'index.html'}")


def main():
    parser = argparse.ArgumentParser(description="Turn an exported newspaper archive back into a website.")
    parser.add_argument("archive", nargs="?", default=Path(__file__).resolve().parent,
                        help="a .zip, an unzipped folder or one article's .json (default: this script's folder)")
    parser.add_argument("--output", metavar="DIR", help='where to put the result (default: "rebuilt-website")')
    parser.add_argument("--include-drafts", action="store_true",
                        help="also put drafts, which were never public, in the website")
    options = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):  # older Windows consoles can't show every letter
        sys.stdout.reconfigure(errors="replace")
        sys.stderr.reconfigure(errors="replace")
    print("Reading the archive...")
    try:
        result = rebuild(options.archive, options.output, options.include_drafts)
    except Problem as problem:
        print(f"\nSorry, that didn't work.\n{problem}", file=sys.stderr)
        return 1
    except (OSError, sqlite3.Error) as error:
        print(f"\nSorry, a file could not be read or written: {error}\n"
              "Check that the disk isn't full and that you're allowed to save there, or choose "
              "another place with --output.", file=sys.stderr)
        return 1
    print_summary(*result, options.include_drafts)
    return 0


if __name__ == "__main__":
    exit_code = main()
    if os.name == "nt" and len(sys.argv) == 1 and sys.stdin and sys.stdin.isatty():
        input("\nPress Enter to close this window.")  # double-clicked: keep the message on screen
    sys.exit(exit_code)
