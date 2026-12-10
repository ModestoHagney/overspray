---
name: lab
description: Put the current Overspray work on the test copy (_lab) - bump BUILD, run the tests, open a PR, wait for the Test check, merge it. Only the owner starts this by typing /lab.
disable-model-invocation: true
---

# /lab: current work onto _lab

The owner typed `/lab`, so they want this PR merged. That is the one standing exception to "never merge". It covers only the PR this run opens, and only after the go in step 4.

Say which step you're on as you go. If anything fails, stop, show the exact error and your theory, and wait.

## GitHub access

There is no `gh` in this container. Git goes through `origin` (`https://github.com/ModestoHagney/overspray.git`), which uses `$GH_TOKEN` through the repo's credential helper. The API is plain `curl` with the same token. Every call below uses this function; define it in each shell command that needs it:

```sh
api() { curl -sS --fail-with-body -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "https://api.github.com/repos/ModestoHagney/overspray${1:+/$1}" "${@:2}"; }
```

Before step 1, check that `$GH_TOKEN` is set and that `api "" | jq -r .full_name` prints `ModestoHagney/overspray`. If it doesn't, stop and say so: the token goes in the compose `.env` on the server, as `GH_TOKEN=`.

## Steps

1. **Branch.** If you're on `main`, create `claude/<short-topic>` and bring the work with you. Run `git fetch origin main` and rebase onto `origin/main`. On a conflict, stop and show it.
2. **Build number.** Read `BUILD` from `git show origin/main:version.js` and set the branch's `BUILD` to that number + 1. Leave `VERSION` and `CHANGELOG.md` alone; they only change in `/live`.
3. **Check.** Run `node --check` on every changed `.js` file, then `npm test`.
4. **Ask for the go.** Show:
   - the files changed (`git diff --stat origin/main`)
   - the commit message: a short plain-English title plus a few lines on why, ending with the attribution lines the session asks for
   - the PR title (same as the commit title) and the build number.

   Wait for a go. Answering a question or choosing an option is not a go.
5. **Push and open the PR.** Commit, then `git push -u origin <branch>`. Open the PR, with the commit's why plus a "Try on _lab" list as the body:
   ```sh
   jq -n --arg title "$TITLE" --arg body "$BODY" --arg head "$BRANCH" '{title:$title, body:$body, head:$head, base:"main"}' \
     | api pulls -X POST --data @- | jq '{number, html_url}'
   ```
6. **Wait for Test.** Poll about every 30 s, using Monitor or an until-loop, never a foreground sleep:
   ```sh
   api "actions/runs?head_sha=$(git rev-parse HEAD)&event=pull_request" | jq '.workflow_runs[] | select(.name=="Test") | {id, status, conclusion}'
   ```
   It can take a few seconds to appear. Done means `status` is `completed`. If `conclusion` isn't `success`, find the failed job (`api actions/runs/<id>/jobs`), show the last 50 lines of its log (`api actions/jobs/<job id>/logs -L | tail -50`), and stop. Never skip a test to get green.
7. **Merge.** Run `git fetch origin main`. If another PR took the same build number in the meantime, rebase, set `BUILD` to the new `main` + 1, push, and go back to step 6. Then:
   ```sh
   api pulls/<n>/merge -X PUT -d '{"merge_method":"merge"}' | jq '{merged, message}'
   ```
8. **Report.** Give the PR link and the build number. Say that _lab updates by itself in about a minute (`deploy.yml`) and shows the build under Help › About. Give a short "try this on _lab" list, and note Chrome on the PC if Live, Save to iRacing or the iRacing folder are touched.
