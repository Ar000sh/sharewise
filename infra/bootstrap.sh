#!/usr/bin/env bash
# One-time setup, run by hand after `aws login`: bash infra/bootstrap.sh
#
# Makes what Terraform and the pipeline need before Terraform can run, or what must never change (design P8, P12):
#   - the S3 bucket for the Terraform state,
#   - the Elastic IP of the app VM: the public name (a DNS entry set by hand, see variables.tf public_host) points at
#     it, so it must survive any Terraform run,
#   - GitHub's OIDC provider and the role sharewise-ci the pipeline assumes (no password; only main of this repo),
#   - the role sharewise-vm with its instance profile, which lets SSM Run Command reach the VMs (no SSH, P4).
# Every IAM object lives here and not in Terraform: the pipeline never manages permissions, so it cannot widen its own.
# Safe to run again: every step reuses what exists.
set -euo pipefail
cd "$(dirname "$0")"

region=eu-north-1
export AWS_REGION=$region
account=$(aws sts get-caller-identity --query Account --output text)
bucket="sharewise-tfstate-$account"

# Terraform state: versioned (an overwritten state can be restored), never public.
if ! aws s3api head-bucket --bucket "$bucket" 2> /dev/null; then
	aws s3api create-bucket --bucket "$bucket" --create-bucket-configuration "LocationConstraint=$region" > /dev/null
fi
aws s3api put-bucket-versioning --bucket "$bucket" --versioning-configuration Status=Enabled
aws s3api put-public-access-block --bucket "$bucket" --public-access-block-configuration \
	BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

# The app VM's fixed address.
ip=$(aws ec2 describe-addresses --filters Name=tag:Name,Values=sharewise-app --query "Addresses[0].PublicIp" --output text)
if [ "$ip" = None ] || [ -z "$ip" ]; then
	ip=$(aws ec2 allocate-address --domain vpc \
		--tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=sharewise-app},{Key=Project,Value=sharewise}]" \
		--query PublicIp --output text)
fi

# GitHub's identity provider. AWS checks GitHub's certificate itself, so no thumbprint is needed.
provider_arn="arn:aws:iam::$account:oidc-provider/token.actions.githubusercontent.com"
if ! aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$provider_arn" > /dev/null 2>&1; then
	aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
		--client-id-list sts.amazonaws.com > /dev/null
fi

fill() { sed -e "s/__ACCOUNT__/$account/g" -e "s/__BUCKET__/$bucket/g" "$1"; }

# The pipeline's role.
if ! aws iam get-role --role-name sharewise-ci > /dev/null 2>&1; then
	aws iam create-role --role-name sharewise-ci --assume-role-policy-document "$(fill iam/ci-trust.json)" > /dev/null
else
	aws iam update-assume-role-policy --role-name sharewise-ci --policy-document "$(fill iam/ci-trust.json)"
fi
aws iam put-role-policy --role-name sharewise-ci --policy-name sharewise-ci --policy-document "$(fill iam/ci-permissions.json)"

# The VMs' role: only what SSM needs to reach them.
if ! aws iam get-role --role-name sharewise-vm > /dev/null 2>&1; then
	aws iam create-role --role-name sharewise-vm --assume-role-policy-document "$(fill iam/vm-trust.json)" > /dev/null
fi
aws iam attach-role-policy --role-name sharewise-vm --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
if ! aws iam get-instance-profile --instance-profile-name sharewise-vm > /dev/null 2>&1; then
	aws iam create-instance-profile --instance-profile-name sharewise-vm > /dev/null
	aws iam add-role-to-instance-profile --instance-profile-name sharewise-vm --role-name sharewise-vm
fi

echo
echo "Done. GitHub repository variables (names and ids, not secrets):"
echo "AWS_ROLE_ARN=arn:aws:iam::$account:role/sharewise-ci"
echo "AWS_REGION=$region"
echo "TFSTATE_BUCKET=$bucket"
echo "PUBLIC_HOST=<the DNS name you point at $ip>   (without one: ${ip//./-}.sslip.io works at once)"
