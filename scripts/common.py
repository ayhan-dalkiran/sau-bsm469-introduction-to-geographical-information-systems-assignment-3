"""Shared settings for the Python pipeline steps, as scripts/common.sh is for the shell ones: folders, the PostGIS
connection (the dev container sets PG*; outside it the same defaults as common.sh) and a psql helper."""
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
WORK = os.path.join(ROOT, "data", "work")

for key, default in {"PGHOST": "localhost", "PGPORT": "5432", "PGUSER": "gis", "PGPASSWORD": "gis",
                     "PGDATABASE": "ankara15"}.items():
    os.environ.setdefault(key, default)   # psql reads them too
PG = "PG:host={PGHOST} port={PGPORT} dbname={PGDATABASE} user={PGUSER} password={PGPASSWORD}".format(**os.environ)


def psql(sql, stdin=None):
    """Run SQL with psql (stops at the first error); returns its unaligned output, rows split by newlines and
    fields by |."""
    return subprocess.run(["psql", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], input=stdin,
                          check=True, capture_output=True, text=True).stdout.strip()
