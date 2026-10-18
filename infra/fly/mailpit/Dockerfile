# Mailpit of PersonalLife (infra/fly/fly.mailpit.toml). P2-S5 (patch 2, wave C): the container starts only
# when the UI auth and the SMTP auth are set (require-auth.sh).
FROM axllent/mailpit:v1.31
COPY --chmod=755 infra/fly/mailpit/require-auth.sh /require-auth.sh
ENTRYPOINT ["/bin/sh", "/require-auth.sh"]
