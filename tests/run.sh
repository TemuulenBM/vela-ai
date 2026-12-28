#!/bin/sh
# Starts the test database, runs the tests against it and removes it.
set -eu
cd "$(dirname "$0")/.."
compose="docker compose -p vela-test -f docker-compose.test.yml"
trap '$compose down -v >/dev/null 2>&1' EXIT
$compose up -d --quiet-pull
WS_PROXY="$($compose port proxy 80)" \
DATABASE_URL="postgresql://postgres:postgres@db:5432/postgres" \
QPAY_PASSWORD="test-only" \
  ./node_modules/.bin/tsx --test tests/*.test.ts
