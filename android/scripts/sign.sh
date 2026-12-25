#!/bin/sh
# Puts the real signature on a built app: sign.sh <built.apk> <folder with the key> <signed.apk>
# The key is not in the repository. Without the same key, phones refuse an update.
set -e
zipalign -f -p 4 "$1" "$3.part"
apksigner sign --ks "$2/adswatter.p12" --ks-type PKCS12 --ks-key-alias adswatter --ks-pass "file:$2/password.txt" --out "$3" "$3.part"
rm -f "$3.part" "$3.idsig"
apksigner verify --min-sdk-version 31 --print-certs "$3"
