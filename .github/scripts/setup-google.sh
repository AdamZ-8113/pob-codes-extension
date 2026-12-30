#!/usr/bin/env bash
# Run once in the publisher's Google Cloud Shell. Does not contact either store.
set -euo pipefail
project=${1:?Usage: bash .github/scripts/setup-google.sh YOUR_GOOGLE_CLOUD_PROJECT_ID}
pool=pob-codes-github
provider=extension-publisher
account="pob-codes-store@$project.iam.gserviceaccount.com"
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" =~ ^[0-9]+$ ]] || exit 1
gcloud services enable chromewebstore.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project="$project"
gcloud iam service-accounts create pob-codes-store --display-name="PoB Codes Chrome Web Store" --project="$project"
gcloud iam workload-identity-pools create "$pool" --location=global --project="$project"
condition="assertion.repository_id == '1495683121' && assertion.repository_owner_id == '45578715'"
condition+=" && assertion.ref == 'refs/heads/main' && assertion.event_name == 'workflow_dispatch'"
condition+=" && assertion.environment == 'chrome-store'"
condition+=" && assertion.workflow_ref == 'AdamZ-8113/pob-codes-extension/.github/workflows/publish.yml@refs/heads/main'"
gcloud iam workload-identity-pools providers create-oidc "$provider" \
  --project="$project" --location=global --workload-identity-pool="$pool" \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="$condition"
pool_path="projects/$number/locations/global/workloadIdentityPools/$pool"
gcloud iam service-accounts add-iam-policy-binding "$account" --project="$project" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/$pool_path/attribute.repository_id/1495683121"
echo "GCP_SERVICE_ACCOUNT=$account"
echo "GCP_WORKLOAD_IDENTITY_PROVIDER=$pool_path/providers/$provider"
