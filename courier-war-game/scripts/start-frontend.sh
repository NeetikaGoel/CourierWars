#!/bin/bash

# go to frontend folder
cd "$(dirname "$0")/../frontend" || exit 1

# use the per-user Node.js that scripts/dependencies.sh installs when the system one is too old
if [ -x "$HOME/.local/courier-war-node/bin/node" ]; then
    export PATH="$HOME/.local/courier-war-node/bin:$PATH"
fi

# start vite frontend
npm run dev