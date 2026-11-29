#!/usr/bin/env bash
# One-time setup, run by hand after `az login`: bash infra/bootstrap.sh
#
# Creates what Terraform and the pipeline need before Terraform can run at all (design P8):
#   - rg-sharewise-tfstate with a storage account for the Terraform state,
#   - rg-sharewise, empty (Terraform fills it),
#   - the identity id-sharewise-ci that GitHub Actions logs in as (OIDC, no password), allowed to change
#     rg-sharewise and the state, nothing else.
# The identity lives outside Terraform on purpose: the pipeline never manages its own permissions, so it needs no
# right to hand out roles. A student tenant refuses app registrations, hence a managed identity (lifeMg finding).
# Safe to run again: every step reuses what exists.
set -euo pipefail

location=polandcentral
repo=Ar000sh/sharewise
state_rg=rg-sharewise-tfstate
app_rg=rg-sharewise
identity=id-sharewise-ci

az group create --name "$state_rg" --location "$location" --output none
az group create --name "$app_rg" --location "$location" --output none

account=$(az storage account list --resource-group "$state_rg" --query "[0].name" --output tsv)
if [ -z "$account" ]; then
	account="stsharewisetf$(tr -dc 'a-z0-9' < /dev/urandom | head -c 5)"
	az storage account create --name "$account" --resource-group "$state_rg" --location "$location" \
		--sku Standard_LRS --min-tls-version TLS1_2 --allow-blob-public-access false --allow-shared-key-access false \
		--output none
fi
account_id=$(az storage account show --name "$account" --resource-group "$state_rg" --query id --output tsv)

# The state is reached with Azure AD roles only (no storage keys), also from this laptop.
me=$(az ad signed-in-user show --query id --output tsv)
az role assignment create --assignee-object-id "$me" --assignee-principal-type User \
	--role "Storage Blob Data Contributor" --scope "$account_id" --output none

# A new role takes a minute or two to apply.
for attempt in $(seq 1 20); do
	if az storage container create --name tfstate --account-name "$account" --auth-mode login --output none 2> /dev/null; then
		break
	fi
	[ "$attempt" = 20 ] && { echo "could not create the tfstate container" >&2; exit 1; }
	echo "waiting for the storage role ($attempt/20)..."
	sleep 15
done

az identity create --name "$identity" --resource-group "$state_rg" --location "$location" --output none
principal=$(az identity show --name "$identity" --resource-group "$state_rg" --query principalId --output tsv)
client=$(az identity show --name "$identity" --resource-group "$state_rg" --query clientId --output tsv)

if ! az identity federated-credential show --name github-main --identity-name "$identity" \
	--resource-group "$state_rg" --output none 2> /dev/null; then
	az identity federated-credential create --name github-main --identity-name "$identity" \
		--resource-group "$state_rg" --issuer https://token.actions.githubusercontent.com \
		--subject "repo:$repo:ref:refs/heads/main" --audiences api://AzureADTokenExchange --output none
fi

app_rg_id=$(az group show --name "$app_rg" --query id --output tsv)
az role assignment create --assignee-object-id "$principal" --assignee-principal-type ServicePrincipal \
	--role Contributor --scope "$app_rg_id" --output none
az role assignment create --assignee-object-id "$principal" --assignee-principal-type ServicePrincipal \
	--role "Storage Blob Data Contributor" --scope "$account_id" --output none

echo
echo "Done. GitHub repository variables (ids, not secrets):"
echo "AZURE_CLIENT_ID=$client"
echo "AZURE_TENANT_ID=$(az account show --query tenantId --output tsv)"
echo "AZURE_SUBSCRIPTION_ID=$(az account show --query id --output tsv)"
echo "TFSTATE_ACCOUNT=$account"
