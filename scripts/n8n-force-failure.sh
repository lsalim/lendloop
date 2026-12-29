#!/usr/bin/env bash
# Forces a failure to show the error workflow at work.
#
# Sends workflow 1 a correctly signed loan event with the recipient missing,
# as a bug in Convex might. The signature check passes, "Complete event?" refuses
# it (HTTP 422) and fails the run, and "LendLoop 3: error alerts" logs an alert.
# Nothing changes in Convex.
set -euo pipefail
cd "$(dirname "$0")/.."

URL=http://localhost:5678/webhook/lendloop-loan-events
BODY='{"event":"loan.requested","toolName":"Forced failure test","startDate":"2027-01-01","endDate":"2027-01-02"}'

# Signed like Convex does: HMAC-SHA256 over "timestamp.body". The secret goes
# to node through the environment, not the command line.
SECRET=$(npx convex env get CONVEX_TO_N8N_SECRET 2>/dev/null | tail -n 1)
TIMESTAMP=$(date +%s)
SIGNATURE=$(SECRET="$SECRET" MESSAGE="$TIMESTAMP.$BODY" node -e '
  const { createHmac } = require("node:crypto");
  process.stdout.write(createHmac("sha256", process.env.SECRET).update(process.env.MESSAGE).digest("hex"));')

echo "Sending a signed event with no recipient..."
curl -s -w "  (HTTP %{http_code})\n" -X POST "$URL" \
  -H "content-type: application/json" \
  -H "x-lendloop-timestamp: $TIMESTAMP" \
  -H "x-lendloop-signature: $SIGNATURE" \
  --data-raw "$BODY"
echo "Expected: HTTP 422. Now open http://localhost:5678, workflow"
echo "\"LendLoop 3: error alerts\" > Executions: the newest run is the alert."
