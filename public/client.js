// DOM Elements
const chatBubble = document.getElementById('chatbot-bubble');
const chatWindow = document.getElementById('chatbot-window');
const btnClose = document.getElementById('btn-close');
const avatarViewport = document.getElementById('avatar-viewport');
const avatarPlaceholder = document.getElementById('avatar-placeholder');
const statusOverlay = document.getElementById('status-pill-text');
const statusDot = document.getElementById('status-dot-pill');
const avatarSelect = document.getElementById('avatar-select');
const voiceSelect = document.getElementById('voice-select');
const btnToggleSession = document.getElementById('btn-toggle-session');
const transcriptBody = document.getElementById('transcript-body');
const silentUnlocker = document.getElementById('silent-unlocker'); // Playout unmuted autoplay unlocker

// Toggle Settings Panel Overlay
const btnSettingsToggle = document.getElementById('btn-settings-toggle');
const settingsPanel = document.getElementById('settings-panel');

btnSettingsToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsPanel.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    if (settingsPanel && !settingsPanel.classList.contains('hidden') && !settingsPanel.contains(e.target) && e.target !== btnSettingsToggle) {
        settingsPanel.classList.add('hidden');
    }
});

// Toggle Slide-up Transcript Panel Overlay
const btnTranscriptToggle = document.getElementById('btn-transcript-toggle');
const transcriptPanel = document.getElementById('transcript-panel');
const btnCloseTranscript = document.getElementById('btn-close-transcript');

btnTranscriptToggle.addEventListener('click', () => {
    transcriptPanel.classList.toggle('hidden');
});

if (btnCloseTranscript) {
    btnCloseTranscript.addEventListener('click', () => {
        transcriptPanel.classList.add('hidden');
    });
}

function logToServer(level, message) {
    console.log(`[${level}]`, message);
    fetch('/api/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, message })
    }).catch(err => console.error("Failed to send log to server:", err));
}

// State Variables
let isSessionActive = false;
let ws = null;
let audioContext = null;
let mediaStream = null;
let audioInputNode = null;
let scriptProcessor = null;
let loggedInUserProfile = null;
let isProcessingToolCall = false;

// Media Source Extensions (MSE) State
let mediaSource = null;
let sourceBuffer = null;
let mediaSourceUrl = null;
let videoQueue = [];
let agentTalking = false; // Adaptive buffer/playhead management trigger
let animationFrameId = null; // Playout monitoring loop animation handle

// Toggle Chat Drawer
chatBubble.addEventListener('click', () => {
    chatWindow.classList.add('active');
});

btnClose.addEventListener('click', () => {
    chatWindow.classList.remove('active');
});

// Sign In and Dashboard population
const btnSignIn = document.getElementById('btn-signin');
const btnGetScoreLanding = document.getElementById('btn-get-score-landing');
const heroLandingSection = document.getElementById('hero-landing-section');
const dashboardSection = document.getElementById('dashboard-section');

