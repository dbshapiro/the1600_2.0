"""Tests for rebuild_website.py. Run:  python3 scripts/test_rebuild_website.py"""

import base64
import csv
import hashlib
import json
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rebuild_website as rw  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
EMBED = '<iframe src="https://game.example"></iframe><script>steal()</script>'
FALL = {"id": "e1", "slug": "fall-2026", "label": "Fall 2026", "season": "FALL", "year": 2026, "sortOrder": 20263}
WINTER = {"id": "e2", "slug": "winter-2025", "label": "Winter 2025", "season": "WINTER", "year": 2025, "sortOrder": 20250}
NEWS = {"id": "c1", "slug": "news", "name": "News", "type": "STANDARD", "showInNav": True, "sortOrder": 0, "parentId": None}
CAMPUS = {"id": "c2", "slug": "campus", "name": "Campus & Co", "type": "STANDARD", "showInNav": True, "sortOrder": 0, "parentId": "c1"}
GAMES = {"id": "c3", "slug": "games", "name": "Games", "type": "GAMES", "showInNav": False, "sortOrder": 1, "parentId": None}
ZOE = {"id": "w1", "slug": "zoe", "name": "Zoë O'Neil", "bio": "Likes <tea>.", "photoId": "i1"}
SAM = {"id": "w2", "slug": "sam", "name": "Sam Li", "bio": "", "photoId": None}


def image(number, exists=True):
    path = f"uploads/media/{number}.png"
    return {"id": f"i{number}", "url": "/" + path, "file": path if exists else None,
            "mime": "image/png", "width": 1, "height": 1, "alt": ""}


def article(number, slug, title, **changes):
    rich = {"html": f"<p>Text of {slug}</p>", "text": f"Text of {slug}", "doc": None}
    base = {"id": f"a{number}", "slug": slug, "path": f"/fall-2026/article/{slug}", "status": "PUBLISHED",
            "title": title, "subtitle": "", "publishedAt": "2026-10-01T00:00:00.000Z", "showDate": True,
            "createdAt": "2026-09-01T00:00:00.000Z", "updatedAt": None, "edition": FALL,
            "categories": [NEWS], "writers": [SAM], "image": None, "imageCaption": "", "imageAttribution": "",
            "body": rich, "citations": {"html": "", "text": "", "doc": None}, "embedHtml": "", "customFields": []}
    return dict(base, **changes)


HOOKED = article(
    1, "hooked", 'Café "Hooked" <b>& more</b>', writers=[ZOE, SAM], categories=[CAMPUS], image=image(1),
    imageCaption="The dock", imageAttribution="Photo: Sam",
    body={"html": '<p onclick="x()">Hi</p><script>bad()</script><img src="/uploads/media/2.png">'
                  '<img src="https://tracker.example/x.png"><a href="/article/loose">loose</a>'
                  '<a href="/fall-2026/article/secret">other</a><a href="javascript:bad()">js</a>',
          "text": "Hi", "doc": None},
    citations={"html": "<p>Source one</p>", "text": "Source one", "doc": None},
    customFields=[
        {"key": "custom_x", "label": "Location", "type": "TEXT", "value": "Gym", "html": "Gym", "text": "Gym"},
        {"key": "custom_h", "label": "Internal", "type": "TEXT", "value": "HUSH", "html": "HUSH", "text": "HUSH"}])
ARTICLES = [
    HOOKED,
    article(2, "secret", "Secret draft", status="DRAFT", publishedAt=None, image=image(3)),
    article(3, "loose", "Loose story", path="/article/loose", edition=None, categories=[]),
    article(4, "puzzle", "Puzzle", path="/fall-2026/game/puzzle", categories=[GAMES], embedHtml=EMBED),
    article(5, "no-photo", "No photo", path="/winter-2025/article/no-photo", edition=WINTER, image=image(4, False)),
]
SHARED = {
    "editions": [FALL, WINTER], "categories": [CAMPUS, NEWS, GAMES], "writers": [ZOE, SAM],
    "images": [image(1), image(2), image(3), image(4, False)],
    "fields": [{"key": "custom_h", "label": "Internal", "type": "TEXT", "sortOrder": 1, "showOnArticlePage": False}],
    "site": {"siteName": "The 1600", "tagline": "Since <1971>", "logoId": None, "colorPrimary": "#123456",
             "colorAccent": "red;}body{display:none", "headingFont": "Playfair Display"},
}


