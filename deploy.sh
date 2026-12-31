#!/bin/sh
# Puts Spotto online on Cloud Run: one small copy at most, asleep when nobody visits.
# Test first (npm test). Going back: gcloud run services update-traffic spotto --to-revisions=<older>=100
cd "$(dirname "$0")" && exec gcloud run deploy spotto --source . \
  --account="${GCP_ACCOUNT:?set GCP_ACCOUNT}" --project=spotto-asl-search --region=us-east1 \
  --service-account=spotto-run@spotto-asl-search.iam.gserviceaccount.com \
  --set-secrets=SIGN_SPEAK_API_KEY=sign-speak-key:1 \
  --min-instances=0 --max-instances=1 --concurrency=40 --cpu=1 --memory=512Mi --timeout=120 \
  --no-invoker-iam-check --quiet