async function executeSignIn() {
    try {
        logToServer('INFO', 'executeSignIn starting...');
        appendSystemMessage("Authenticating and retrieving credit score...");
        const response = await fetch('/api/user-credit-info');
        if (!response.ok) {
            throw new Error("Authentication failed or user data not found.");
        }
        const data = await response.json();
        loggedInUserProfile = data;
        logToServer('INFO', `Logged in user profile successfully loaded: ${JSON.stringify(loggedInUserProfile)}`);
        
        // Populate Dashboard UI
        document.getElementById('user-name').textContent = loggedInUserProfile.name;
        document.getElementById('score-value-db').textContent = loggedInUserProfile.credit_score;
        document.getElementById('score-rating-db').textContent = loggedInUserProfile.rating;
        document.getElementById('next-update-date').textContent = loggedInUserProfile.next_update_date;
        
        // Update gauge color dynamically based on score rating
        const gauge = document.getElementById('score-gauge-db');
        gauge.className = 'score-gauge-db'; // reset
        
        // Set gauge border color
        let borderHex = "#3b82f6"; // good (blue)
        if (loggedInUserProfile.rating.toLowerCase() === "excellent") {
            borderHex = "#10b981"; // emerald
        } else if (loggedInUserProfile.rating.toLowerCase() === "fair") {
            borderHex = "#f59e0b"; // amber
        } else if (loggedInUserProfile.rating.toLowerCase() === "poor") {
            borderHex = "#ef4444"; // red
        }
        gauge.style.borderColor = borderHex;
        document.getElementById('score-rating-db').style.color = borderHex;
        
        // Alerts list
        const alertsList = document.getElementById('alerts-list');
        alertsList.innerHTML = ''; // clear
        if (loggedInUserProfile.alerts && loggedInUserProfile.alerts.length > 0) {
            loggedInUserProfile.alerts.forEach(alertText => {
                const li = document.createElement('li');
                li.textContent = alertText;
                alertsList.appendChild(li);
            });
        } else {
            const li = document.createElement('li');
            li.textContent = "No alerts. Your profile is clear!";
            alertsList.appendChild(li);
        }
        
        // Factors
        document.getElementById('factor-payment-history').textContent = loggedInUserProfile.late_payments === 0 ? "Excellent" : "Action Required";
        document.getElementById('factor-payment-history').className = loggedInUserProfile.late_payments === 0 ? "factor-status status-excellent" : "factor-status status-poor";
        
        document.getElementById('factor-utilization').textContent = loggedInUserProfile.credit_utilization < 30 ? "Good" : "High";
        document.getElementById('factor-utilization').className = loggedInUserProfile.credit_utilization < 30 ? "factor-status status-good" : "factor-status status-poor";
        document.getElementById('factor-utilization-desc').textContent = `${loggedInUserProfile.credit_utilization}% (£${loggedInUserProfile.total_balance} / £${loggedInUserProfile.credit_limit})`;
        
        const ageYears = (loggedInUserProfile.credit_age_months / 12).toFixed(1);
        document.getElementById('factor-age').textContent = loggedInUserProfile.credit_age_months >= 48 ? "Good" : "Fair";
        document.getElementById('factor-age').className = loggedInUserProfile.credit_age_months >= 48 ? "factor-status status-good" : "factor-status status-fair";
        document.getElementById('factor-age-desc').textContent = `${loggedInUserProfile.credit_age_months} months (~${ageYears} years)`;
        
        document.getElementById('factor-inquiries').textContent = loggedInUserProfile.hard_inquiries <= 2 ? "Good" : "Poor";
        document.getElementById('factor-inquiries').className = loggedInUserProfile.hard_inquiries <= 2 ? "factor-status status-good" : "factor-status status-poor";
        document.getElementById('factor-inquiries-desc').textContent = `${loggedInUserProfile.hard_inquiries} in last 12 mo.`;
        
        // Transition view
        heroLandingSection.classList.add('hidden');
        dashboardSection.classList.remove('hidden');
        logToServer('INFO', 'Transitioned UI view to Dashboard.');
        
        // Update navbar Sign In button to reflect Logged In
        btnSignIn.textContent = "Sign Out";
        btnSignIn.className = "btn btn-secondary";
        
        appendSystemMessage(`Logged in securely as ${loggedInUserProfile.name}!`);
        
        // Auto open chat drawer to welcome user
        setTimeout(() => {
            chatWindow.classList.add('active');
        }, 1000);
        
    } catch (err) {
        logToServer('ERROR', `Sign in execution failed: ${err.message}`);
        appendSystemMessage("Authentication failed: " + err.message);
    }
}

btnSignIn.addEventListener('click', () => {
    if (loggedInUserProfile) {
        // Sign Out
        loggedInUserProfile = null;
        heroLandingSection.classList.remove('hidden');
        dashboardSection.classList.add('hidden');
        btnSignIn.textContent = "Sign In";
        appendSystemMessage("Signed out successfully.");
    } else {
        executeSignIn();
    }
});

if (btnGetScoreLanding) {
    btnGetScoreLanding.addEventListener('click', executeSignIn);
}

