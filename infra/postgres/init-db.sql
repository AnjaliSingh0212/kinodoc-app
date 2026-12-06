SELECT 'CREATE DATABASE kinodoc_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'kinodoc_test')\gexec
