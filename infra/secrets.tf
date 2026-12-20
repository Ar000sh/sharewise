# Every password is made here and written onto the VMs by cloud-init, so none exists in the repository or in GitHub
# (design P10). They live only in the Terraform state, in a bucket that is never public.
# Alphanumeric, so they need no quoting in .env, JDBC settings or SQL.
resource "random_password" "postgres" {
  length  = 32
  special = false
}

resource "random_password" "keycloak_db" {
  length  = 32
  special = false
}

resource "random_password" "keycloak_admin" {
  length  = 32
  special = false
}

# One database user per service (database per service). The list is fixed and made at once, so moving a module out
# never touches infra/ (design docs/specs/2026-12-20-microservices-deployment, section 4).
resource "random_password" "service_db" {
  for_each = toset(["account", "group", "expense", "settlement", "notification"])
  length   = 32
  special  = false
}

# The RabbitMQ user of all services and the modulith (same design, section 5).
resource "random_password" "rabbitmq" {
  length  = 32
  special = false
}