// Start/Stop Session Toggle
btnToggleSession.addEventListener('click', async () => {
    if (isSessionActive) {
        stopSession();
    } else {
        // 1. Synchronously initialize and resume AudioContext inside direct user gesture thread
        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (audioContext.state === 'suspended') {
            audioContext.resume().catch(err => console.error("Failed to resume AudioContext:", err));
        }

        // 3. Play the silent MP4 file on the separate unmuted #silent-unlocker video element synchronously inside the user gesture.
        // Since this unblocker video element is unhidden and has a visible size in the DOM layout (placed behind the placeholder),
        // playout resolves successfully unmuted inside the click thread, natively unlocking unmuted video playback privileges document-wide!
        // try {
        //     silentUnlocker.play().then(() => {
        //         appendSystemMessage("[Autoplay] Silent video playout successfully authorized.");
        //     }).catch(err => appendSystemMessage(`[Autoplay Error] Silent video unlock failed: ${err.message}`));
        // } catch (e) {
        //     appendSystemMessage(`[Autoplay Exception] Silent play failed: ${e.message}`);
        // }

        // 4. Synchronously initialize and bind MediaSource Object URL to the main viewport
        initMediaSource();
        
        // 5. Synchronously trigger play on the live viewport inside the user gesture.
        // Since unmuted video playback has just been authorized document-wide on the video class by `#silent-unlocker`,
        // this playout trigger is fully authorized unmuted and plays automatically as soon as live MP4 segments arrive!
        try {
            avatarViewport.play().then(() => {
                console.log("[Gesture] Live playout successfully authorized.");
            }).catch(err => console.error(`[Gesture Error] Live playout failed: ${err.message}`));
        } catch (e) {
            console.error(`[Gesture Exception] Live play failed: ${e.message}`);
        }
        
        // 6. Asynchronously fetch token and establish WebSocket session
        await startSession();
    }
});

// Fetch Token from Python BFF
async function fetchToken() {
    const response = await fetch('/api/token');
    if (!response.ok) {
        throw new Error('Failed to fetch authentication token from BFF server.');
    }
    const data = await response.json();
    if (data.error) {
        throw new Error(data.error);
    }
    return data.token;
}

// Update UI Status
function updateStatus(statusText, className) {
    statusOverlay.textContent = statusText;
    statusDot.className = 'status-dot-pill';
    if (className) {
        statusDot.classList.add(className);
    }
}

// Start Session
async function startSession() {
    updateStatus('Connecting...', 'connecting');
    btnToggleSession.disabled = true;

    try {
        // 1. Retrieve access token
        const token = await fetchToken();

        // 2. Request mic permissions (AudioContext is already resumed synchronously)
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });

        // 3. Open secure WebSocket direct connection
        const wsUrl = `wss://us-central1-aiplatform.googleapis.com/ws/google.cloud.aiplatform.internal.LlmBidiService/BidiGenerateContent?access_token=${token}`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
            logToServer('INFO', 'WebSocket connection successfully established.');
            sendSetupPayload();
            
            // Start adaptive playout monitoring loop
            if (animationFrameId) cancelAnimationFrame(animationFrameId);
            animationFrameId = requestAnimationFrame(monitoringLoop);
        };

        let messageQueue = [];
        let isProcessingQueue = false;

        async function processMessageQueue() {
            if (isProcessingQueue || messageQueue.length === 0) return;
            isProcessingQueue = true;

            while (messageQueue.length > 0) {
                const rawData = messageQueue.shift();
                try {
                    let textData = rawData;
                    if (rawData instanceof Blob) {
                        textData = await rawData.text();
                    }
                    
                    if (typeof textData === "string") {
                        handleServerMessage(JSON.parse(textData));
                    } else {
                        logToServer('WARN', `[WS Warning] Non-string after conversion: ${typeof textData}`);
                    }
                } catch (err) {
                    logToServer('ERROR', `[WS Error] Failed to process queued message: ${err.message}`);
                }
            }

            isProcessingQueue = false;
        }

        ws.onmessage = (event) => {
            messageQueue.push(event.data);
            processMessageQueue();
        };

        ws.onerror = (err) => {
            logToServer('ERROR', `WebSocket encountered error: ${err.message || 'Check connection'}`);
            appendSystemMessage('Connection error occurred. Please try again.');
        };

        ws.onclose = (event) => {
            logToServer('WARN', `WebSocket closed. Code: ${event.code}, Reason: ${event.reason || 'No reason'}`);
            stopSession();
            appendSystemMessage(`Session closed. (Code: ${event.code}, Reason: ${event.reason || 'No reason provided. Check browser developer console or IAM roles.'})`);
        };

    } catch (err) {
        console.error('Error starting session:', err);
        appendSystemMessage(`Failed to start session: ${err.message}`);
        stopSession();
    } finally {
        btnToggleSession.disabled = false;
    }
}

