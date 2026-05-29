# Experian™ Smart Assistant | Gemini Live Avatar Integration

An immersive, enterprise-grade simulated Experian Credit Dashboard featuring a real-time, high-fidelity **Gemini Live Multimodal Avatar**. This project demonstrates low-latency WebSocket streaming, Backend-for-Frontend (BFF) token orchestration, Vertex AI Search grounding, and robust transactional database gating for credit dashboards in the UK.

---

## Table of Contents
- [Overview](#overview)
- [Architecture & Components](#architecture--components)
- [System Architecture Diagram](#system-architecture-diagram)
- [Data Modeling: Simulated User Schema](#data-modeling-simulated-user-schema)
- [Google Cloud Platform (GCP) Deployment Guide](#google-cloud-platform-gcp-deployment-guide)
- [Important Engineering Notes](#important-engineering-notes)
  - [The VAD Mic-Muting Gating Pipeline](#1-the-vad-mic-muting-gating-pipeline)
  - [Client-to-Server Schema Case Requirements](#2-client-to-server-schema-case-requirements)

---

## Overview

The Experian Smart Assistant combines a modern credit intelligence portal with a photorealistic digital avatar that speaks, listens, and reacts to user voice commands in real-time. Instead of typical static chatbots, the Gemini Live Assistant uses a low-latency, bi-directional voice/video stream to deliver a highly responsive customer experience.

All conversations are grounded in real-time on the user profile data and official credit guides. When a user asks questions like *"What is my credit score?"* or *"Do I have any urgent alerts?"*, the assistant queries the secure Backend-for-Frontend (BFF) database gateway, producing factually grounded, hallucination-free responses.

---

## Architecture & Components

The system is built on a secure, decoupled, cloud-native three-tier architecture:

```mermaid
flowchart TB
    subgraph ClientBrowser["Client Browser (Browser Tier)"]
        UI["HTML5/CSS3 UI<br>(Experian Portal)"]
        MSE["MSE Playout<br>(H.264/AAC MP4 Video)"]
        Mic["Web Audio API<br>(16kHz PCM Microphone)"]
    end

    subgraph BFFB["BFF Backend Tier"]
        BFF["BFF Server<br>(Python 3.11)"]
        Metadata["GCP Metadata Server /<br>Local Developer gcloud CLI"]
    end

    subgraph GCPBack["GCP Cloud Services & AI Tier"]
        LiveAPI["Gemini Live API<br>(Vertex AI Live Service)"]
        Datastore["GCP Cloud Datastore<br>(Kind: UserCreditInfo)"]
        VAISearch["Vertex AI Search<br>(Grounding Datastore)"]
    end

    UI -->|"1. Token / API Requests"| BFF
    BFF -->|"2. Auth / Metadata"| Metadata
    Metadata -->|"6. Credit Lookup"| Datastore
    Mic -->|"3. Audio Upload (WSS)"| LiveAPI
    LiveAPI -->|"4. Live Video/Audio Stream (WSS)"| MSE
    LiveAPI -->|"5. Grounding Search"| VAISearch
```

### Component Breakdown

1. **Frontend Web App (SPA)**:
   - **Playout Engine**: Employs HTML5 **Media Source Extensions (MSE)** configured in sequential sequence mode (`sourceBuffer.mode = "sequence"`) to continuously feed H.264 video and AAC audio segments to the viewport without decoding gaps.
   - **Audio Capture**: Records mic audio via standard Web Audio API, downsamples the input buffer to **16kHz signed 16-bit Linear PCM** in real-time using fractional linear resampling, and sends Base64-encoded packets to the Gemini Live API.
   - **Adaptive Synchronization Loop**: Employs `requestAnimationFrame` to monitor the audio playhead and skip buffer lag immediately when a user speaks over the avatar.
2. **BFF Server (Python)**:
   - **Authentication Gateway**: brokers ephemeral OAuth 2.0 tokens by querying the GCP Metadata Server (production) or local Developer `gcloud` CLI. It shields production service account credentials and secrets from ever reaching the client.
   - **Security Headers**: Hardens the browser session by emitting defensive security headers, including `X-Frame-Options: DENY` to prevent clickjacking, and a strict `Content-Security-Policy` (CSP) that restricts WebSocket connections exclusively to Google API backends.
3. **Gemini Live API (Vertex AI)**:
   - Ingests the real-time PCM microphone stream from the browser client, coordinates multi-modal models (`gemini-3.1-flash-live-preview`), and returns a synchronized H.264 video and audio stream.
4. **Vertex AI Search (Discovery Engine)**:
   - Acts as an enterprise search and indexing service providing grounding documents (UK credit regulation documents, FAQs, etc.) directly to the LLM.
5. **GCP Cloud Datastore (Firestore in Datastore Mode)**:
   - A highly scalable NoSQL document database hosting user-specific credit profile data under the entity kind `UserCreditInfo`.

---

## System Architecture Diagram

The sequence diagram below outlines the complete session lifecycle, from initial token negotiation through real-time stream execution, database lookups, and the **VAD Mic-Muting Gate**:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Frontend Web App (MSE)
    participant BFF as Python BFF Gateway
    participant GCP as GCP Metadata Server
    participant LiveAPI as Gemini Live API
    participant Datastore as GCP Cloud Datastore

    %% 1. Authentication Phase
    rect rgb(240, 255, 240)
        Note over User, BFF: 1. Ephemeral Token Acquisition
        User->>UI: Click "Start Conversation"
        UI->>BFF: GET /api/token
        alt In GCP Cloud Run Production
            BFF->>GCP: Query internal Metadata Service
            GCP-->>BFF: Return Service Access Token JSON
        else Local Developer Fallback
            BFF->>BFF: Execute local "gcloud auth print-access-token"
        end
        BFF-->>UI: Return Ephemeral Access Token
    end

    %% 2. Session Initialization
    rect rgb(240, 240, 255)
        Note over UI, LiveAPI: 2. Playout & WebSocket Setup
        UI->>UI: Initialize AudioContext on user-interaction thread
        UI->>UI: Play "silent.mp4" (Unlocks global autoplay on iOS/Safari)
        UI->>UI: Create MediaSource & attach Object URL to viewport
        UI->>LiveAPI: Open Secure WebSocket Connection (wss://...) with Token
        LiveAPI-->>UI: Session Established (setupComplete)
    end

    %% 3. Conversational Loop & Gated Tool Execution
    rect rgb(255, 240, 240)
        Note over User, Datastore: 3. Conversational Loop & Gated Tool Call
        UI->>UI: Activate Mic Input & downsample to 16kHz Linear PCM
        User->>UI: Speaks: "What is my credit score?"
        UI->>LiveAPI: Stream Base64 Audio Chunks via WS (realtime_input)
        Note over LiveAPI: Identifies need for user profile data
        LiveAPI->>UI: WebSocket ToolCall: query_credit_info(userId="test_user")
        
        %% VAD Gate Muting Pipeline
        Note over UI: VAD MIC-MUTING GATE ACTIVE<br/>(Mutes microphone streaming to prevent barge-in)
        
        UI->>BFF: GET /api/credit-info?userId=test_user
        BFF->>Datastore: Query kind "UserCreditInfo" for key "test_user"
        Datastore-->>BFF: Return Credit Info Entity JSON
        BFF-->>UI: Return Credit Info JSON
        
        UI->>LiveAPI: WebSocket ToolResponse: Send User Data
        
        Note over UI: VAD MIC-MUTING GATE RELEASED<br/>(Re-enables user barge-in)
    end

    %% 4. Multimodal Output Playout
    rect rgb(255, 255, 240)
        Note over LiveAPI, User: 4. Multimodal Playout
        LiveAPI-->>UI: Stream video/audio chunks (server_content / H.264 MP4)
        UI->>UI: Append segments into MSE buffer queue
        UI->>UI: Render Video & Play Synced Audio
        UI-->>User: Live Avatar responds audibly and visually
    end
```

---

## Data Modeling: Simulated User Schema

For testing and demonstration, customer records are simulated in Cloud Datastore under the Entity Kind `UserCreditInfo`. The primary key maps to the user unique identifier (e.g., `test_user`).

### Kind: `UserCreditInfo` | Key: `test_user`

Below is the complete high-fidelity JSON model representing the user profile schema:

```json
{
  "userId": "test_user",
  "firstName": "Jane",
  "lastName": "Doe",
  "creditScore": 785,
  "creditRating": "Excellent",
  "scoreRating": "Excellent",
  "totalDebt": 12450.75,
  "openAccounts": 6,
  "paymentHistory": 100.0,
  "activeAlertsCount": 2,
  "recentInquiries": 1,
  "creditUtilization": 14.2,
  "alerts": [
    {
      "id": "alert_01",
      "title": "New credit account opened",
      "impact": "Neutral",
      "date": "2026-05-15T10:30:00Z"
    },
    {
      "id": "alert_02",
      "title": "Hard inquiry recorded",
      "impact": "Low",
      "date": "2026-05-20T08:15:00Z"
    }
  ]
}
```

### Schema Properties Reference

| Property Name | Type | Example Value | Description |
| :--- | :--- | :--- | :--- |
| `userId` | String | `"test_user"` | Unique system identifier for the user profile. |
| `firstName` | String | `"Jane"` | User first name. |
| `lastName` | String | `"Doe"` | User last name. |
| `creditScore` | Integer | `785` | Experian credit score rating (Range: 0-999 for UK). |
| `creditRating` | String | `"Excellent"` | Qualitative rating category based on UK tiers. |
| `scoreRating` | String | `"Excellent"` | Compatibility mapping for frontend clients. |
| `totalDebt` | Double | `12450.75` | Combined outstanding credit debt across accounts (GBP). |
| `openAccounts` | Integer | `6` | Total number of active open credit lines and accounts. |
| `paymentHistory` | Double | `100.0` | Percentage of successful, on-time payments. |
| `activeAlertsCount` | Integer | `2` | Total number of active alerts in user file. |
| `recentInquiries` | Integer | `1` | Number of hard inquiries registered in the last 6 months. |
| `creditUtilization` | Double | `14.2` | Active revolving credit balances divided by limits (%). |
| `alerts` | Array (Object) | `[...]` | Array of credit monitoring alert events (see JSON). |

---

## Google Cloud Platform (GCP) Deployment Guide

Follow this structured guide to configure GCP resources, seed testing data, build the application container, and deploy to Cloud Run using strict enterprise security flags.

### Prerequisites
- Install the [Google Cloud SDK](https://cloud.google.com/sdk/docs/install).
- A GCP Project with billing enabled.

---

### Step 1: Enable APIs & Target Project
First, define the required environment variables in your terminal session:

```bash
export GCP_PROJECT_ID="[YOUR_PROJECT_ID]"
export GCP_REGION="[YOUR_REGION]"
export SERVICE_NAME="[YOUR_SERVICE_NAME]"
export SA_NAME="[YOUR_SA_NAME]"
export DATABASE_REGION="[YOUR_DATABASE_REGION]"
```

Authenticate your gcloud console, configure your target project ID, and enable the required backend microservices:

```bash
# Log in and target project
gcloud auth login
gcloud config set project $GCP_PROJECT_ID

# Enable required cloud APIs
gcloud services enable \
    datastore.googleapis.com \
    discoveryengine.googleapis.com \
    run.googleapis.com \
    cloudbuild.googleapis.com \
    aiplatform.googleapis.com
```

---

### Step 2: Initialize Cloud Datastore Database
Create your database instance inside your target project (configured in Firestore in Datastore Mode):

```bash
# Initialize Datastore database instance
gcloud datastore databases create --location=$DATABASE_REGION
```

---

### Step 3: Seed Simulated User Data
Run this python seeding script locally or in Cloud Shell to populate the `test_user` dossier.

Install the required client library dependency:
```bash
pip install google-cloud-datastore
```

Create a script named `seed_data.py` and run it:
```python
# seed_data.py
import os
from google.cloud import datastore

def seed_database(project_id):
    # Initialize the Datastore Client targeting your project
    client = datastore.Client(project=project_id)
    
    # Define the Entity Key under kind "UserCreditInfo" for "test_user"
    key = client.key("UserCreditInfo", "test_user")
    
    # Create/Update the entity
    user_profile = datastore.Entity(key=key)
    user_profile.update({
        "userId": "test_user",
        "firstName": "Jane",
        "lastName": "Doe",
        "creditScore": 785,
        "creditRating": "Excellent",
        "scoreRating": "Excellent",
        "totalDebt": 12450.75,
        "openAccounts": 6,
        "paymentHistory": 100.0,
        "activeAlertsCount": 2,
        "recentInquiries": 1,
        "creditUtilization": 14.2,
        "alerts": [
            {
                "id": "alert_01",
                "title": "New credit account opened",
                "impact": "Neutral",
                "date": "2026-05-15T10:30:00Z"
            },
            {
                "id": "alert_02",
                "title": "Hard inquiry recorded",
                "impact": "Low",
                "date": "2026-05-20T08:15:00Z"
            }
        ]
    })
    
    # Commit the transactional write
    client.put(user_profile)
    print("Successfully populated \"test_user\" credit profile in Cloud Datastore!")

if __name__ == "__main__":
    project_id = os.environ.get("GCP_PROJECT_ID")
    if not project_id:
        raise ValueError("GCP_PROJECT_ID environment variable is not set.")
    seed_database(project_id)
```
```bash
python3 seed_data.py
```

---

### Step 4: Build Container via Cloud Build
Compile and package your BFF Python application remotely using Cloud Build:

```bash
gcloud builds submit --tag gcr.io/$GCP_PROJECT_ID/$SERVICE_NAME:latest .
```

---

### Step 5: Deploy to Cloud Run with Least Privilege
Deploy the container securely, utilizing a dedicated, least-privilege Service Account (SA), disabled unauthenticated public entry, and localized load balancer ingress limits:

```bash
# 1. Create a dedicated Service Account for the BFF service
gcloud iam service-accounts create $SA_NAME \
    --description="Runtime identity for the Experian Avatar BFF Gateway" \
    --display-name="Experian BFF SA"

# 2. Bind minimum required roles to the new service account
# Datastore access role
gcloud projects add-iam-policy-binding $GCP_PROJECT_ID \
    --member="serviceAccount:$SA_NAME@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
    --role="roles/datastore.user"

# Vertex AI Live API user role
gcloud projects add-iam-policy-binding $GCP_PROJECT_ID \
    --member="serviceAccount:$SA_NAME@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
    --role="roles/aiplatform.user"

# 3. Deploy the BFF Container to Cloud Run
gcloud run deploy $SERVICE_NAME \
    --image gcr.io/$GCP_PROJECT_ID/$SERVICE_NAME:latest \
    --region $GCP_REGION \
    --no-allow-unauthenticated \
    --service-account=$SA_NAME@$GCP_PROJECT_ID.iam.gserviceaccount.com \
    --ingress=internal-and-cloud-load-balancing
```

> [!IMPORTANT]
> **Identity-Aware Proxy (IAP) Setup for Enterprise Access:**
> Enforcing `--no-allow-unauthenticated` secures the server completely. To access the application:
> 1. Set up an **HTTPS External Application Load Balancer (ALB)**.
> 2. Configure your **OAuth Consent Screen** and register OAuth Credentials inside your GCP console.
> 3. Enable **Identity-Aware Proxy (IAP)** on your ALB backend service.
> 4. Grant the `IAP-secured Web App User` role to your authorized user groups or corporate directory identities.

---

## Important Engineering Notes

### 1. The VAD Mic-Muting Gating Pipeline

The Gemini Live API supports real-time **interruption (barge-in)**. While this makes verbal exchanges feel incredibly natural, it presents a challenging race condition during transactional tool executions:

* **The Problem (Barge-In Interruption Race)**: If the model initiates the `query_credit_info` tool call and the user coughs, sneezes, or speaks a voice command while the database lookup is occurring, the Gemini Live server registers a barge-in interruption signal. The server immediately discards the current generation turn. Although the database lookup successfully returns, the model ignores the response, leaving the user in a state of perpetual silence.
* **The Solution (VAD Gating)**: 
  1. The frontend client monitors incoming WebSocket payload packets.
  2. The instant a `toolCall` event is parsed from the stream, the client activates the **VAD Gate**: it mutes the microphone (or streams zero-volume/silent PCM packets to the WebSocket connection).
  3. The BFF finishes the database transaction and pushes the `toolResponse` back to Gemini.
  4. Once the tool response is acknowledged and H.264 video rendering resumes, the client releases the **VAD Gate**, unmuting the microphone.
  5. This shields transactional handshakes from ambient room noise or premature user interruptions.

### 2. Client-to-Server Schema Case Requirements

Schema key casing requires careful discipline across environments:

* **Outbound Socket Payloads (Client to Gemini Server)**: Vertex AI’s bidi websocket gateway is extremely strict and requires **`snake_case`** fields (`generation_config`, `speech_config`, etc.). Sending payloads in `camelCase` results in immediate, silent socket termination by the Google API gateway without throwing visible errors.
* **Inbound Socket Payloads (Server to Client)**: Depending on downstream routing, backend SDKs, and API versions, inbound messages may toggle between `snake_case` and `camelCase`.
* **Defensive Client-Side Parsing**: The client-side parser (`client.js`) employs dual-lookup defensive checks to avoid application crashes if parameter names shift:

```javascript
// Example of defensive parsing in client.js
const isSetupComplete = message.setup_complete || message.setupComplete;
const serverContent = message.server_content || message.serverContent;
const modelTurn = serverContent?.model_turn || serverContent?.modelTurn;
```

Always maintain this dual casing mapping when parsing real-time inbound message structures.
