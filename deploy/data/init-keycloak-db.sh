#!/usr/bin/env bash
# Creates Keycloak's own database next to the app's, so users and the realm live on the data VM and survive a
# rebuild of the app VM (design: what keeps data goes on the data VM). Postgres runs this once, on an empty volume.
# The password is alphanumeric (Terraform random_password without special characters), so it needs no quoting.
# The Postgres entrypoint sources this file (it arrives without the executable bit), so it sets no shell options of its
# own; ON_ERROR_STOP makes a failed statement fail the first start.

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
	CREATE ROLE keycloak LOGIN PASSWORD '$KEYCLOAK_DB_PASSWORD';
	CREATE DATABASE keycloak OWNER keycloak;
EOSQL
