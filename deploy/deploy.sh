#!/usr/bin/env bash
# Starts one VM's containers at one commit: deploy.sh <data|app|services> <sha> [image-tag]
#
# Runs as root on the VM, sent by the pipeline through SSM Run Command (no SSH, design P4). It fetches this role's
# compose files from the public repository at <sha>, so they are versioned with the code (P11), and starts the images
# tagged <sha>, the ones CI tested and published. /opt/sharewise/.env (passwords, addresses) was written by cloud-init;
# on the services VM, services.env names the image tag of every service moved out of the modulith.
# [image-tag] is for a deploy by hand only: compose files of one commit with the images of another (the very first
# deploy, before deploy/ was on main, or a rollback to older images).
set -euo pipefail

role="${1:?usage: deploy.sh <data|app|services> <sha> [image-tag]}"
sha="${2:?usage: deploy.sh <data|app|services> <sha> [image-tag]}"
image_tag="${3:-$sha}"
case "$role" in
	data | app | services) ;;
	*) echo "unknown role '$role', expected data, app or services" >&2; exit 2 ;;
esac

# A new VM may still be installing Docker when the first deploy arrives (F3). The exit code is ignored on purpose:
# newer cloud-init versions return 2 for a finished run with warnings, and a missing Docker fails loudly below anyway.
cloud-init status --wait > /dev/null || true

raw="https://raw.githubusercontent.com/Ar000sh/sharewise/$sha"
dir="/opt/sharewise/$role"
mkdir -p "$dir"
fetch() { curl -fsSL --retry 3 "$raw/$1" -o "$dir/$2"; }

case "$role" in
	data)
		fetch deploy/data/compose.yml compose.yml
		fetch deploy/data/init-keycloak-db.sh init-keycloak-db.sh
		;;
	app)
		mkdir -p "$dir/keycloak"
		fetch deploy/app/compose.yml compose.yml
		fetch deploy/app/Caddyfile Caddyfile
		fetch docker/keycloak/sharewise-realm.json keycloak/sharewise-realm.json
		;;
	services)
		fetch deploy/services/compose.yml compose.yml
		fetch deploy/services/services.env services.env
		fetch docker/postgres/create-service-databases.sh create-service-databases.sh
		;;
esac

# services.env (services VM only): the image tag of every moved service.
env_files=(--env-file /opt/sharewise/.env)
[ "$role" = services ] && env_files+=(--env-file "$dir/services.env")

compose() { IMAGE_TAG="$image_tag" docker compose --project-name sharewise "${env_files[@]}" -f "$dir/compose.yml" "$@"; }
compose up -d --pull always --remove-orphans

# "up" succeeds as soon as a container has started. The page works without a moved service, so nothing else would
# notice one that keeps crashing: the deploy fails here instead. Every service publishes its port and answers there.
if [ "$role" = services ]; then
	for port in $(compose config | sed -n 's/^ *published: "\([0-9]*\)"$/\1/p'); do
		healthy=no
		for _ in $(seq 1 60); do
			if curl -fs -m 3 -o /dev/null "http://localhost:$port/actuator/health"; then healthy=yes; break; fi
			sleep 3
		done
		if [ "$healthy" = no ]; then
			echo "the service on port $port is not healthy after 3 minutes" >&2
			compose ps -a >&2
			compose logs --no-color --tail 40 >&2
			exit 1
		fi
	done
fi
echo "deployed $role at $sha (images $image_tag)"
