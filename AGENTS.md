# AGENTS.md

Rules for AI coding agents working in this folder. README.md describes the project.

## Hard rules

- **Use only the course stack**:
  - QGIS 3.34 (PyQGIS)
  - PostgreSQL 16 / PostGIS 3.5
  - GeoServer 2.26 (WMS, WFS, SLD, GeoWebCache)
  - OpenLayers 10.2.1, kept locally in `web/lib/ol/`

  **Ask the user before adding anything else.** That includes pgRouting, GeoServer extensions (such as WPS),
  Python packages not already in the container, JavaScript libraries other than OpenLayers, and new server
  processes. The Maki icons in `web/lib/maki/` are static CC0 SVG files, not a library.
- **The page makes no requests outside the machine.** No CDNs, no external tile servers or fonts. Check this in
  every browser test.
- **Nothing the user places in the "Planla" (what-if) mode is written to the database.** It stays in the page;
  "GeoJSON indir" is the only export.
- **Git:** the folder is a git repository (branch `main`, SHA-256 object format, no remote). Commit only when the
  user asks, and don't add a remote or push unless asked. Never commit what `.gitignore` leaves out.
- **Language:** Turkish for everything people see: the web page (labels, notes, number format `tr-TR`), GeoServer
  layer titles, and the category and district names stored in the database. English for everything else: identifiers,
  file names, database tables, columns and codes, GeoServer layer and style names, URL parameters, comments, scripts,
  README and this file.
- **Shell:**
  - Use `set -euo pipefail` (`scripts/common.sh` sets it).
  - Stop processes by PID or task id, never `pkill -f <pattern>` (the pattern matches your own command line).
  - Stop only processes you started.
- **Network:** overpass-api.de bans this network, so use the Geofabrik extract in `data/raw/` and don't switch to
  other Overpass mirrors. The connection drops often. Give every download resume and retry: write to `.part`, then
  rename.
- **Web page:** after changing a file in `web/js/` or `web/style.css`, run `python3 scripts/web_versions.py`
  (the server sends no caching rules, so browsers otherwise keep old copies). After changing `web/js/engine.js`, run
  `node --test tests/`.
- **Confirm before long rebuilds that change results** (category lists, colours, study area). The user has
  confirmed the current choices; don't reopen them.
