# Releasing PoB Codes

Pushes to main and pull requests run checks only. A tag, GitHub release or merged pull request cannot trigger store submission. Use the existing listings for [Chrome](https://chromewebstore.google.com/detail/pob-codes/jkcchjcpcldfhjfacjnggiicpjjpccpe) and [Firefox](https://addons.mozilla.org/firefox/addon/pob-codes/).

## One-time credentials

The [GitHub environments](https://github.com/AdamZ-8113/pob-codes-extension/settings/environments) are restricted to the main branch. Keep store credentials there. Never put them in chat, a release file, a workflow input, a screenshot or the repository. Protect write access to main and review changes to the workflows and scripts. No extra GitHub approval click is required with these settings.

### Firefox

1. Sign into the account that maintains the extension. Open [AMO API credentials](https://addons.mozilla.org/en-US/developers/addon/api/key/). Generate a JWT issuer and secret for the workflow. Avoid revoking keys in use elsewhere.
2. In **Settings > Environments > firefox-store**, use **Add environment secret** twice. Store the issuer as `AMO_JWT_ISSUER` and the secret as `AMO_JWT_SECRET`. The add-on ID is already set to `open-build@pob.codes`.
3. Run the read-only status check below for Firefox. It queries the developer version list, including pending versions.

### Chrome

1. Sign into the Chrome publisher account with two-step verification. Select or create a dedicated [Google Cloud project](https://console.cloud.google.com/projectcreate) where you can enable APIs and manage service accounts and workload identity pools. Use the **project ID** in the command below.
2. Review [setup-google.sh](.github/scripts/setup-google.sh). Open [Google Cloud Shell](https://shell.cloud.google.com/) and run the following once, replacing YOUR_PROJECT_ID. The script enables the APIs, creates a dedicated service account and sets up keyless access for this repository's manual Chrome job on main. If a resource already exists or setup stops partway, check which step completed before continuing. Do not create another key.

```bash
git clone --depth 1 https://github.com/AdamZ-8113/pob-codes-extension.git
cd pob-codes-extension
bash .github/scripts/setup-google.sh YOUR_PROJECT_ID
```

3. In the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), select the correct publisher. Under **Account**, link the service account email printed as `GCP_SERVICE_ACCOUNT`. Google allows one linked service account per publisher. If one is already linked, check its existing use before replacing it. Copy the **Publisher ID** from **Publisher > Settings**. This differs from the extension ID.
4. In **Settings > Environments > chrome-store**, add three **environment variables**. Use the printed values of `GCP_SERVICE_ACCOUNT` and `GCP_WORKLOAD_IDENTITY_PROVIDER` and the publisher ID as `CWS_PUBLISHER_ID`. No Google JSON key or refresh token is needed.
5. Allow a few minutes for permissions to propagate. Run the read-only Chrome status check.

See [Google's service account instructions](https://developer.chrome.com/docs/webstore/service-accounts), [GitHub OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-google-cloud-platform) and the [Mozilla submission API](https://mozilla.github.io/addons-server/topics/api/addons.html).

## Release procedure for maintainers and agents

Only submit after an explicit instruction naming the intended release and stores. A request to prepare, test, push or create a GitHub pre-release does not authorize a store upload.

1. Update `src/manifest.json` and write public notes in `releases/X.Y.Z.md`. Check [CONTRIBUTING.md](CONTRIBUTING.md) for versioned filenames and manual tests. Run `python package.py --test` and `node --test .github/scripts/stores.test.mjs`. Review site access, permissions and privacy disclosures. If any changed, reconcile the store listings and the checks before release.
2. Push the reviewed commit to main. Verify the Validate extension workflow succeeded. Capture the version and the exact full SHA of that commit. Use those same values for every step. If main moves, stop and verify the new commit before selecting it.
3. Use [Store updates](https://github.com/AdamZ-8113/pob-codes-extension/actions/workflows/publish.yml) with `dry-run` for an offline build. It tests both packages, checks permissions and the source ZIP, and saves the packages for seven days. No store credentials are loaded. Use `status` to check credentials and store state with read-only API calls. Choose `chrome`, `firefox` or `both`.
4. Only when authorized, use `submit` for the selected stores. This requests **public distribution upon approval**. Both store jobs run independently. Read the run summary and check status later. A successful submission is not proof of publication.
5. For a GitHub release, use [GitHub release only](https://github.com/AdamZ-8113/pob-codes-extension/actions/workflows/github-release.yml) with `prerelease` for testers or `release` for a stable release. It attaches the Chrome and Firefox ZIPs and uses the same notes. Promotion requires the same commit and byte-identical ZIPs. Use a new version for changed pre-release packages. This workflow never contacts the stores.

### GitHub CLI examples (PowerShell)

Run in the extension repo from a clean, reviewed main checkout. These examples perform an offline build and a status check. For the latter, select a single store if only one has credentials configured.

```powershell
$version = (Get-Content src/manifest.json -Raw | ConvertFrom-Json).version
$sha = git rev-parse HEAD
gh workflow run publish.yml --ref main -f "version=$version" -f "commit=$sha" -f mode=dry-run -f stores=both
gh workflow run publish.yml --ref main -f "version=$version" -f "commit=$sha" -f mode=status -f stores=both
```

Run one command at a time and check its result before proceeding. For an authorized submission, change the mode to `submit`. The GitHub-only workflow accepts the same commit and version with its own mode and no stores field. Use `gh run list --workflow publish.yml` and `gh run view RUN_ID` to follow a run.

## Recovery

- If only one store fails, check status first, then retry that store alone. Avoid rerunning all jobs after any upload. A timeout may mean the store has already received the package.
- Chrome can have a draft or pending review. Inspect the dashboard before retrying. The workflow does not override existing reviews, change listing content or bypass review.
- Firefox receives the source with the version. Notes are saved separately just afterward. If the notes step fails, edit the existing version in AMO rather than submitting it again.
- For a rejection, updated disclosure, new agreement, or revoked credential, handle the store request before continuing. Use a higher version for changed packages.
- Approval and publication times are independent. No background polling job runs between requests.
