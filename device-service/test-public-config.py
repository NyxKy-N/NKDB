"""Read-only public Auth smoke test. Never follow OAuth or print redirect parameters."""
import json
import re
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import build_opener, HTTPRedirectHandler, Request

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

root = Path(__file__).resolve().parents[1]
source = (root / 'next/dist/assets/js/device-account.js').read_text(encoding='utf-8')
endpoint = re.search(r'https://[a-z0-9]{20}\.supabase\.co', source)[0]
key = re.search(r'sb_publishable_[\w-]+', source)[0]
client = build_opener(NoRedirect)
settings = json.load(client.open(Request(endpoint+'/auth/v1/settings', headers={'apikey':key}), timeout=10))
for provider, domain in [('google','accounts.google.com'), ('github','github.com')]:
    assert settings['external'][provider] is True
    path = '/auth/v1/authorize?provider='+provider+'&redirect_to=http%3A%2F%2Flocalhost%3A4174%2F'
    try:
        client.open(Request(endpoint+path, headers={'apikey':key}), timeout=10)
        raise AssertionError('Expected OAuth redirect')
    except HTTPError as e:
        assert e.code == 302 and urlparse(e.headers['Location']).hostname == domain
    print(provider,'enabled, 302 (authorization only)')
for method in ['OPTIONS','POST']:
    req = Request(endpoint+'/functions/v1/nkdb-device', headers={'apikey': key}, method=method)
    try:
        status = client.open(req,timeout=10).status
    except HTTPError as e:
        status = e.code
    print('Edge',method,status)
    if status != (200 if method=='OPTIONS' else 401):
        raise SystemExit('Coordination endpoint unavailable or incorrectly configured')
