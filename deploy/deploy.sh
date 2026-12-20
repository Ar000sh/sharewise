#!/usr/bin/env bash
# Starts one VM's containers at one commit: deploy.sh <app|data> <sha> [image-tag]
#
# Runs as root on the VM, sent by the pipeline through SSM Run Command (no SSH, design P4). It fetches this role's
# compose files from the public repository at <sha>, so they are versioned with the code (P11), and starts the images
# tagged <sha>, the ones CI tested and published. /opt/sharewise/.env (passwords, addresses) was written by cloud-init;
# on the app VM, services.env names the image tag of every service moved out of the modulith.
# [image-tag] is for a deploy by hand only: compose files of one commit with the images of another (the very first
# deploy, before deploy/ was on main, or a rollback to older images).
set -euo pipefail

role="${1:?usage: deploy.sh <app|data> <sha> [image-tag]}"
sha="${2:?usage: deploy.sh <app|data> <sha> [image-tag]}"
image_tag="${3:-$sha}"
case "$role" in
	app | data) ;;
	*) echo "unknown role '$role', expected app or data" >&2; exit 2 ;;
esac

# A new VM may still be installing Docker when the first deploy arrives (F3). The exit code is ignored on purpose:
# newer cloud-init versions return 2 for a finished run with warnings, and a missing Docker fails loudly below anyway.
cloud-init status --wait > /dev/null || true

raw="https://raw.githubusercontent.com/Ar000sh/sharewise/$sha"
dir="/opt/sharewise/$role"
mkdir -p "$dir"
fetch() { curl -fsSL --retry 3 "$raw/$1" -o "$dir/$2"; }

if [ "$role" = data ]; then
	fetch deploy/data/compose.yml compose.yml
	fetch deploy/data/init-keycloak-db.sh init-keycloak-db.sh
else
	mkdir -p "$dir/keycloak"
	fetch deploy/app/compose.yml compose.yml
	fetch deploy/app/Caddyfile Caddyfile
	fetch deploy/app/services.env services.env
	fetch docker/postgres/create-service-databases.sh create-service-databases.sh
	fetch docker/keycloak/sharewise-realm.json keycloak/sharewise-realm.json
fi

# services.env (app VM only): the image tag of every moved service; the data VM has none.
env_files=(--env-file /opt/sharewise/.env)
[ -f "$dir/services.env" ] && env_files+=(--env-file "$dir/services.env")

IMAGE_TAG="$image_tag" docker compose --project-name sharewise "${env_files[@]}" -f "$dir/compose.yml" \
	up -d --pull always --remove-orphans
echo "deployed $role at $sha (images $image_tag)"
