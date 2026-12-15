FROM python:3.12-slim

# Debian security fixes newer than the base image (Trivy scan, December 15, 2026).
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
# pip is removed afterwards: nothing at run time needs it, and scanners flag what it bundles.
RUN pip install --no-cache-dir -r requirements.txt && pip uninstall -y pip

COPY . .

EXPOSE 8000

CMD ["gunicorn", "-c", "gunicorn.conf.py", "--bind", "0.0.0.0:8000", "--workers", "2", "--timeout", "120", "server:app"]
