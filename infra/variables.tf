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
  description = "App VM: Caddy, frontend, Keycloak, RabbitMQ, the modulith and the five services. t3.medium has 4 GB (plus 2 GB swap) for about 3.2 GB of containers (design 2026-12-20-microservices-deployment, section 3)."
  type        = string
  default     = "t3.medium"
}

variable "data_instance_type" {
  description = "Data VM: Postgres. 1 GB plus 2 GB swap."
  type        = string
  default     = "t3.micro"
}
