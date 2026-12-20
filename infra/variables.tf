variable "region" {
  description = "AWS region. eu-north-1 (Stockholm) is the only region the account's organization policy allows (checked 29.11.26)."
  type        = string
  default     = "eu-north-1"
}

variable "public_host" {
  description = "The public name of ShareWise. A DuckDNS entry set by hand to the Elastic IP from bootstrap.sh (design 2026-11-30-duckdns-name). Also in the Keycloak realm file and the GitHub variable PUBLIC_HOST."
  type        = string
  default     = "sharewisefavs.duckdns.org"
}

variable "app_instance_type" {
  description = "App VM: Caddy, frontend, Keycloak, RabbitMQ, the modulith and, after their moves, the five services. The account's AWS Free Plan launches only free-tier-eligible types (t3.medium was refused on 20.12.26); t3.small (2 GB plus 2 GB swap) is enough until the first service moves, then a 4 GB eligible type (c7i-flex.large) is the next step (design 2026-12-20-microservices-deployment, section 3)."
  type        = string
  default     = "t3.small"
}

variable "data_instance_type" {
  description = "Data VM: Postgres. 1 GB plus 2 GB swap."
  type        = string
  default     = "t3.micro"
}

variable "services_instance_type" {
  description = "Services VM: the five services moved out of the modulith and db-init. t3.small (2 GB plus 2 GB swap) is free-tier eligible, which the account's AWS Free Plan requires (design 2026-12-20-microservices-deployment, section 2)."
  type        = string
  default     = "t3.small"
}
