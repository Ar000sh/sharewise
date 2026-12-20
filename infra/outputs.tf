output "public_url" {
  description = "Where ShareWise answers."
  value       = "https://${local.public_host}"
}

output "app_instance_id" {
  value = aws_instance.app.id
}

output "data_instance_id" {
  value = aws_instance.data.id
}

output "services_instance_id" {
  value = aws_instance.services.id
}
