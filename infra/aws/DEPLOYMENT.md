# Kinodoc — AWS Free-Tier Deployment Guide

This guide packages Kinodoc for AWS Free Tier while preserving SRS security, privacy, and storage boundaries (`NFR-009`, `NFR-010`, `SRS §6.5`).

## Target Free-Tier Architecture

1. **PostgreSQL (`Amazon RDS`)**:
   - Engine: PostgreSQL 16
   - Instance: `db.t3.micro` or `db.t4g.micro` (Free Tier eligible, 20 GB gp2 storage)
   - Security Group: Allow port `5432` **only** from the backend EC2/App Runner security group.
   - Connection string:
     `DATABASE_URL=postgresql+asyncpg://<user>:<password>@<rds-endpoint>:5432/kinodoc`

2. **Private Document Vault (`Amazon S3`)**:
   - Create a dedicated S3 bucket (e.g., `kinodoc-vault-<account>`).
   - Enable **Block All Public Access** and **Default Server-Side Encryption (SSE-S3 / AES256)**.
   - Set backend environment variables:
     ```env
     STORAGE_BACKEND=s3
     AWS_S3_BUCKET=kinodoc-vault-<account>
     AWS_REGION=ap-south-1
     ```
   - Attach an EC2 IAM Instance Profile granting `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject` scoped strictly to `arn:aws:s3:::kinodoc-vault-<account>/vault/*`.

3. **Backend API + n8n (`Amazon EC2 t2.micro / t3.micro`)**:
   - Install Docker and Docker Compose on Amazon Linux 2023 / Ubuntu 24.04.
   - Copy `backend/Dockerfile`, `docker-compose.yml`, and production `.env` (never commit `.env`).
   - Run migrations & initial seed once:
     ```bash
     docker compose --profile app up -d backend n8n
     ```
   - Terminate **HTTPS** (`NFR-009`) in front of `localhost:8000` using Caddy or Nginx + Let's Encrypt (`TLS 1.2+`), and set `CORS_ORIGINS=https://<your-cloudfront-domain>`.

4. **Static Frontend (`Amazon S3 + CloudFront`)**:
   - Build the Astryx + React bundle with the production API base URL:
     ```bash
     cd frontend
     VITE_API_BASE_URL=https://<api-domain>/api/v1 npm run build
     ```
   - Upload `frontend/dist/` to an S3 static bucket fronted by **Amazon CloudFront** with HTTPS redirect and SPA error fallback (`403`/`404` -> `/index.html` HTTP `200`).
