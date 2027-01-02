#!/usr/bin/env bash
# Empties the app's data after a module moved out: reset.sh <data|services|app>
# (design docs/specs/2026-12-20-microservices-deployment/design.md, section 4, "Data at a move: reset").
#
# Runs as root on a VM, sent by the workflow production-reset through SSM Run Command, in this order:
#   data:     drops the modulith's database and every service database, even with open connections, and creates an
#             empty sharewise again. keycloak is never touched, so every login stays.
#   services: db-init creates the service databases again, then every running service restarts, so Flyway creates
#             its tables in the empty database.
#   app:      the modulith restarts for the same reason. While it is stopped its queues are deleted: RabbitMQ keeps a
#             binding after the code that declared it is gone, so a moved service's messages would still be copied to
#             the modulith (design docs/specs/2027-01-01-move-group/design.md, section 6). At its start the modulith
#             declares them again with its current bindings. Caddy (the certificate), Keycloak and RabbitMQ keep running.
set -euo pipefail

role="${1:?usage: reset.sh <data|services|app>}"
# The same five services as docker/postgres/create-service-databases.sh and infra/secrets.tf.
app_databases="sharewise sharewise_account sharewise_group sharewise_expense sharewise_settlement sharewise_notification"

case "$role" in
	data)
		compose=(docker compose --project-name sharewise --env-file /opt/sharewise/.env -f /opt/sharewise/data/compose.yml)
		for database in $app_databases; do
			"${compose[@]}" exec -T postgres psql -U sharewise -d postgres -v ON_ERROR_STOP=1 -q \
				-c "DROP DATABASE IF EXISTS $database WITH (FORCE)"
		done
		"${compose[@]}" exec -T postgres psql -U sharewise -d postgres -v ON_ERROR_STOP=1 -q \
			-c "CREATE DATABASE sharewise OWNER sharewise"
		echo "reset data: dropped $app_databases, created an empty sharewise; keycloak kept"
		;;
	services)
		dir=/opt/sharewise/services
		compose=(docker compose --project-name sharewise --env-file /opt/sharewise/.env --env-file "$dir/services.env"
			-f "$dir/compose.yml")
		"${compose[@]}" run --rm db-init
		running="$("${compose[@]}" ps --services --status running)"
		if [ -n "$running" ]; then
			# --no-deps: restart only the services themselves, not db-init again.
			# shellcheck disable=SC2086 # one name per word
			"${compose[@]}" restart --no-deps $running
		fi
		echo "reset services: service databases created again, restarted: ${running:-none}"
		;;
	app)
		# The compose file names the images by IMAGE_TAG; the running modulith's tag is the one deployed last.
		image_tag="$(docker inspect --format '{{.Config.Image}}' sharewise-backend-1)"
		export IMAGE_TAG="${image_tag##*:}"
		compose=(docker compose --project-name sharewise --env-file /opt/sharewise/.env -f /opt/sharewise/app/compose.yml)
		existing="$("${compose[@]}" exec -T rabbitmq rabbitmqctl list_queues --quiet --no-table-headers name)"
		"${compose[@]}" stop backend
		# Whatever happens to the queues, the modulith comes back.
		trap '"${compose[@]}" start backend' EXIT
		for queue in modulith.events modulith.events.dlq modulith.commands modulith.commands.dlq; do
			if grep -qx "$queue" <<< "$existing"; then
				"${compose[@]}" exec -T rabbitmq rabbitmqctl delete_queue "$queue"
			fi
		done
		echo "reset app: deleted the modulith's queues, restarting the modulith"
		;;
	*)
		echo "unknown role '$role', expected data, services or app" >&2
		exit 2
		;;
esac
