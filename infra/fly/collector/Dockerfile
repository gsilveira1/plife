# OpenTelemetry Collector image for Fly.io.
# Build from the repository root:
#   docker build -f infra/fly/collector/Dockerfile -t personallife-collector .
FROM otel/opentelemetry-collector-contrib:0.163.1
COPY infra/otel/collector.yaml /etc/otelcol/collector.yaml
COPY infra/otel/collector.grafana.yaml /etc/otelcol/collector.grafana.yaml
EXPOSE 4317 4318 13133
CMD ["--config", "/etc/otelcol/collector.yaml", "--config", "/etc/otelcol/collector.grafana.yaml"]