def make_archive(folder):
    """Write a small archive that follows ARCHIVE-FORMAT.md."""
    files = {f"data/{name}.json": json.dumps(value).encode() for name, value in SHARED.items()}
    uploads = [f"uploads/media/{n}.png" for n in (1, 2, 3)]
    files.update({path: PNG for path in uploads})
    files["data/files.json"] = json.dumps([{"url": "/" + p, "file": p} for p in uploads]).encode()
    for a in ARTICLES:
        edition = a["edition"]["slug"] if a["edition"] else "no-edition"
        files[f"data/articles/{edition}/{a['slug']}.json"] = json.dumps(a).encode()
    manifest = {"format": "the-1600-archive", "formatVersion": 1, "exportedAt": "2026-12-30T20:00:00.000Z",
                "problems": [], "files": [{"path": p, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}
                                          for p, b in files.items()]}
    files["manifest.json"] = json.dumps(manifest).encode()
    for path, content in files.items():
        (folder / path).parent.mkdir(parents=True, exist_ok=True)
        (folder / path).write_bytes(content)
    return folder


class PageReader(HTMLParser):
    """Collects the live tags and the addresses a browser would load."""

    def __init__(self, page):
        super().__init__()
        self.tags, self.addresses = [], []
        self.feed(page.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))
        self.addresses += [value for name, value in attrs if name in ("href", "src")]


class RebuildTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = Path(temp.name)
        self.archive = make_archive(self.temp / "archive")

    def rebuild(self, source=None, **options):
        self.out = rw.rebuild(source or self.archive, **options)[0]
        self.site = self.out / "website"
        return self.out

    def read(self, path):
        return (self.site / path).read_text(encoding="utf-8")

    def all_pages(self):
        return "".join(p.read_text(encoding="utf-8") for p in self.site.rglob("*.html"))

    def query(self, sql):
        database = sqlite3.connect(str(self.out / "the1600.sqlite"))
        self.addCleanup(database.close)
        return database.execute(sql).fetchall()

    def assert_links_work(self):
        for page in self.site.rglob("*.html"):
            for address in PageReader(page).addresses:
                parts = urlsplit(address)
                if not parts.scheme:
                    self.assertTrue((page.parent / unquote(parts.path)).is_file(), f"{page}: {address}")

    def test_drafts_stay_private(self):
        self.rebuild()
        self.assertNotIn("secret", self.all_pages().lower())
        self.assertFalse((self.site / "uploads/media/3.png").exists())
        self.assertEqual(self.query("SELECT status FROM articles WHERE slug = 'secret'"), [("DRAFT",)])
        self.rebuild(include_drafts=True)
        self.assertIn("Draft: this was never published", self.read("fall-2026/article/secret/index.html"))
        self.assert_links_work()

    def test_pages_and_links(self):
        self.rebuild()
        self.assert_links_work()
        for path in ("index.html", "articles/index.html", "article/loose/index.html", "writer/zoe/index.html",
                     "fall-2026/game/puzzle/index.html", "edition/winter-2025/index.html"):
            self.assertTrue((self.site / path).is_file(), path)
        self.assertIn("Hooked", self.read("category/news/index.html"))  # comes from the subcategory
        nav = self.read("index.html").split("<nav")[1].split("</nav>")[0]
        self.assertIn("News", nav)
        self.assertNotIn("Games", nav)

    def test_article_page(self):
        self.rebuild()
        page = self.read("fall-2026/article/hooked/index.html")
        order = ["Campus &amp; Co", "<h1>Café &quot;Hooked&quot; &lt;b&gt;&amp; more&lt;/b&gt;</h1>", " and ",
                 "October 1, 2026", "media/1.png", "The dock", "Photo: Sam", "<p>Hi</p>", "media/2.png",
                 "Location", "Source one"]
        places = [page.split("<main>")[1].find(piece) for piece in order]
        self.assertNotIn(-1, places)
        self.assertEqual(places, sorted(places))
        self.assertNotIn("HUSH", page)
        self.assertIn("[Photo not in the archive]", self.read("winter-2025/article/no-photo/index.html"))

    def test_date_is_shown_only_when_the_paper_chose_to(self):
        older = article(7, "older", "Older export", path="/article/older")
        del older["showDate"]  # exports made before the setting existed
        hidden = article(6, "hidden", "Hidden date", path="/article/hidden", showDate=False)
        for a in (older, hidden):
            (self.archive / f"data/articles/fall-2026/{a['slug']}.json").write_text(json.dumps(a))
        self.rebuild()
        for slug in ("hidden", "older"):
            page = self.read(f"article/{slug}/index.html")
            self.assertNotIn("October 1, 2026", page)
            self.assertNotIn(" · ", page.split("<main>")[1].split("</main>")[0])
        self.assertEqual(self.query("SELECT slug, show_date, published_at FROM articles WHERE id IN ('a1','a6','a7') ORDER BY id"),
                         [("hooked", 1, "2026-10-01T00:00:00.000Z"), ("hidden", 0, "2026-10-01T00:00:00.000Z"),
                          ("older", 0, "2026-10-01T00:00:00.000Z")])

    def test_untrusted_code_is_not_live(self):
        self.rebuild()
        for page in self.site.rglob("*.html"):
            for tag, attrs in PageReader(page).tags:
                self.assertNotEqual(tag, "script")
                self.assertFalse([a for a in attrs if a.startswith("on")])
                self.assertNotIn("javascript:", attrs.get("href") or "")
                self.assertNotIn("://", attrs.get("src") or "")
        frames = [a for t, a in PageReader(self.site / "fall-2026/game/puzzle/index.html").tags if t == "iframe"]
        self.assertEqual([(f["srcdoc"], f["sandbox"]) for f in frames],
                         [(EMBED, "allow-scripts allow-popups allow-forms")])
        css = self.read("style.css")
        self.assertIn("#123456", css)
        self.assertNotIn("display:none", css)

    def test_database_and_csv(self):
        self.rebuild()
        self.assertEqual(self.query("PRAGMA foreign_key_check"), [])
        self.assertEqual(self.query("SELECT writer_id FROM article_writers WHERE article_id='a1' ORDER BY position"),
                         [("w1",), ("w2",)])
        self.assertTrue((self.out / "csv/articles.csv").read_bytes().startswith(b"\xef\xbb\xbf"))
        with open(self.out / "csv/articles.csv", encoding="utf-8-sig", newline="") as file:
            self.assertEqual({row["title"] for row in csv.DictReader(file)}, {a["title"] for a in ARTICLES})

    def test_zip_input(self):
        path = self.temp / "export.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for file in self.archive.rglob("*"):
                archive.write(file, Path("the-1600") / file.relative_to(self.archive))
        self.rebuild(path)
        self.assertFalse([w for w in rw.warnings if "checksum" in w or "Missing file" in w])
        self.assert_links_work()

    def test_single_article_input(self):
        path = self.temp / "hooked.json"
        photo = {"url": "/uploads/media/1.png", "file": "uploads/media/1.png",
                 "dataBase64": base64.b64encode(PNG).decode()}
        path.write_text(json.dumps(dict(SHARED, format="the-1600-article", formatVersion=1,
                                        article=HOOKED, files=[photo])), encoding="utf-8")
        self.rebuild(path)
        self.assertEqual((self.site / "uploads/media/1.png").read_bytes(), PNG)
        self.assert_links_work()

    def test_unsafe_zip_is_rejected(self):
        for name in ("../evil.txt", "/evil.txt", "a\\..\\..\\evil.txt", "C:/evil.txt"):
            path = self.temp / "evil.zip"
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr(name, "x")
            with self.assertRaisesRegex(rw.Problem, "not safe"):
                rw.rebuild(path)
        self.assertFalse((self.temp / "evil.txt").exists())

    def test_damage_is_reported_but_not_fatal(self):
        articles = self.archive / "data/articles"
        (articles / "fall-2026/puzzle.json").write_text("{ broken")
        (articles / "no-edition/loose.json").write_text(json.dumps(
            {"id": "a3", "slug": "loose", "status": "PUBLISHED", "writers": [None, 5], "body": {"html": "<![bad <p>", "text": "Saved"}}))
        (self.archive / "data/writers.json").unlink()
        self.rebuild()
        found = "\n".join(rw.warnings)
        self.assertIn("checksum differs): data/articles/fall-2026/puzzle.json", found)
        self.assertIn("Missing file: data/writers.json", found)
        self.assertIn("Zoë", self.read("fall-2026/article/hooked/index.html"))
        self.assertIn("Saved", self.read("article/loose/index.html"))
        self.assert_links_work()

    def test_newer_version_is_refused(self):
        (self.archive / "manifest.json").write_text('{"format": "the-1600-archive", "formatVersion": 2}')
        with self.assertRaisesRegex(rw.Problem, "version 2"):
            rw.rebuild(self.archive)

    def test_existing_output_is_kept(self):
        mine = self.temp / "rebuilt-website" / "mine.txt"
        mine.parent.mkdir()
        mine.write_text("keep")
        self.assertEqual(self.rebuild().name, "rebuilt-website-2")
        self.assertEqual(self.rebuild(output=mine.parent).name, "rebuilt-website-3")
        self.assertEqual([p.name for p in mine.parent.iterdir()], ["mine.txt"])

    def test_command_line_without_arguments(self):
        script = self.archive / "rebuild_website.py"
        script.write_bytes(Path(rw.__file__).read_bytes())
        done = subprocess.run([sys.executable, str(script)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn(b"1 draft (never public) left out", done.stdout)
        self.assertTrue((self.temp / "rebuilt-website/website/index.html").is_file())
        failed = subprocess.run([sys.executable, str(script), "nope.zip"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(failed.returncode, 1)
        self.assertNotIn(b"Traceback", failed.stderr)


if __name__ == "__main__":
    unittest.main()
