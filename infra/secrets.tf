# Every password is made here and written onto the VMs by cloud-init, so none exists in the repository or in GitHub
# (design P10). They live only in the Terraform state, which is reachable with Azure AD roles only.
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

# Azure requires an SSH key for a Linux VM. This one is never used: no port 22 is open anywhere.
resource "tls_private_key" "vm" {
  algorithm = "RSA"
  rsa_bits  = 4096
}
