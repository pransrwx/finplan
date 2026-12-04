#!/usr/bin/env bash
# Re-downloads the pinned Tesseract files into vendor/tesseract/ and checks
# every SHA-256. Needs: bash, npm, curl, tar, gzip, sha256sum (or shasum).
# Run from the repository root: bash scripts/vendor-tesseract.sh
set -euo pipefail

OUT="vendor/tesseract"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

( cd "$TMP" && npm pack --silent tesseract.js@7.0.0 tesseract.js-core@7.0.0 >/dev/null )
mkdir -p "$TMP/js" "$TMP/core"
tar -xzf "$TMP/tesseract.js-7.0.0.tgz" -C "$TMP/js"
tar -xzf "$TMP/tesseract.js-core-7.0.0.tgz" -C "$TMP/core"

mkdir -p "$OUT"
cp "$TMP/js/package/dist/tesseract.esm.min.js" "$OUT/"
cp "$TMP/js/package/dist/worker.min.js" "$OUT/"
cp "$TMP/js/package/LICENSE.md" "$OUT/LICENSE-tesseract.js.txt"
cp "$TMP/core/package/LICENSE" "$OUT/LICENSE-tesseract.js-core.txt"
for f in tesseract-core-lstm.wasm.js tesseract-core-simd-lstm.wasm.js tesseract-core-relaxedsimd-lstm.wasm.js; do
  cp "$TMP/core/package/$f" "$OUT/"
done

curl -fsSL -o "$TMP/eng.traineddata" https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/eng.traineddata
gzip -9 -n -c "$TMP/eng.traineddata" > "$OUT/eng.traineddata.gz"

fail=0
check() {
  got="$(sha "$1")"
  if [ "$got" != "$2" ]; then echo "MISMATCH $1"; echo "  expected $2"; echo "  got      $got"; fail=1; else echo "ok $1"; fi
}
check "$TMP/eng.traineddata"                        7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2
check "$OUT/eng.traineddata.gz"                     2a66ec904bc0e7657b27e200a874c01e1bc8a58b756cbbaa9afbae736fa50edc
check "$OUT/tesseract.esm.min.js"                   64871d76c75609fd5413b88a8171e2ef40deedd77d5875ba23df104b2d05eb29
check "$OUT/worker.min.js"                          576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d
check "$OUT/tesseract-core-lstm.wasm.js"            eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680
check "$OUT/tesseract-core-simd-lstm.wasm.js"       c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38
check "$OUT/tesseract-core-relaxedsimd-lstm.wasm.js" 861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3
check "$OUT/LICENSE-tesseract.js.txt"               b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1
check "$OUT/LICENSE-tesseract.js-core.txt"          c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08
exit $fail
