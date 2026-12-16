# Git instructions

- Remote: https://github.com/AviMiler/sdlc-workflow-manager (public).
- Integration branch: `main`. Pushing to `origin main` is pre-authorized by the owner.
- Branches: work only on `develop` (merge to `main` when done). Open extra branches only when running many tasks in parallel; merge each one as soon as its task ends, then delete it (local and `origin`) immediately. The only long-lived branches are `main` and `develop`.
- Stage only files the task touched; never commit runtime data folders (config/, versions/, archive/, templates/).
- Commit message: short summary line, blank line, details.
- maxParallelFeatures: 3 (parallel feature sessions allowed).
