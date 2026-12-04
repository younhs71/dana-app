FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini start.sh ./
COPY alembic ./alembic
COPY dana ./dana
RUN useradd -r -u 10001 dana && chown -R dana /srv
USER dana
ARG BUILD=local
ENV DANA_BUILD=${BUILD}
EXPOSE 8000
CMD ["./start.sh"]
