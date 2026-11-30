"""Verify database readiness, app HTML and real JS/CSS bodies. No browser or AI calls."""
import json
import sys
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = set()
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        path = values.get('src') if tag == 'script' else values.get('href') if tag == 'link' else None
        if path and urlsplit(path).path.endswith(('.js', '.css')):
            self.assets.add(path)

def check(origin, revision):
    parsed = urlsplit(origin)
    if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('', '/'):
        raise ValueError('Invalid origin')
    if parsed.scheme != 'https' and not (parsed.scheme == 'http' and parsed.hostname == '127.0.0.1'):
        raise ValueError('HTTPS required outside loopback')
    with urlopen(origin.rstrip('/') + '/api/health', timeout=10) as response:
        data = json.loads(response.read(65536))
        assert response.status == 200 and data['status'] == 'ok' and data['revision'] == revision
    with urlopen(origin, timeout=10) as response:
        html = response.read(1048576).decode('utf-8')
        assert response.status == 200 and html.lstrip().lower().startswith('<!doctype html>')
    doc = Document(); doc.feed(html)
    assert any(path.endswith('.js') for path in doc.assets) and any(path.endswith('.css') for path in doc.assets)
    for path in doc.assets:
        url = urljoin(origin, path)
        assert urlsplit(url).netloc == parsed.netloc and urlsplit(url).path.startswith('/_next/static/')
        with urlopen(Request(url, headers={'Range': 'bytes=0-1023'}), timeout=10) as response:
            mime = response.headers.get_content_type()
            assert response.status in (200, 206) and response.read(1024)
            assert mime == 'text/css' if path.endswith('.css') else mime in ('text/javascript', 'application/javascript')

if __name__ == '__main__':
    try:
        check(sys.argv[1], sys.argv[2])
        print('Readiness passed: database, revision, HTML, JS and CSS.')
    except Exception:
        print('Readiness failed; existing release must be retained.', file=sys.stderr)
        sys.exit(1)
