# Kinodoc API Capture & Replay with Keploy

Keploy (`3.7.42` open-source build) is configured in [keploy.yml](./keploy.yml) with `passThroughPorts: [5432]` for live PostgreSQL wire traffic alongside deterministic API traffic generation via [record_flows.py](./record_flows.py).

## 1. Record Synthetic Demo Flows (WSL 2)

```bash
cd /mnt/c/Users/Admin/Downloads/homingo_B2
sudo -E "$HOME/.keploy/bin/keploy" record \
  -c "docker compose --profile app up" \
  --container-name "kinodoc-backend" \
  --build-delay 35
```

In a second terminal while recording is active:

```bash
./backend/.venv/Scripts/python.exe keploy/record_flows.py
```

Press `Ctrl+C` in the Keploy terminal to save `keploy/test-set-*`.

## 2. Replay Recorded API Tests

```bash
cd /mnt/c/Users/Admin/Downloads/homingo_B2
sudo -E "$HOME/.keploy/bin/keploy" test \
  -c "docker compose --profile app up" \
  --container-name "kinodoc-backend" \
  --delay 15
```
