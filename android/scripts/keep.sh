#!/bin/sh
# Puts what the test on GitHub's phone has written so far on the branch android-results-<version>.
set -e
T=$(mktemp -d)
mkdir -p "results/$1" && cp -r "results/$1" "$T/" && cd "$T"
git init -q -b "android-results-$1" && git add -A
git -c user.name=ci -c user.email=ci@localhost commit -qm "Results of $GITHUB_SHA" --allow-empty
git push -qf "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY" "android-results-$1"
rm -rf "$T"
