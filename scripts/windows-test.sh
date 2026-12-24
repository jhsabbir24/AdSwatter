#!/bin/sh
# Sends the finished installer to GitHub's Windows machine. The branch is thrown away and made again each time.
set -e
b=$(mktemp -d)
git archive HEAD | tar x -C "$b"
mkdir "$b/installer" && split -b 45M dist/AdSwatter-Setup-*.exe "$b/installer/part-"
cd "$b" && git init -q -b windows-test && git add -A
git -c user.name=Claude -c user.email=noreply@anthropic.com commit -qm "Installer to test"
git push -qf https://github.com/jhsabbir24/adswatter windows-test
rm -rf "$b"
