#!/usr/bin/env bash
# Empties the app's data after a module moved out: reset.sh <data|app>
# (design docs/specs/2026-12-20-microservices-deployment/design.md, section 4, "Data at a move: reset").
#
# Runs as root on a VM, sent by the workflow production-reset through SSM Run Command, the data VM first:
#   data: drops the modulith's database and every service database, even with open connections, and creates an empty
#         sharewise again. keycloak is never touched, so every login stays.
#   app:  db-init creates the service databases again, then every app container except caddy, keycloak and rabbitmq is
#         restarted, so Flyway creates the tables in the empty databases. The certificate (caddy-data) stays.
set -euo pipefail

role="${1:?usage: reset.sh <data|app>}"
app_databases="sharewise sharewise_account sharewise_group sharewise_expense sharewise_settlement sharewise_notification"

case "$role" in
	data)
		dir=/opt/sharewise/data
		compose=(docker compose --project-name sharewise --env-file /opt/sharewise/.env -f "$dir/compose.yml")
		for database in $app_databases; do
			"${compose[@]}" exec -T postgres psql -U sharewise -d postgres -v ON_ERROR_STOP=1 -q \
				-c "DROP DATABASE IF EXISTS $database WITH (FORCE)"
		done
		"${compose[@]}" exec -T postgres psql -U sharewise -d postgres -v ON_ERROR_STOP=1 -q \
			-c "CREATE DATABASE sharewise OWNER sharewise"
		echo "reset data: dropped $app_databases, created an empty sharewise; keycloak kept"
		;;
	app)
		dir=/opt/sharewise/app
		# The compose file names the images by IMAGE_TAG; the running modulith's tag is the one deployed last.
		image_tag="$(docker inspect --format '{{.Config.Image}}' sharewise-backend-1)"
		image_tag="${image_tag##*:}"
		compose=(docker compose --project-name sharewise --env-file /opt/sharewise/.env --env-file "$dir/services.env"
			-f "$dir/compose.yml")
		IMAGE_TAG="$image_tag" "${compose[@]}" run --rm db-init
		restart=()
		for service in $(IMAGE_TAG="$image_tag" "${compose[@]}" ps --services --status running); do
			case "$service" in
				caddy | keycloak | rabbitmq) ;;
				*) restart+=("$service") ;;
			esac
		done
		IMAGE_TAG="$image_tag" "${compose[@]}" restart "${restart[@]}"
		echo "reset app: service databases created again, restarted ${restart[*]}"
		;;
	*)
		echo "unknown role '$role', expected data or app" >&2
		exit 2
		;;
esac
