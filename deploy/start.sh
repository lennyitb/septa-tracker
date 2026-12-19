#!/bin/sh
# Container entrypoint for the dispenser deployment: fetch the repo at $REF and run it.
set -eu
mkdir -p /tmp/app
wget -qO- "https://codeload.github.com/lennyitb/septa-tracker/tar.gz/${REF:-main}" | tar xz -C /tmp/app --strip-components=1
cd /tmp/app
exec node server.js
