#!/usr/bin/env bash
# Writes newest=yes to $GITHUB_OUTPUT when this run's commit is still the head of main, else newest=no.
# Used by the infra and the deploy job: when two merges come close together, an older run must neither apply its older
# Terraform nor deploy its older images after the newer run did (design F4). The newer run does both itself.
set -euo pipefail

head=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)
if [ "$head" = "$GITHUB_SHA" ]; then
	echo "newest=yes" >> "$GITHUB_OUTPUT"
else
	echo "::notice::main is at $head now; its own run applies and deploys it."
	echo "newest=no" >> "$GITHUB_OUTPUT"
fi
