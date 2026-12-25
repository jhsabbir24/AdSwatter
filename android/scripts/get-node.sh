#!/bin/sh
# Fetches Node.js for phones, made by the nodejs-mobile project, and checks that it is the file we know.
set -e
cd "$(dirname "$0")/../app"
[ -f libnode/bin/arm64-v8a/libnode.so ] && exit 0
curl -fsSL --retry 3 -o /tmp/libnode.zip https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v18.20.4/nodejs-mobile-v18.20.4-android.zip
echo "bd7321eaa1a7602fbe0bb87302df2d79d87835cf4363fbdd17c350dbb485c2af  /tmp/libnode.zip" | sha256sum -c -
mkdir -p libnode && unzip -qo /tmp/libnode.zip -d libnode && rm /tmp/libnode.zip
