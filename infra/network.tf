# One network, two VMs. Only the app VM has a public address, and only ports 80 and 443 are open on it: there is no
# SSH rule, because deploys go through `az vm run-command` (design P4).

# Created by bootstrap.sh, so the pipeline identity can be given rights on it before Terraform runs.
data "azurerm_resource_group" "main" {
  name = "rg-sharewise"
}

resource "azurerm_virtual_network" "main" {
  name                = "vnet-sharewise"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name
  address_space       = ["10.20.0.0/16"]
}

resource "azurerm_subnet" "main" {
  name                 = "snet-sharewise"
  resource_group_name  = data.azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.20.1.0/24"]
  # The data VM has no public IP but must download Docker and the Postgres image. A NAT gateway would cost about
  # $30 a month; default outbound access is free (F7).
  default_outbound_access_enabled = true
}

resource "azurerm_public_ip" "app" {
  name                = "pip-sharewise-app"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name
  allocation_method   = "Static"
  sku                 = "Standard"
  domain_name_label   = var.dns_label
}

resource "azurerm_network_security_group" "app" {
  name                = "nsg-sharewise-app"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name

  security_rule {
    name                       = "AllowHttpAndHttpsFromInternet"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_ranges    = ["80", "443"]
    source_address_prefix      = "Internet"
    destination_address_prefix = "*"
  }
}

resource "azurerm_network_security_group" "data" {
  name                = "nsg-sharewise-data"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name

  security_rule {
    name                       = "AllowPostgresFromSubnet"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_range     = "5432"
    source_address_prefix      = "10.20.1.0/24"
    destination_address_prefix = "*"
  }
}

resource "azurerm_network_interface" "app" {
  name                = "nic-sharewise-app"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name

  ip_configuration {
    name                          = "internal"
    subnet_id                     = azurerm_subnet.main.id
    private_ip_address_allocation = "Static"
    private_ip_address            = "10.20.1.4"
    public_ip_address_id          = azurerm_public_ip.app.id
  }
}

resource "azurerm_network_interface" "data" {
  name                = "nic-sharewise-data"
  location            = var.location
  resource_group_name = data.azurerm_resource_group.main.name

  ip_configuration {
    name                          = "internal"
    subnet_id                     = azurerm_subnet.main.id
    private_ip_address_allocation = "Static"
    private_ip_address            = local.data_private_ip
  }
}

resource "azurerm_network_interface_security_group_association" "app" {
  network_interface_id      = azurerm_network_interface.app.id
  network_security_group_id = azurerm_network_security_group.app.id
}

resource "azurerm_network_interface_security_group_association" "data" {
  network_interface_id      = azurerm_network_interface.data.id
  network_security_group_id = azurerm_network_security_group.data.id
}

locals {
  data_private_ip = "10.20.1.5"
}
