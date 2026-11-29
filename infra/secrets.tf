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
