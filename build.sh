#!/usr/bin/env bash
# Assemble src/ into app.html (page body for the Claude artifact) and index.html (standalone, double-click to open).
set -euo pipefail
cd "$(dirname "$0")"
{
  cat <<'HEAD'
<title>رادار Boom &amp; Crash</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=Readex+Pro:wght@500;600;700&display=swap">
HEAD
  echo '<style>'; cat src/styles.css; echo '</style>'
  cat src/body.html
  echo '<script src="https://unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js"></script>'
  echo '<script>'; cat src/engine.js; echo; cat src/deep.js; echo; sed -e '/^\/\*@include bands\*\/$/{' -e 'r src/bands-data.js' -e 'r src/bands.js' -e 'r src/bands-view.js' -e 'r src/real-data.js' -e 'r src/real.js' -e 'r src/real-view.js' -e 'd' -e '}' src/app.js; echo '</script>'
} > app.html
{
  printf '<!doctype html>\n<html lang="ar" dir="rtl" data-theme="dark">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font-size:14px}[hidden]{display:none!important}img{max-width:100%%}</style>\n</head>\n<body>\n'
  cat app.html
  printf '\n</body>\n</html>\n'
} > index.html
node -e "const s=require('fs').readFileSync('app.html','utf8'); const js=s.split('<script>')[1].split('</script>')[0]; new Function(js); console.log('script parses OK,', (s.length/1024).toFixed(0)+'KB')"