// Adaptive video buffer playhead synchronizer loop (runs on animation frame for low latency)
function monitoringLoop() {
    if (isSessionActive && avatarViewport) {
        const video = avatarViewport;
        
        // Adaptive buffer management based on agent talking state
        if (video.readyState >= 2 && !video.paused && video.buffered.length > 0) {
            const bufferedEnd = video.buffered.end(video.buffered.length - 1);
            const bufferAhead = bufferedEnd - video.currentTime;
            
            if (agentTalking) {
                video.playbackRate = 1.0;
            } else {
                // If user interrupted or turn completed, skip immediately to end of buffer
                if (bufferAhead > 2.0) {
                    video.currentTime = bufferedEnd - 0.05;
                    video.playbackRate = 1.0;
                    console.log(`[MSE] Skipping unplayed buffer on interruption/idle. Jumped to: ${video.currentTime}s`);
                } else if (bufferAhead > 0.4) {
                    // Catch up gently
                    video.playbackRate = Math.min(1.2, 1.0 + bufferAhead * 2);
                } else {
                    video.playbackRate = 1.0;
                }
            }
        }
    }
    if (isSessionActive) {
        animationFrameId = requestAnimationFrame(monitoringLoop);
    }
}

// Initialize Media Source Extensions (MSE) for H.264 MP4 live video/audio stream playback
function initMediaSource() {
    console.log("[MSE] Initializing fresh MediaSource...");
    
    // Cleanly detach old source if active to prevent browser media engine crashes
    if (mediaSource) {
        try {
            avatarViewport.pause();
            avatarViewport.removeAttribute('src');
            avatarViewport.load();
        } catch (e) {
            console.warn("[MSE] Error detaching old video source:", e);
        }
    }
    
    sourceBuffer = null; // Synchronously nullify old reference to prevent race conditions
    videoQueue = []; // Clear queue on reset
    agentTalking = false; // Reset talking state
    
    mediaSource = new MediaSource();
    mediaSourceUrl = URL.createObjectURL(mediaSource);
    avatarViewport.src = mediaSourceUrl;
    
    mediaSource.addEventListener('sourceopen', () => {
        console.log('MediaSource successfully opened.');
        try {
            // H.264 Baseline Profile Level 3.2 + AAC Audio codec profile (matching reference app spec)
            const mimeType = 'video/mp4; codecs="avc1.42c020, mp4a.40.2"';
            if (MediaSource.isTypeSupported(mimeType)) {
                sourceBuffer = mediaSource.addSourceBuffer(mimeType);
            } else {
                sourceBuffer = mediaSource.addSourceBuffer('video/mp4');
            }
            
            // Set mode to sequence for native sequential timeline chaining!
            sourceBuffer.mode = 'sequence';
            
            sourceBuffer.addEventListener('updateend', () => {
                // Aggressive past-buffer pruning to prevent memory leaks
                if (!sourceBuffer.updating && avatarViewport.currentTime > 6) {
                    try {
                        if (avatarViewport.buffered.length > 0) {
                            const start = avatarViewport.buffered.start(0);
                            const endToRemove = avatarViewport.currentTime - 5;
                            if (endToRemove > start) {
                                sourceBuffer.remove(start, endToRemove);
                                return; // Wait for next updateend to process queue
                            }
                        }
                    } catch (e) {
                        console.warn("[MSE] Past-buffer pruning error:", e);
                    }
                }
                processVideoQueue();
            });
            
            sourceBuffer.addEventListener('error', (e) => {
                const err = avatarViewport.error;
                const errMsg = err ? `Code: ${err.code}, Message: ${err.message}` : 'Unknown';
                appendSystemMessage(`[SourceBuffer Error] Event triggered. Video Error: ${errMsg}`);
            });
            
            processVideoQueue();
        } catch (err) {
            console.error('Failed to create SourceBuffer:', err);
        }
    });
}

// Append binary array buffer chunks to the video SourceBuffer safely
function appendVideoBuffer(arrayBuffer) {
    safeAppendBuffer(arrayBuffer);
}

