# Terraform for the production VMs. Applied by the pipeline on every green main (design P6);
# the one-time prerequisites come from bootstrap.sh.
terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
  # The pipeline identity has rights on rg-sharewise only, not on the subscription, so Terraform must not try to
  # register resource providers (Compute, Network and Storage are registered already).
  resource_provider_registrations = "none"
}
