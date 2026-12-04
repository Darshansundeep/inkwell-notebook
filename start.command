#!/bin/zsh
# Double-click to start the Inkwell notebook server.
cd "$(dirname "$0")"
node server/server.mjs
