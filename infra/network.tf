# One network with one public subnet. All three VMs have a public address, but only the app VM accepts connections
# from the internet, and only on 80 and 443. The data and services VMs' addresses are for outbound traffic only
# (Docker, images, SSM): their security groups let in only the other VMs, each on its own ports (design P14,
# design 2026-12-20-microservices-deployment, section 3). No port 22 anywhere (P4).

resource "aws_vpc" "main" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_hostnames = true

  tags = {
    Name = "sharewise"
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
}

resource "aws_subnet" "main" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.20.1.0/24"
  availability_zone       = "${var.region}a"
  map_public_ip_on_launch = true

  tags = {
    Name = "sharewise"
  }
}

resource "aws_route_table" "main" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "main" {
  subnet_id      = aws_subnet.main.id
  route_table_id = aws_route_table.main.id
}

resource "aws_security_group" "app" {
  name        = "sharewise-app"
  description = "HTTP and HTTPS from anywhere; Caddy redirects HTTP to HTTPS"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  # The services VM reaches RabbitMQ here (Caddy, for the token issuer, through the HTTPS rule above). By its fixed
  # address, not its group: the services group names this VM's address the same way, and two groups that refer to
  # each other form a cycle.
  ingress {
    description = "RabbitMQ from the services VM"
    from_port   = 5672
    to_port     = 5672
    protocol    = "tcp"
    cidr_blocks = ["${local.services_private_ip}/32"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "data" {
  name        = "sharewise-data"
  description = "Postgres from the app VM only"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "Postgres from the app VM"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }

  # The group's description is left as it was: a new description replaces the group, and with it the data VM's rules.
  ingress {
    description     = "Postgres from the services VM"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.services.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# The services VM (design 2026-12-20-microservices-deployment, section 3): the gateway on the app VM reaches the
# services on their fixed ports, nothing else and nobody else.
resource "aws_security_group" "services" {
  name        = "sharewise-services"
  description = "The ports of the services from the app VM only"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "The services (account 8081 to notification 8085) from the gateway on the app VM"
    from_port   = 8081
    to_port     = 8085
    protocol    = "tcp"
    cidr_blocks = ["${local.app_private_ip}/32"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
