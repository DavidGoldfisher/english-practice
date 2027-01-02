#!/usr/bin/env python3
"""Move changes between the live app (repository root) and the beta (beta/).

    python3 tools/beta.py promote   beta -> live, after a change was approved in the beta
    python3 tools/beta.py sync      live -> beta, to bring a fix made in the live app to the beta

New work is written in beta/ first. The two copies may differ only in the pairs
below, which keep the beta's data, caches and identity away from the live app:
both are served from the same origin, so they share localStorage and CacheStorage.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

LIVE_CONFIG = '''		  apiKey: "AIzaSyAHC-21WlwH2xeq8spUyI8KtT0AXGow_dQ",
		  authDomain: "english-practice-8acf7.firebaseapp.com",
		  projectId: "english-practice-8acf7",
		  storageBucket: "english-practice-8acf7.firebasestorage.app",
		  messagingSenderId: "524566443392",
		  appId: "1:524566443392:web:88e577ce1494e004a4fd65",
		  measurementId: "G-NCJP622F7G"
'''
# The beta's own Firebase project. Never put the live project here.
BETA_CONFIG = '''		  apiKey: "AIzaSyC1oDq3sITxgazITty7_tCJnpuOazjTdNo",
		  authDomain: "english-practice-beta.firebaseapp.com",
		  projectId: "english-practice-beta",
		  storageBucket: "english-practice-beta.firebasestorage.app",
		  messagingSenderId: "77796371289",
		  appId: "1:77796371289:web:f3d8724073d28d3553ba48"
'''

LIVE_ICON = 'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjgiIGhlaWdodD0iMTI4IiB2aWV3Qm94PSIwIDAgMTI4IDEyOCI+CiAgPGNpcmNsZSBjeD0iNjQiIGN5PSI2NCIgcj0iNjAiIGZpbGw9IiMxYTczZTgiLz4KICA8dGV4dCB4PSI1MCUiIHk9IjU1JSIgZm9udC1mYW1pbHk9IkFyaWFsLCBzYW5zLXNlcmlmIiBmb250LXNpemU9IjQ1IiBmaWxsPSJ3aGl0ZSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iIGZvbnQtd2VpZ2h0PSJib2xkIj5FUDwvdGV4dD4KPC9zdmc+'

HEADING = '<h2 style="color: var(--primary); margin: 0;">English Practice'
BADGE = ' <span style="background:#e8710a; color:#fff; font-size:12px; padding:3px 8px; border-radius:10px; vertical-align:middle;">BETA</span>'

# file -> [(text in the live app, text in the beta)]
PAIRS = {
    'index.html': [
        ('<title>English Practice - Cloud Sync</title>', '<title>English Practice BETA</title>'),
        ('<meta name="theme-color" content="#1a73e8">', '<meta name="theme-color" content="#e8710a">'),
        ('<meta name="apple-mobile-web-app-title" content="English">', '<meta name="apple-mobile-web-app-title" content="English BETA">'),
        ('<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,' + LIVE_ICON + '">',
         '<link rel="icon" type="image/png" href="icons/icon-192.png">'),
        ('<script src="vendor/firebase-10.7.1/firebase-app-compat.js">', '<script src="../vendor/firebase-10.7.1/firebase-app-compat.js">'),
        ('<script src="vendor/firebase-10.7.1/firebase-auth-compat.js">', '<script src="../vendor/firebase-10.7.1/firebase-auth-compat.js">'),
        ('<script src="vendor/firebase-10.7.1/firebase-firestore-compat.js">', '<script src="../vendor/firebase-10.7.1/firebase-firestore-compat.js">'),
        ("const PDFJS_DIR = './vendor/", "const PDFJS_DIR = '../vendor/"),
        ("const LEMMAS_URL = 'vendor/", "const LEMMAS_URL = '../vendor/"),
        (HEADING + '</h2>', HEADING + BADGE + '</h2>'),
        (LIVE_CONFIG, BETA_CONFIG),
        ("const DB_KEY = 'EnglishApp_V8_Pro';", "const DB_KEY = 'EnglishAppBeta_V8_Pro';"),
        ("const GUEST_KEY = 'EnglishApp_Guest';", "const GUEST_KEY = 'EnglishAppBeta_Guest';"),
        ('"EnglishPractice_Backup"', '"EnglishPractice_BETA_Backup"'),
    ],
    'sw.js': [
        # The live worker deletes every other cache that starts with "english-practice-",
        # so the beta's cache must not start with that.
        ("const CACHE = 'english-practice-v1';", "const CACHE = 'ep-beta-v1';"),
        ("name.startsWith('english-practice-')", "name.startsWith('ep-beta-')"),
        ("    'vendor/firebase-10.7.1/firebase-app-compat.js'", "    '../vendor/firebase-10.7.1/firebase-app-compat.js'"),
        ("    'vendor/firebase-10.7.1/firebase-auth-compat.js'", "    '../vendor/firebase-10.7.1/firebase-auth-compat.js'"),
        ("    'vendor/firebase-10.7.1/firebase-firestore-compat.js'", "    '../vendor/firebase-10.7.1/firebase-firestore-compat.js'"),
        ("url.pathname.startsWith(scopePath + 'vendor/')", "url.pathname.startsWith(new URL('../vendor/', self.registration.scope).pathname)"),
    ],
}


def convert(name, source, target, to_live):
    raw = source.read_bytes().decode('utf-8')
    crlf = '\r\n' in raw
    text = raw.replace('\r\n', '\n')
    for live, beta in PAIRS[name]:
        old, new = (beta, live) if to_live else (live, beta)
        if text.count(old) != 1:
            sys.exit(f'{source}: expected exactly one occurrence of: {old[:90]!r}. Nothing was written.')
        text = text.replace(old, new)
    return target, text.replace('\n', '\r\n') if crlf else text


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ('promote', 'sync'):
        sys.exit(__doc__)
    to_live = sys.argv[1] == 'promote'
    source, target = (ROOT / 'beta', ROOT) if to_live else (ROOT, ROOT / 'beta')
    results = [convert(name, source / name, target / name, to_live) for name in PAIRS]
    for path, text in results:
        path.write_bytes(text.encode('utf-8'))
        print('wrote', path.relative_to(ROOT))


if __name__ == '__main__':
    main()
