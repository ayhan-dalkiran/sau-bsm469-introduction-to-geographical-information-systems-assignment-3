#!/usr/bin/env python3
"""Write the cache versions of the web page's own files into web/index.html.

The page's server (python3 -m http.server) sends no caching rules, so on a plain reload a browser may keep an old
copy of a script that no longer fits the page. index.html therefore asks for each of its files with ?v=<hash of its
content>: style.css in its <link>, the modules in web/js/ through the import map, which every import goes through.
Run it after changing any of those files:  python3 scripts/web_versions.py   (--check: only say whether it is needed)
"""
import glob
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
INDEX = os.path.join(WEB, "index.html")


def version(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:10]


def updated(html):
    modules = sorted(os.path.relpath(p, WEB) for p in glob.glob(os.path.join(WEB, "js", "*.js")))
    imports = {f"./{m}": f"./{m}?v={version(os.path.join(WEB, m))}" for m in modules}
    block = json.dumps({"imports": imports}, indent=2)
    html, n = re.subn(r'(<script type="importmap">\n).*?(\n  </script>)', lambda m: m.group(1) + block + m.group(2),
                      html, flags=re.S)
    if n != 1:
        sys.exit("web_versions: no import map found in web/index.html")
    html, n = re.subn(r'href="style\.css\?v=[0-9a-f]*"', f'href="style.css?v={version(os.path.join(WEB, "style.css"))}"', html)
    if n != 1:
        sys.exit("web_versions: no style.css link found in web/index.html")
    return html


def main():
    with open(INDEX, encoding="utf-8") as f:
        html = f.read()
    new = updated(html)
    if "--check" in sys.argv[1:]:
        if new != html:
            sys.exit("web/index.html: cache versions are out of date, run python3 scripts/web_versions.py")
        print("web/index.html: cache versions are up to date")
        return
    if new == html:
        print("web/index.html: cache versions already up to date")
        return
    with open(INDEX + ".part", "w", encoding="utf-8") as f:
        f.write(new)
    os.replace(INDEX + ".part", INDEX)
    print("web/index.html: cache versions updated")


if __name__ == "__main__":
    main()