// Unified safe buffer append helper managing timeline offsets and updateend queues
function safeAppendBuffer(arrayBuffer) {
    if (!sourceBuffer) {
        videoQueue.push(arrayBuffer);
        return;
    }
    if (sourceBuffer.updating) {
        videoQueue.push(arrayBuffer);
    } else {
        try {
            sourceBuffer.appendBuffer(arrayBuffer);
            
            if (avatarViewport.paused) {
                avatarViewport.play().catch(err => console.log("Auto-play trigger notice:", err));
            }
        } catch (err) {
            console.error("[MSE Error] Exception in safeAppendBuffer:", err);
            appendSystemMessage(`[MSE Error] Exception in safeAppendBuffer: ${err.message}`);
        }
    }
}

// Pops and feeds the next binary video chunk to SourceBuffer securely
function processVideoQueue() {
    if (!sourceBuffer || sourceBuffer.updating || videoQueue.length === 0) return;
    
    // Evict old played media from memory (sliding window) to prevent browser QuotaExceededError crashes
    try {
        const buffered = avatarViewport.buffered;
        const currentTime = avatarViewport.currentTime;
        if (buffered.length > 0 && (currentTime - buffered.start(0)) > 15) {
            // Prune/evict media older than 5 seconds from memory
            sourceBuffer.remove(0, currentTime - 5);
            console.log("[MSE] Evicted played media range older than 5s from memory.");
        }
    } catch (e) {
        console.error("[MSE] Failed to clear played media ranges:", e);
    }

    const nextBuffer = videoQueue.shift();
    safeAppendBuffer(nextBuffer);
}

// Fast conversion of base64 text to standard binary ArrayBuffer
function base64ToArrayBuffer(base64) {
    const binaryStr = atob(base64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
    }
    return bytes.buffer;
}

// Stop Session & Release Media Resources
function stopSession() {
    isSessionActive = false;
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }
    agentTalking = false;
    updateStatus('Connect Assistant', '');
    
    // Close WebSocket
    if (ws) {
        try {
            if (ws.readyState === WebSocket.OPEN) {
                ws.close();
            }
        } catch (e) {}
        ws = null;
    }

    // Disconnect and nullify audio capturing processors
    if (scriptProcessor) {
        scriptProcessor.onaudioprocess = null;
        scriptProcessor.disconnect();
        scriptProcessor = null;
    }
    if (audioInputNode) {
        audioInputNode.disconnect();
        audioInputNode = null;
    }
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }

    // Suspend AudioContext background loops to save CPU
    if (audioContext) {
        try {
            audioContext.suspend();
        } catch (e) {}
    }

    // Halt, abort, and release MSE resources
    try {
        avatarViewport.pause();
        avatarViewport.src = "";
    } catch (e) {}
    
    if (sourceBuffer) {
        try {
            sourceBuffer.abort();
        } catch (e) {}
    }
    
    if (mediaSource) {
        try {
            if (mediaSource.readyState === 'open') {
                mediaSource.endOfStream();
            }
        } catch (e) {}
        mediaSource = null;
    }
    sourceBuffer = null;
    videoQueue = [];

    // Revoke the generated object URL to prevent memory leaks
    if (mediaSourceUrl) {
        try {
            URL.revokeObjectURL(mediaSourceUrl);
        } catch (e) {}
        mediaSourceUrl = null;
    }

    // Reset Viewport
    avatarViewport.classList.add('hidden');
    avatarPlaceholder.classList.remove('hidden');
    
    activeSender = null;
    activeTranscriptElement = null;
    
    updateStatus('Disconnected', '');
}

