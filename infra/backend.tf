# The state lives in the bucket bootstrap.sh made. Its name contains the account id, so it is passed at init:
#   terraform init -backend-config=bucket=<TFSTATE_BUCKET>
# use_lockfile: Terraform locks with a file next to the state, so no DynamoDB table is needed.
terraform {
  backend "s3" {
    key          = "sharewise.tfstate"
    region       = "eu-north-1"
    use_lockfile = true
  }
}
