FROM golang:1.23-alpine AS builder
WORKDIR /src
COPY go.mod *.go ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /kryptera-guard .

FROM scratch
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /kryptera-guard /kryptera-guard
EXPOSE 8080
ENTRYPOINT ["/kryptera-guard"]
