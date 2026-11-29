# The state lives in the storage account bootstrap.sh created. Its name has a random suffix, so it is passed at init:
#   terraform init -backend-config=storage_account_name=<TFSTATE_ACCOUNT>
# Access is by Azure AD role, never by storage key (the account allows no keys).
terraform {
  backend "azurerm" {
    resource_group_name = "rg-sharewise-tfstate"
    container_name      = "tfstate"
    key                 = "sharewise.tfstate"
    use_azuread_auth    = true
  }
}
