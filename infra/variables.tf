variable "subscription_id" {
  description = "The Azure subscription (Azure for Students)."
  type        = string
}

variable "location" {
  description = "Azure region. polandcentral: allowed by the subscription's region policy and the only allowed region besides norwayeast where the B-series sizes below are available (checked 29.11.26)."
  type        = string
  default     = "polandcentral"
}

variable "app_vm_size" {
  description = "App VM: Caddy, frontend, backend, Keycloak. 2 cores, 4 GB."
  type        = string
  default     = "Standard_B2ls_v2"
}

variable "data_vm_size" {
  description = "Data VM: Postgres. 2 cores, 1 GB (plus 2 GB swap from cloud-init)."
  type        = string
  default     = "Standard_B2ts_v2"
}

variable "dns_label" {
  description = "Gives the public address <dns_label>.<location>.cloudapp.azure.com. Also in the Keycloak realm file."
  type        = string
  default     = "sharewise-demo"
}
