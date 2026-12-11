---
name: live
description: Put what's been tested on _lab live - new VERSION and CHANGELOG.md section, PR merged, then the Deploy workflow run. Only the owner starts this by typing /live.
disable-model-invocation: true
---

# /live: _lab onto the live site

The owner typed `/live`, so they have tested _lab and want it live. That covers merging the release PR this run opens and running the Deploy workflow, both after the go in step 3. It covers nothing else.

Say which step you're on as you go. If anything fails, stop, show the exact error and your theory, and wait.

## GitHub access

The same as `/lab`: git through `origin` with `$GH_TOKEN`, and the API through this function, defined in each shell command that needs it:

```sh
api() { curl -sS --fail-with-body -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "https://api.github.com/repos/ModestoHagney/overspray${1:+/$1}" "${@:2}"; }
```

Before step 1, check that `api "" | jq -r .full_name` prints `ModestoHagney/overspray`. If it doesn't, stop: `GH_TOKEN` is missing from the compose `.env` on the server, or has expired.

## Steps

1. **What's going live.** Run `git fetch origin main --tags`. The last release is the newest `v*` tag (`git tag --sort=-v:refname | head -1`). List the PRs merged since then: `git log --first-parent --merges <tag>..origin/main`, then each PR's title and body from `api pulls/<n>`. If there are none, say so and stop.
2. **Draft.**
   - `VERSION` in `version.js`: last number +1 for fixes only, middle +1 for any new feature (last back to 0). The first number changes only if the owner says Overspray is out of beta.
   - A new section at the top of `CHANGELOG.md`, in the same form as the ones below it: `## vX.Y.Z (D Mon YYYY)`, then `### New` and/or `### Fixed`. Write one line per change a user would notice, in plain English with the app's own menu names. Leave out internal-only changes. Help › What's new shows this file, so write it for users.
   - `BUILD` = `BUILD` on `origin/main` + 1, as in every PR.
3. **Ask for the go.** Show the new version, the full changelog section, and the PRs it covers. Wait for a go; edits to the notes come first. Answering a question or choosing an option is not a go.
4. **Release PR.** On a `claude/release-vX.Y.Z` branch, change only `version.js` and `CHANGELOG.md`. Run `npm test`, then commit with the title `vX.Y.Z: version and change notes for builds A to B`, ending with the attribution lines the session asks for. Push, open the PR, wait for Test and merge, exactly as `/lab` steps 4 to 6 do.
5. **Run Deploy.**
   ```sh
   api actions/workflows/deploy.yml/dispatches -X POST -d '{"ref":"main"}'
   ```
   An empty reply means it was accepted. Find the run it started, which is the newest one created after the call:
   ```sh
   api "actions/workflows/deploy.yml/runs?event=workflow_dispatch&per_page=1" | jq '.workflow_runs[0] | {id, status, conclusion, created_at, html_url}'
   ```
   Poll until `status` is `completed`, using Monitor or an until-loop, never a foreground sleep. If `conclusion` isn't `success`, show the last 50 lines of the failed job's log (as in `/lab` step 5) and stop.
6. **Confirm.** Check that the tag exists: `api git/ref/tags/vX.Y.Z | jq -r .ref`. Report the version, the tag and the live address, tools.niftyfi.sh/overspray. Say that open tabs get the Update now button, and that if an old version still shows, the fix is to close every Overspray tab and press Ctrl+Shift+R.
