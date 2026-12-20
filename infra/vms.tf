# The three VMs. The app and services VMs keep no data and may be replaced by any apply; the data VM holds the
# database and protects itself, because the pipeline applies without a human reading the plan (design P9, F5).
# All get the instance profile sharewise-vm (from bootstrap.sh), which lets SSM Run Command reach them.
# The account's AWS Free Plan launches only free-tier-eligible instance types: check before changing one (20.12.26).

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }
}

# Made by bootstrap.sh so that its address never changes (P12): the DNS entry of var.public_host points at it.
data "aws_eip" "app" {
  filter {
    name   = "tag:Name"
    values = ["sharewise-app"]
  }
}

locals {
  public_host         = var.public_host
  app_private_ip      = "10.20.1.4"
  data_private_ip     = "10.20.1.5"
  services_private_ip = "10.20.1.6"
}

resource "aws_instance" "app" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.app_instance_type
  subnet_id              = aws_subnet.main.id
  private_ip             = local.app_private_ip
  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile   = "sharewise-vm"

  user_data = templatefile("${path.module}/cloud-init-app.yaml.tftpl", {
    public_host             = local.public_host
    db_host                 = local.data_private_ip
    db_password             = random_password.postgres.result
    keycloak_db_password    = random_password.keycloak_db.result
    keycloak_admin_password = random_password.keycloak_admin.result
    service_db_passwords    = { for service, password in random_password.service_db : service => password.result }
    rabbitmq_password       = random_password.rabbitmq.result
  })
  # cloud-init runs only at first boot, so a changed one needs a new VM; harmless for the app VM.
  user_data_replace_on_change = true

  root_block_device {
    volume_size = 20
    volume_type = "gp3"
  }

  metadata_options {
    http_tokens = "required"
  }

  tags = {
    Name = "sharewise-app"
  }

  lifecycle {
    # Canonical publishes a new image every few weeks; that alone must not replace the VM (and its certificate, F10).
    ignore_changes = [ami]
  }
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = data.aws_eip.app.id
}

resource "aws_instance" "data" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.data_instance_type
  subnet_id              = aws_subnet.main.id
  private_ip             = local.data_private_ip
  vpc_security_group_ids = [aws_security_group.data.id]
  iam_instance_profile   = "sharewise-vm"

  user_data = templatefile("${path.module}/cloud-init-data.yaml.tftpl", {
    postgres_password    = random_password.postgres.result
    keycloak_db_password = random_password.keycloak_db.result
  })

  root_block_device {
    volume_size = 20
    volume_type = "gp3"
  }

  metadata_options {
    http_tokens = "required"
  }

  tags = {
    Name = "sharewise-data"
  }

  lifecycle {
    # A plan that would replace this VM (and lose the database) fails instead. Rebuilding it on purpose means
    # removing this line in a commit that a reviewer sees.
    prevent_destroy = true
    # Neither a changed cloud-init (it ran at first boot) nor a newer Ubuntu image may touch the running VM.
    ignore_changes = [user_data, ami]
  }
}

# The five services and db-init (design 2026-12-20-microservices-deployment, section 3). Keeps no data, so like the app
# VM it may be replaced by any apply; its cloud-init holds the service passwords, which only it uses.
resource "aws_instance" "services" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.services_instance_type
  subnet_id              = aws_subnet.main.id
  private_ip             = local.services_private_ip
  vpc_security_group_ids = [aws_security_group.services.id]
  iam_instance_profile   = "sharewise-vm"

  user_data = templatefile("${path.module}/cloud-init-services.yaml.tftpl", {
    public_host          = local.public_host
    app_host             = local.app_private_ip
    db_host              = local.data_private_ip
    db_password          = random_password.postgres.result
    rabbitmq_password    = random_password.rabbitmq.result
    service_db_passwords = { for service, password in random_password.service_db : service => password.result }
  })
  user_data_replace_on_change = true

  root_block_device {
    volume_size = 20
    volume_type = "gp3"
  }

  metadata_options {
    http_tokens = "required"
  }

  tags = {
    Name = "sharewise-services"
  }

  lifecycle {
    ignore_changes = [ami]
  }
}
