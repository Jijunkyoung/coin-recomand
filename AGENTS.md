# Release workflow

For dashboard changes requested by the project owner, verify the change and open or update its pull request. After the relevant checks pass and the PR is mergeable, merge it into `main` without waiting for a separate merge or deploy request.

Merging into `main` triggers the existing **Analyze, email and deploy** workflow. Monitor the run for the merge commit and verify that the requested change is served by the production site before reporting completion.

If the owner asks to preview or review a specific change before release, keep that PR open until the owner approves the release. If checks fail, address in-scope failures before merging. This workflow applies to the owner's requested dashboard changes.
