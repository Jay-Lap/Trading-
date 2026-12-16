#!/bin/sh
# Download SOLUSDT futures 4h klines, 5-min metrics and funding from Binance's public archive (no key needed).
set -e
D=${BV_DIR:-research/sol4h/data}; B=https://data.binance.vision/data/futures/um
mkdir -p $D/klines $D/metrics $D/funding
for y in 2023 2024 2025 2026; do for m in 01 02 03 04 05 06 07 08 09 10 11 12; do
  curl -sf -o $D/klines/k-$y-$m.zip $B/monthly/klines/SOLUSDT/4h/SOLUSDT-4h-$y-$m.zip || true
  [ $y -ge 2024 ] && { curl -sf -o $D/funding/f-$y-$m.zip $B/monthly/fundingRate/SOLUSDT/SOLUSDT-fundingRate-$y-$m.zip || true; }
done; done
d=2024-01-01; end=$(date -u +%F)
while [ "$d" \< "$end" ]; do curl -sf -o $D/metrics/m-$d.zip $B/daily/metrics/SOLUSDT/SOLUSDT-metrics-$d.zip || true; d=$(date -u -d "$d +1 day" +%F); done
for x in klines metrics funding; do (cd $D/$x && for z in *.zip; do [ -f "$z" ] && unzip -o -q "$z" && rm "$z"; done); done