// Send Setup payload to WebSocket (strictly snake_case client-to-server matching raw WSS spec)
function sendSetupPayload() {
    const avatarName = avatarSelect.value;
    const voiceName = voiceSelect.value;

    const setupMsg = {
        setup: {
            model: "projects/genaillentsearch/locations/us-central1/publishers/google/models/gemini-3.1-flash-live-preview-04-2026",
            generation_config: {
                response_modalities: ["VIDEO"],
                speech_config: {
                    voice_config: {
                        prebuilt_voice_config: {
                            voice_name: voiceName
                        }
                    }
                }
            },
            avatar_config: {
                avatar_name: avatarName
            },
            tools: [
                {
                    retrieval: {
                        vertex_ai_search: {
                            datastore: "projects/genaillentsearch/locations/global/collections/default_collection/dataStores/experian-chatbot-sg_1779923087545"
                        }
                    }
                },
                {
                    function_declarations: [
                        {
                            name: "query_user_credit_profile",
                            description: "Retrieve the currently logged-in user's real-time credit profile, including credit score, rating, limit, balance, credit utilization, late payments, accounts count, active accounts, hard inquiries, credit history age, collections, public records, and recent credit alerts.",
                            parameters: {
                                type: "OBJECT",
                                properties: {}
                            }
                        }
                    ]
                }
            ],
            system_instruction: {
                parts: [
                    {
                        text: "You are a friendly, helpful Cymbal Credit avatar assistant. " +
                              "If the user asks about their own credit score, credit report, utilization, balance, late payments, active accounts, credit age, credit alerts, or other personal financial details, you MUST immediately invoke the 'query_user_credit_profile' tool. Do not guess or make up their personal data. " +
                              "Ground all answers about their personal credit info strictly on the tool response. " +
                              "For general informational questions, how-to questions, or generic credit queries (like how to boost score), ground your answers on the provided Vertex AI Search datastore data."
                    }
                ]
            },
            input_audio_transcription: {},
            output_audio_transcription: {}
        }
    };

    ws.send(JSON.stringify(setupMsg));
}

function handleServerMessage(message) {
    const isSetupComplete = message.setup_complete || message.setupComplete;
    
    // 1. Check for setupComplete
    if (isSetupComplete) {
        logToServer('INFO', 'Setup completed successfully by model server.');
        isSessionActive = true;
        updateStatus('Ready (Tap to Disconnect)', 'connected');
        
        // Remove placeholder transcripts
        const placeholder = transcriptBody.querySelector('.transcript-placeholder');
        if (placeholder) {
            placeholder.remove();
        }

        appendSystemMessage('Neural link synchronized. Session is active!');
        
        // Force trigger playout unmuted on setup completion
        try {
            avatarViewport.play().catch(err => console.log("Auto-play trigger notice:", err));
        } catch (e) {}

        // Start streaming microphone input
        startMicrophoneStreaming();
        return;
    }

    // 1.5 Check for Tool/Function Calls
    const toolCall = message.tool_call || message.toolCall;
    if (toolCall && (toolCall.function_calls || toolCall.functionCalls)) {
        isProcessingToolCall = true; // Suspend mic input to prevent VAD interruption collisions
        const functionCalls = toolCall.function_calls || toolCall.functionCalls;
        logToServer('INFO', `[Tool Call Received] ${JSON.stringify(functionCalls)}`);
        
        const functionResponses = [];
        for (const call of functionCalls) {
            if (call.name === "query_user_credit_profile") {
                const result = loggedInUserProfile ? loggedInUserProfile : { error: "User is not logged in." };
                functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: result // Map the result object directly to Struct
                });
            } else {
                functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: { error: `Function ${call.name} is not implemented on the client.` }
                });
            }
        }
        
        const responseMsg = {
            tool_response: {
                function_responses: functionResponses
            }
        };
        ws.send(JSON.stringify(responseMsg));
        logToServer('INFO', `[Tool Response Sent] ${JSON.stringify(responseMsg)}`);
        appendSystemMessage("(Accessed credit profile securely)");
        return;
    }

    // 2. Handle serverContent
    const serverContent = message.server_content || message.serverContent;
    if (serverContent) {
        // Handle model interruption (Barge-In)
        if (serverContent.interrupted) {
            logToServer('INFO', 'Server sent interrupted signal.');
            agentTalking = false; // Trigger playhead skip to buffer end
            appendSystemMessage('(Interrupted by user)');
            activeSender = null;
            activeTranscriptElement = null;
            isProcessingToolCall = false; // Reset mic mute state
        }
        
        if (serverContent.turn_complete || serverContent.turnComplete) {
            console.log('Server sent turn complete signal.');
            agentTalking = false; // Trigger playhead catch-up
            activeSender = null;
            activeTranscriptElement = null;
            isProcessingToolCall = false; // Reset mic mute state
        }
        
        const modelTurn = serverContent.model_turn || serverContent.modelTurn;
        if (modelTurn && modelTurn.parts) {
            isProcessingToolCall = false; // Unmute mic since model response is starting
            agentTalking = true; // Model is actively responding/talking
            console.log(`[Received model turn with ${modelTurn.parts.length} parts]`);
            for (const part of modelTurn.parts) {
                const inlineData = part.inline_data || part.inlineData;
                if (inlineData) {
                    const mime = inlineData.mime_type || inlineData.mimeType;
                    const base64Data = inlineData.data;
                    
                    if (mime === 'video/mp4') {
                        const arrayBuffer = base64ToArrayBuffer(base64Data);
                        console.log(`[Queueing live MP4 segment: size ${base64Data.length} bytes]`);
                        
                        // Hide the absolute placeholder overlay cleanly to reveal the running background avatar viewport
                        avatarPlaceholder.classList.add('hidden');
                        
                        // Feed binary segment directly to MSE source buffer
                        appendVideoBuffer(arrayBuffer);
                    } else {
                        console.warn(`[Received other inlineData: ${mime}]`);
                    }
                }
            }
        }
    }

    // 3. Handle transcription (defensively checking both root payload and nested server_content for robustness)
    const inputTranscription = message.input_transcription || message.inputTranscription || 
                               (serverContent && (serverContent.input_transcription || serverContent.inputTranscription));
    if (inputTranscription && inputTranscription.text) {
        const tId = inputTranscription.transcription_id || inputTranscription.transcriptionId || inputTranscription.id;
        appendTranscript(inputTranscription.text, 'user', tId);
    }

    const outputTranscription = message.output_transcription || message.outputTranscription || 
                                (serverContent && (serverContent.output_transcription || serverContent.outputTranscription));
    if (outputTranscription && outputTranscription.text) {
        const tId = outputTranscription.transcription_id || outputTranscription.transcriptionId || outputTranscription.id;
        appendTranscript(outputTranscription.text, 'assistant', tId);
    }
}

