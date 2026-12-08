#!/bin/sh
# Vercel Ignored Build Step, run from apps/web. Exit 0 skips the deployment, 1 builds it.
# Skipped builds keep previews from piling up in Functions Storage.

# Production deployments always build.
[ "$VERCEL_ENV" = "production" ] && exit 1

case "$VERCEL_GIT_COMMIT_REF" in
  dependabot/*) echo "Skipping a Dependabot preview."; exit 0 ;;
esac

# First deployment of a branch, or the last deployed commit is outside the shallow clone: build.
[ -n "$VERCEL_GIT_PREVIOUS_SHA" ] || exit 1
git cat-file -e "$VERCEL_GIT_PREVIOUS_SHA^{commit}" 2>/dev/null || exit 1

# Build only when something the web app is built from changed.
if git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . ../../packages/db ../../package.json ../../package-lock.json; then
  echo "No web changes since $VERCEL_GIT_PREVIOUS_SHA: skipping."
  exit 0
fi
exit 1
