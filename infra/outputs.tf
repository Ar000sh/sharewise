output "public_url" {
  description = "Where ShareWise answers."
  value       = "https://${azurerm_public_ip.app.fqdn}"
}

output "resource_group" {
  value = data.azurerm_resource_group.main.name
}

output "app_vm_name" {
  value = azurerm_linux_virtual_machine.app.name
}

output "data_vm_name" {
  value = azurerm_linux_virtual_machine.data.name
}