// Microphone Capture & Downsampling to 16kHz PCM
function startMicrophoneStreaming() {
    const inputSampleRate = audioContext.sampleRate;
    const outputSampleRate = 16000;

    audioInputNode = audioContext.createMediaStreamSource(mediaStream);
    scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);

    let micChunkCount = 0;
    scriptProcessor.onaudioprocess = (event) => {
        // Safe null references guard to prevent fatal crashes on stopSession race condition
        if (!isSessionActive || !ws || ws.readyState !== WebSocket.OPEN) return;

        // Suspend audio streaming during critical tool call execution to prevent VAD barge-in collisions
        if (isProcessingToolCall) return;

        const inputBuffer = event.inputBuffer.getChannelData(0);

        // Calculate RMS (energy) to verify mic is not silent
        let sum = 0;
        for (let i = 0; i < inputBuffer.length; i++) {
            sum += inputBuffer[i] * inputBuffer[i];
        }
        const rms = Math.sqrt(sum / inputBuffer.length);

        // Downsample to 16kHz using high-fidelity fractional resampling
        const downsampled = downsampleBuffer(inputBuffer, inputSampleRate, outputSampleRate);
        
        // Convert to 16-bit signed PCM using optimized typed array loop
        const pcmBytes = floatTo16BitPCM(downsampled);
        
        // Base64 Encode
        const base64Str = base64Encode(pcmBytes);

        // Stream to Vertex AI Live API (strictly using standard JSON snake_case request properties matching spec)
        const inputMsg = {
            realtime_input: {
                media_chunks: [
                    {
                        mime_type: `audio/pcm;rate=${outputSampleRate}`,
                        data: base64Str
                    }
                ]
            }
        };
        ws.send(JSON.stringify(inputMsg));

        micChunkCount++;
        if (micChunkCount % 20 === 0) {
            console.log(`[Mic stream active: sent ${micChunkCount} audio chunks, size: ${pcmBytes.length} bytes, RMS: ${rms.toFixed(5)}]`);
        }
    };

    audioInputNode.connect(scriptProcessor);
    scriptProcessor.connect(audioContext.destination);
}

