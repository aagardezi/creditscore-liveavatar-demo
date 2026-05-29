FROM python:3.13-slim

WORKDIR /app

# Install the single required third-party dependency
RUN pip install --no-cache-dir websockets

# Copy BFF server and static assets
COPY server.py .
COPY public/ ./public/

# Set default container-level host binding variables
ENV PORT=8080
ENV BIND_ADDRESS=0.0.0.0

# Start BFF server
CMD ["python3", "server.py"]
