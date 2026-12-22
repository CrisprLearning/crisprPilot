#!/usr/bin/env bash
# Assembles what GitHub Pages serves at pilot.crisprlearning.com into "$1"
# (default: _site), from the files git tracks in the current checkout.
#
# The repository is public and holds much more than the site: API contracts,
# notes, server source, old experiments, the React source. "Deploy from a
# branch" served all of it on the console's own origin. This copies only what
# the live legacy console loads, so everything else stays off the domain:
#   - the legacy pages at the root (*.html), minus the React source entries
#     (app.html, forms.html, player.html load /src/*.jsx and only work under
#     Vite);
#   - controllers/ and assets/ (their scripts, styles, fonts, images);
#   - admin_html/assets/plugins/form-select2 (course-management.html);
#   - SYLLABUS_FIXED.json (controllers/course-management.js);
#   - CNAME and .nojekyll.
# A page that starts loading something new from outside this list needs it
# added here, or it will 404 on the live site.
set -euo pipefail

out="${1:-_site}"
rm -rf "$out"
mkdir -p "$out"

copy_tracked() {
  # Copies tracked files only (never node_modules, .env or local leftovers),
  # keeping their paths. Paths with spaces or quotes are handled by -z.
  git ls-files -z -- "$@" | while IFS= read -r -d '' file; do
    mkdir -p "$out/$(dirname "$file")"
    cp -p "$file" "$out/$file"
  done
}

for page in $(git ls-files -- '*.html' | grep -v /); do
  case "$page" in
    app.html|forms.html|player.html) ;;
    *) copy_tracked "$page" ;;
  esac
done

copy_tracked controllers assets admin_html/assets/plugins/form-select2 \
  SYLLABUS_FIXED.json CNAME
touch "$out/.nojekyll"

echo "Pages site: $(find "$out" -type f | wc -l | tr -d ' ') files in $out"