// Mathematically pure Fractional Linear Resampler to prevent aliasing and leaks
function downsampleBuffer(buffer, inputSampleRate, outputSampleRate) {
    if (inputSampleRate === outputSampleRate) return buffer;
    
    const ratio = inputSampleRate / outputSampleRate;
    const newLength = Math.floor((buffer.length - 1) / ratio) + 1;
    const result = new Float32Array(newLength);
    
    for (let i = 0; i < newLength; i++) {
        const position = i * ratio;
        const index = Math.floor(position);
        const fraction = position - index;
        
        if (index + 1 < buffer.length) {
            result[i] = buffer[index] * (1 - fraction) + buffer[index + 1] * fraction;
        } else {
            result[i] = buffer[index];
        }
    }
    return result;
}

// Optimized Float32 to 16-bit Signed Int PCM conversion with symmetric scaling and rounding
function floatTo16BitPCM(float32Array) {
    const int16Array = new Int16Array(float32Array.length);
    for (let i = 0; i < float32Array.length; i++) {
        const s = Math.max(-1, Math.min(1, float32Array[i]));
        int16Array[i] = Math.round(s < 0 ? s * 0x8000 : s * 0x7FFF);
    }
    return new Uint8Array(int16Array.buffer);
}

// Convert Uint8Array to Base64 string
function base64Encode(uint8Array) {
    let binary = "";
    const len = uint8Array.byteLength;
    for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(uint8Array[i]);
    }
    return btoa(binary);
}

// Append text transcripts securely using textContent to prevent XSS and group incremental deltas statefully by active turn
let activeSender = null;
let activeTranscriptElement = null;

function appendTranscript(text, sender, transcriptionId = null) {
    // If the active speaker changes or no active element exists, open a fresh message block
    if (activeSender !== sender || !activeTranscriptElement) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `chat-message ${sender}`;
        
        const senderSpan = document.createElement('div');
        senderSpan.className = 'sender-label';
        senderSpan.textContent = sender === 'user' ? 'You' : 'Assistant';
        
        const textSpan = document.createElement('span');
        textSpan.className = 'text-content';
        textSpan.textContent = text;

        messageDiv.appendChild(senderSpan);
        messageDiv.appendChild(textSpan);
        
        transcriptBody.appendChild(messageDiv);
        
        activeSender = sender;
        activeTranscriptElement = messageDiv;
    } else {
        // Append incremental text delta to the existing active element
        const textSpan = activeTranscriptElement.querySelector('.text-content');
        if (textSpan) {
            const curText = textSpan.textContent;
            const newChunk = text;
            
            // Add a space separator defensively if there's no leading/trailing whitespace
            if (curText && !curText.endsWith(' ') && !newChunk.startsWith(' ') && 
                !newChunk.startsWith('.') && !newChunk.startsWith(',') && 
                !newChunk.startsWith('!') && !newChunk.startsWith('?')) {
                textSpan.textContent += ' ' + newChunk;
            } else {
                textSpan.textContent += newChunk;
            }
        }
    }
    transcriptBody.scrollTop = transcriptBody.scrollHeight;
}

// Append pure system notifications
function appendSystemMessage(text) {
    const systemDiv = document.createElement('div');
    systemDiv.className = 'chat-message';
    systemDiv.style.color = '#718096';
    systemDiv.style.fontStyle = 'italic';
    systemDiv.style.fontSize = '13px';
    systemDiv.style.textAlign = 'center';
    
    const textSpan = document.createElement('span');
    textSpan.className = 'text-content';
    textSpan.textContent = text;
    
    systemDiv.appendChild(textSpan);
    transcriptBody.appendChild(systemDiv);
    transcriptBody.scrollTop = transcriptBody.scrollHeight;
}

// Real-time Browser Media Viewport Telemetry Loop (Console only to prevent UI lag)
setInterval(() => {
    if (isSessionActive) {
        const buffered = avatarViewport.buffered;
        let bufferedStr = "none";
        if (buffered.length > 0) {
            bufferedStr = `${buffered.start(0).toFixed(1)}s - ${buffered.end(0).toFixed(1)}s`;
        }
        console.log(`[Diagnostic] Video: paused=${avatarViewport.paused}, readyState=${avatarViewport.readyState}, currentTime=${avatarViewport.currentTime.toFixed(1)}s, buffered=${bufferedStr}, queueLength=${videoQueue.length}`);
    }
}, 3000);
