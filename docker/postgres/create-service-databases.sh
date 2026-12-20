#!/bin/sh
# Local development only: one database and one user per service (database per service,
# docs/specs/2026-12-20-microservices-deployment/design.md, section 4), user and password both sharewise_<service>.
# Postgres runs it on a fresh volume (docker-entrypoint-initdb.d). On an existing volume run it once by hand:
#   docker compose exec db sh /docker-entrypoint-initdb.d/create-service-databases.sh
# It creates only what is missing, so running it twice changes nothing.
set -eu

for service in account group expense settlement notification; do
	name="sharewise_$service"
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
		DO \$\$ BEGIN
			IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$name') THEN
				CREATE ROLE $name LOGIN PASSWORD '$name';
			END IF;
		END \$\$;
	SQL
	if ! psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -tAc "SELECT 1 FROM pg_database WHERE datname = '$name'" | grep -q 1; then
		psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE DATABASE $name OWNER $name"
		psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "REVOKE CONNECT ON DATABASE $name FROM PUBLIC"
	fi
done
