-- Creates a dedicated database for Keycloak alongside the ShareWise app database
-- on initial Postgres volume bootstrap.
CREATE DATABASE keycloak OWNER sharewise;
