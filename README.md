# Distributed Video Storage & Adaptive HLS Streaming Platform (`ourcloud`)

A production-inspired, distributed video ingestion, transcoding, and adaptive bitrate (ABR) streaming platform built with **Node.js, Express, MongoDB, Redis, Apache Kafka, FFmpeg, Nginx, React, and Docker**.

Designed after developer media infrastructure like **Cloudinary** and **Mux**, the system supports authenticated resumable chunked uploads, multi-zone storage distribution across 9 storage nodes, asynchronous Kafka-driven FFmpeg transcoding (`360p` and `720p` HLS renditions + automated thumbnails), self-healing background maintenance, and a developer control-plane dashboard.

---

## System Architecture

The entire platform runs as an **18-container Docker Compose cluster** behind an **Nginx** reverse proxy on port `8080`:

```text
                       ┌──────────────────────────────┐
                       │   Client App (aman-demo)     │
                       │  Chunked Upload & HLS Player │
                       └──────────────┬───────────────┘
                                      │ HTTP (Port 8080)
                       ┌──────────────▼───────────────┐
                       │      Nginx API Gateway       │
                       │   /api/* ──► Gateway :3000   │
                       │   /*     ──► Dashboard       │
                       └──────┬───────────────┬───────┘
                              │               │
               ┌──────────────▼───┐       ┌───▼────────────────┐
               │  Node.js Gateway │       │  React Dashboard   │
               │ (Auth, Signed    │       │  (Accounts, Keys,  │
               │  Uploads, HLS)   │       │   Video Library)   │
               └──┬─────┬─────┬───┘       └────────────────────┘
                  │     │     │
        ┌─────────┘     │     └──────────────┐
        ▼               ▼                    ▼
┌───────────────┐ ┌───────────┐ ┌──────────────────────────┐
│   MongoDB 7   │ │  Redis 7  │ │ 9 Storage Nodes (3 Zones)│
│ (Accounts,    │ │ (Session/ │ │ Zone A: A1, A2, A3       │
│  Keys, Blobs, │ │  Upload   │ │ Zone B: B1, B2, B3       │
│  Videos)      │ │  State)   │ │ Zone C: C1, C2, C3       │
└───────────────┘ └─────┬─────┘ └────────────▲─────────────┘
                        │                    │
                        ▼                    │
               ┌─────────────────┐           │
               │  Apache Kafka   │           │
               │ (KRaft Mode)    │           │
               └────────┬────────┘           │
                        │                    │
            ┌───────────▼───────────┐        │
            │  Processing Worker    │────────┤
            │  (FFmpeg HLS 360p/    │        │
            │   720p + Thumbnails)  │        │
            └───────────────────────┘        │
            ┌───────────────────────┐        │
            │  Maintenance Worker   │────────┘
            │  (Node Health Check,  │
            │   Auto-Repair, Scrub) │
            └───────────────────────┘
