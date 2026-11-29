# Terraform for the production VMs on AWS. Applied by the pipeline on every green main (design P6); the one-time
# prerequisites (state bucket, Elastic IP, every IAM object) come from bootstrap.sh.
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project = "sharewise"
    }
  }
}
