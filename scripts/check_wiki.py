"""Check the built research wiki, optionally against a local HTTP server."""
import argparse
from html.parser import HTMLParser
from pathlib import Path
import shutil
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
WIKI = ROOT / "out/raw/pages/wiki"


class Page(HTMLParser):
    def __init__(self, page):
        super().__init__()
        self.ids, self.links = set(), set()
        self.feed(page.read_text())

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            assert attrs['id'] not in self.ids, attrs['id']
            self.ids.add(attrs['id'])
        if tag in ('a', 'link', 'img', 'script'):
            target = attrs.get('href', attrs.get('src'))
            if target:
                self.links.add(target)


def check_links():
    pages = {p: Page(p) for p in WIKI.glob("*.html")}
    assert len(pages) >= 31
    errors = []
    for source, page in pages.items():
        for url in page.links:
            parts = urlsplit(url)
            if parts.netloc:
                continue
            assert not parts.scheme, url
            dest = (source.parent / unquote(parts.path)).resolve() if parts.path else source
            if dest.is_dir():
                dest = dest / 'index.html'
            if not dest.is_file() or (parts.fragment and dest in pages and unquote(parts.fragment) not in pages[dest].ids):
                errors.append((source.name, url))
    assert not errors, errors
    print(f"Checked local links, anchors and assets on {len(pages)} pages")


def check_site(url):
    from playwright.sync_api import sync_playwright, expect
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320, 390, 1280]:
            page = browser.new_page(viewport={"width":width,"height":844})
            errors = []
            page.on("pageerror",lambda e: errors.append(str(e)))
            page.goto(url)
            expect(page.locator('#change')).to_be_visible()
            page.locator('#search').fill('private GPS')
            expect(page.locator('#library')).to_be_hidden()
            assert page.locator('#matches a[href="channel-use.html"]').count() == 1
            page.locator('#search').fill('')
            expect(page.locator('#library')).to_be_visible()
            for mode in page.locator('#case option').evaluate_all('items => items.map(item=>item.value)'):
                page.locator('#case').select_option(mode)
                for change in page.locator('#change option').evaluate_all('items => items.map(item=>item.value)'):
                    page.locator('#change').select_option(change)
                    assert page.locator('#results .track').count() == 2
                    assert page.locator('#results .track i').count() in (6, 10)
                    text = page.locator('#results').inner_text()
                    assert all(word not in text for word in ['undefined','NaN','Infinity']), text
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width,mode,change)
            page.locator('#case').select_option('gradual')
            page.locator('#change').select_option('pair')
            expect(page.locator('#results')).to_contain_text('90.8%')
            for path in sorted(WIKI.glob('*.html')):
                if path.name=='index.html':
                    continue
                page.goto(url+path.name)
                expect(page.locator('article h1').first).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width, path.name)
                assert page.evaluate('Array.from(document.images).every(img => img.naturalWidth>0)'), path.name
            assert not errors, errors
            print(f"Passed search, all comparisons and every report at {width}px")
            page.close()
        browser.close()


if __name__=="__main__":
    args = argparse.ArgumentParser()
    args.add_argument('--url', help='Local URL, e.g. http://localhost:3098/wiki/')
    options = args.parse_args()
    check_links()
    if options.url:
        check_site(options.url.rstrip('/')+'/')
