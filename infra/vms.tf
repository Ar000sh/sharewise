# The two VMs. The app VM keeps no data and may be replaced by any apply; the data VM holds the database and
# protects itself, because the pipeline applies without a human reading the plan (design P9, F5).

resource "azurerm_linux_virtual_machine" "app" {
  name                  = "vm-sharewise-app"
  location              = var.location
  resource_group_name   = data.azurerm_resource_group.main.name
  size                  = var.app_vm_size
  admin_username        = "azureuser"
  network_interface_ids = [azurerm_network_interface.app.id]

  admin_ssh_key {
    username   = "azureuser"
    public_key = tls_private_key.vm.public_key_openssh
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Standard_LRS"
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  custom_data = base64encode(templatefile("${path.module}/cloud-init-app.yaml.tftpl", {
    public_host             = azurerm_public_ip.app.fqdn
    db_host                 = local.data_private_ip
    db_password             = random_password.postgres.result
    keycloak_db_password    = random_password.keycloak_db.result
    keycloak_admin_password = random_password.keycloak_admin.result
  }))
}

resource "azurerm_linux_virtual_machine" "data" {
  name                  = "vm-sharewise-data"
  location              = var.location
  resource_group_name   = data.azurerm_resource_group.main.name
  size                  = var.data_vm_size
  admin_username        = "azureuser"
  network_interface_ids = [azurerm_network_interface.data.id]

  admin_ssh_key {
    username   = "azureuser"
    public_key = tls_private_key.vm.public_key_openssh
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Standard_LRS"
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  custom_data = base64encode(templatefile("${path.module}/cloud-init-data.yaml.tftpl", {
    postgres_password    = random_password.postgres.result
    keycloak_db_password = random_password.keycloak_db.result
  }))

  lifecycle {
    # A plan that would replace this VM (and lose the database) fails instead. Rebuilding it on purpose means
    # removing this line in a commit that a reviewer sees.
    prevent_destroy = true
    # cloud-init runs only at first boot anyway; a change to it must not replace the VM.
    ignore_changes = [custom_data]
  }
}
