#!/usr/bin/env bash
# Puts the latest commit of Pantry on the staging site: builds the API and web images with Cloud
# Build, then deploys pantry-api and pantry-web to Cloud Run. Run it from Cloud Shell on main.
#
# Every value below can be overridden by setting it in the environment, for example:
#   REGION=asia-southeast2 scripts/deploy-staging.sh
set -euo pipefail

PROJECT="${PROJECT:-maui-test-517710}"
REGION="${REGION:-asia-southeast2}"
ARTIFACT_REPO="${ARTIFACT_REPO:-pantry}"
RUN_SERVICE_ACCOUNT="${RUN_SERVICE_ACCOUNT:-pantry-staging-run@${PROJECT}.iam.gserviceaccount.com}"
SQL_INSTANCE="${SQL_INSTANCE:-pantry-staging}"
DB_PASSWORD_SECRET="${DB_PASSWORD_SECRET:-pantry-staging-db-password}"
DB_NAME="${DB_NAME:-pantry}"
DB_USER="${DB_USER:-pantry}"

CONNECTION_NAME="${PROJECT}:${REGION}:${SQL_INSTANCE}"
IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT}/${ARTIFACT_REPO}"

cd "$(git rev-parse --show-toplevel)"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "The working tree has changes that are not committed. Commit them, or deploy from a clean checkout of main." >&2
  exit 1
fi
TAG="$(git rev-parse --short HEAD)"
API_IMAGE="${IMAGE_BASE}/pantry-api:${TAG}"
WEB_IMAGE="${IMAGE_BASE}/pantry-web:${TAG}"

PHOTO_BUCKET="${PROJECT}-pantry-photos"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
gcloud storage buckets describe "gs://${PHOTO_BUCKET}" --raw --format=json | python3 -c '
import json, sys
bucket = json.load(sys.stdin)
iam = bucket.get("iamConfiguration", {})
if (str(bucket.get("projectNumber")) != sys.argv[1] or
    iam.get("publicAccessPrevention") != "enforced" or
    not iam.get("uniformBucketLevelAccess", {}).get("enabled")):
    sys.exit("Check the photo bucket project and privacy settings in README.md before deploying.")
' "$PROJECT_NUMBER"
gcloud storage buckets get-iam-policy "gs://${PHOTO_BUCKET}" --format=json | python3 -c '
import json, sys
bindings = json.load(sys.stdin).get("bindings", [])
if bindings != [{"role": "roles/storage.objectUser", "members": ["serviceAccount:" + sys.argv[1]]}]:
    sys.exit("Grant only the API runtime Storage Object User on the photo bucket. See README.md.")
' "$RUN_SERVICE_ACCOUNT"

echo "==> Building the API image ${API_IMAGE}"
gcloud builds submit --project "$PROJECT" --config deploy/cloudbuild.yaml \
  --substitutions "_DOCKERFILE=api/Dockerfile,_IMAGE=${API_IMAGE}" .

echo "==> Building the web image ${WEB_IMAGE}"
gcloud builds submit --project "$PROJECT" --config deploy/cloudbuild.yaml \
  --substitutions "_DOCKERFILE=web/Dockerfile,_IMAGE=${WEB_IMAGE}" .

echo "==> Deploying pantry-api"
gcloud run deploy pantry-api --project "$PROJECT" --region "$REGION" \
  --image "$API_IMAGE" \
  --service-account "$RUN_SERVICE_ACCOUNT" \
  --add-cloudsql-instances "$CONNECTION_NAME" \
  --set-env-vars "PHOTO_BUCKET=${PHOTO_BUCKET},DATABASE_URL=postgres://${DB_USER}@/${DB_NAME}?host=/cloudsql/${CONNECTION_NAME}" \
  --set-secrets "PGPASSWORD=${DB_PASSWORD_SECRET}:latest" \
  --allow-unauthenticated \
  --min-instances 0 \
  --cpu 1 --memory 256Mi \
  --quiet

API_URL="$(gcloud run services describe pantry-api --project "$PROJECT" --region "$REGION" \
  --format='value(status.url)')"
echo "    API address: ${API_URL}"

echo "==> Deploying pantry-web"
gcloud run deploy pantry-web --project "$PROJECT" --region "$REGION" \
  --image "$WEB_IMAGE" \
  --set-env-vars "API_URL=${API_URL}" \
  --allow-unauthenticated \
  --min-instances 0 \
  --cpu 1 --memory 256Mi \
  --quiet

WEB_URL="$(gcloud run services describe pantry-web --project "$PROJECT" --region "$REGION" \
  --format='value(status.url)')"
echo "==> Staging is at: ${WEB_URL}"
echo "    Status page: ${WEB_URL}/status"
