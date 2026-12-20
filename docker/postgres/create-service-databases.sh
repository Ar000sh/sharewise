#!/bin/sh
# One database and one user per service (database per service,
# docs/specs/2026-12-20-microservices-deployment/design.md, section 4). The same script runs in three places:
#   - locally and in CI: Postgres runs it on a fresh volume (docker-entrypoint-initdb.d), as POSTGRES_USER;
#     on an existing local volume run it once by hand (RUNNING.md, "Service databases");
#   - in production: the one-shot container db-init on the services VM runs it on every deploy against the data VM,
#     with PGHOST, PGUSER, PGPASSWORD and PGDATABASE set (deploy/services/compose.yml).
# Each user's password is SHAREWISE_<SERVICE>_DB_PASSWORD, or sharewise_<service> where none is set (local only).
# Every run creates what is missing and sets every password again, so a changed password is repaired by the next
# deploy; running it twice changes nothing else.
set -eu

if [ -z "${PGHOST:-}" ]; then
	export PGUSER="${POSTGRES_USER:?POSTGRES_USER or PGHOST must be set}"
	export PGDATABASE="${POSTGRES_DB:-$POSTGRES_USER}"
fi

for service in account group expense settlement notification; do
	name="sharewise_$service"
	variable="SHAREWISE_$(echo "$service" | tr '[:lower:]' '[:upper:]')_DB_PASSWORD"
	password="$(eval "printf '%s' \"\${$variable:-$name}\"")"
	# Passwords are alphanumeric (infra/secrets.tf, special = false), so they need no escaping in the SQL literal.
	psql -v ON_ERROR_STOP=1 -q <<-SQL
		DO \$\$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$name') THEN
				CREATE ROLE $name LOGIN;
			END IF;
		END \$\$;
		ALTER ROLE $name PASSWORD '$password';
	SQL
	if ! psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$name'" | grep -q 1; then
		psql -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE $name OWNER $name"
		psql -v ON_ERROR_STOP=1 -q -c "REVOKE CONNECT ON DATABASE $name FROM PUBLIC"
		echo "created database $name"
	fi
done
echo "service databases ready"
