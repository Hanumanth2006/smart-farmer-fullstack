// ==========================================
// SMART FARMER AI ASSISTANT
// ==========================================

// Load conversations safely
// Get logged-in user
const chatUser = JSON.parse(
    sessionStorage.getItem("loggedInUser") || "null"
);

// Create a separate storage key for each account
const chatStorageKey = chatUser && chatUser.email
    ? "smartFarmerChats_" + chatUser.email.toLowerCase()
    : "smartFarmerChats_guest";

// Load only this account's chats
let conversations = [];

try {
    conversations = JSON.parse(
        localStorage.getItem(chatStorageKey)
    ) || [];
} catch (error) {
    conversations = [];
}

let currentChatId = null;
let selectedImage = null;
let voiceStatusMessage = null;


// ==========================================
// AUTOMATIC MULTILINGUAL VOICE ASSISTANT
// ==========================================

let mediaRecorder = null;
let audioChunks = [];
let voiceStream = null;
let isListening = false;


// Create voice controls WITHOUT language dropdown
function createVoiceControls() {

    const sendButton = document.querySelector(".send-btn");

    if (!sendButton) return;

    // Prevent duplicate controls
    if (document.getElementById("voiceControls")) return;

    const controls = document.createElement("div");

    controls.id = "voiceControls";

    controls.innerHTML = `
        <button type="button"
                id="micButton"
                title="Speak in any language">
            🎤
        </button>

        <button type="button"
                id="stopVoiceButton"
                title="Stop recording"
                style="display:none;">
            ⏹
        </button>

        <button type="button"
                id="stopSpeakingButton"
                title="Stop AI speaking"
                style="display:none;">
            🔇
        </button>
    `;

    sendButton.parentElement.insertBefore(
        controls,
        sendButton
    );

    document.getElementById("micButton").addEventListener(
        "click",
        startVoiceRecognition
    );

    document.getElementById("stopVoiceButton").addEventListener(
        "click",
        stopVoice
    );

    document.getElementById("stopSpeakingButton").addEventListener(
        "click",
        stopAISpeaking
    );
}


// ==========================================
// START VOICE RECORDING
// ==========================================

async function startVoiceRecognition() {

    if (!navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia ||
        !window.MediaRecorder) {

        alert("Your browser does not support audio recording. Please use Chrome or Edge.");
        return;
    }

    if (isListening) {
        stopVoice();
        return;
    }

    try {

        voiceStream = await navigator.mediaDevices.getUserMedia({
            audio: true
        });

        audioChunks = [];

        // Choose a supported recording format
        let mimeType = "";

        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
            mimeType = "audio/webm;codecs=opus";
        } else if (MediaRecorder.isTypeSupported("audio/webm")) {
            mimeType = "audio/webm";
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
            mimeType = "audio/mp4";
        }

        mediaRecorder = mimeType
            ? new MediaRecorder(voiceStream, { mimeType })
            : new MediaRecorder(voiceStream);

        mediaRecorder.ondataavailable = function(event) {

            if (event.data.size > 0) {
                audioChunks.push(event.data);
            }

        };

        mediaRecorder.onstop = async function() {

            const audioBlob = new Blob(audioChunks, {
                type: mediaRecorder.mimeType || "audio/webm"
            });

            if (voiceStream) {
                voiceStream.getTracks().forEach(track => track.stop());
                voiceStream = null;
            }

            isListening = false;

            updateVoiceButtons(false);

            if (voiceStatusMessage) {
    voiceStatusMessage.remove();
    voiceStatusMessage = null;
}

            await sendVoiceToAI(audioBlob);

        };

        mediaRecorder.onerror = function(event) {

            console.error("Recording error:", event);

            stopVoice();

        };

        mediaRecorder.start();
        voiceStatusMessage = addMessage(
    "🎤 Listening to your voice...",
    "ai"
);

voiceStatusMessage.classList.add("loading");

        isListening = true;

        updateVoiceButtons(true);

    } catch (error) {

        console.error("Microphone error:", error);

        alert("Please allow microphone permission in your browser.");

        if (voiceStream) {
            voiceStream.getTracks().forEach(track => track.stop());
            voiceStream = null;
        }

    }

}


// ==========================================
// UPDATE VOICE BUTTONS
// ==========================================

function updateVoiceButtons(listening) {

    const micButton = document.getElementById("micButton");
    const stopButton = document.getElementById("stopVoiceButton");

    if (!micButton || !stopButton) return;

    micButton.style.display = listening ? "none" : "block";
    stopButton.style.display = listening ? "block" : "none";

    // Add or remove listening animation
    micButton.classList.toggle("listening", listening);

    // Update microphone tooltip
    micButton.title = listening
        ? "Listening... Click stop to finish"
        : "Speak in any language";

}


// ==========================================
// STOP RECORDING
// ==========================================

function stopVoice() {

    if (mediaRecorder &&
        mediaRecorder.state === "recording") {

        mediaRecorder.stop();

    }

    isListening = false;

    updateVoiceButtons(false);

}


// ==========================================
// SEND AUDIO TO BACKEND
// ==========================================

async function sendVoiceToAI(audioBlob) {

    try {

        if (!audioBlob || audioBlob.size === 0) {
            throw new Error("No audio was recorded.");
        }

        if (audioBlob.size > 5 * 1024 * 1024) {
            throw new Error("Recording is too large. Please record a shorter message.");
        }

        const reader = new FileReader();

        const audioData = await new Promise((resolve, reject) => {

            reader.onload = function() {
                resolve(reader.result.split(",")[1]);
            };

            reader.onerror = reject;

            reader.readAsDataURL(audioBlob);

        });

        // Create chat if needed
        if (!currentChatId) {
            newChat();
        }

        const chat = conversations.find(
            item => item.id === currentChatId
        );

        if (!chat) return;

        document.getElementById("welcomeSection").style.display = "none";

      const loadingMessage = document.createElement("div");

loadingMessage.className = "chat-message ai-message loading";

loadingMessage.innerHTML = `
    <div class="typing-indicator">
        <span class="typing-icon"></span>
        <span class="typing-text">
            Smart Farmer AI is understanding your voice
        </span>
        <div class="typing-dots">
            <span></span>
            <span></span>
            <span></span>
        </div>
    </div>
`;

document.getElementById("messagesContainer")
    .appendChild(loadingMessage);

        const response = await fetch(
            "http://localhost:5000/api/ai-voice",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({

                    audio: {
                        mimeType: audioBlob.type || "audio/webm",
                        data: audioData
                    },

                   messages: chat.messages.map(message => ({
    role: message.sender === "user"
        ? "user"
        : "assistant",
    content: message.text
})),

weather: getWeatherContext()

                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.message || "Voice request failed."
            );
        }

        if (!data.reply || !data.transcript) {
            throw new Error("The AI returned an incomplete voice response.");
        }

        loadingMessage.remove();

        // Display recognized speech
        addMessage(data.transcript, "user");

        chat.messages.push({
            text: data.transcript,
            sender: "user"
        });

        // Display AI response
        addMessage(data.reply, "ai");

        chat.messages.push({
            text: data.reply,
            sender: "ai"
        });

        // Set title from first voice message
        if (chat.title === "New Chat") {
            chat.title = data.transcript.substring(0, 30);
        }

        saveConversations();

        displayHistory();

        // Speak response using an available browser voice
        speakText(data.reply, data.language);

    } catch (error) {

        console.error("Voice AI error:", error);

        addMessage(
            "Sorry! I couldn't process your voice. Please try again.",
            "ai"
        );

        alert(error.message);

    } finally {

        if (voiceStream) {
            voiceStream.getTracks().forEach(track => track.stop());
            voiceStream = null;
        }

        isListening = false;

        updateVoiceButtons(false);

    }

}


// ==========================================
// MULTILINGUAL TEXT TO SPEECH
// ==========================================

function speakText(text, languageCode = null) {

    if (!("speechSynthesis" in window)) {
        return;
    }

    window.speechSynthesis.cancel();

    const stopButton = document.getElementById("stopSpeakingButton");

    if (stopButton) {
        stopButton.style.display = "none";
    }

    const cleanText = String(text)
        .replace(/[#*`]/g, "")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\n+/g, " ")
        .trim();

    if (!cleanText) return;

    const speech = new SpeechSynthesisUtterance(cleanText);

    const detectedLanguage = languageCode || detectTextLanguage(cleanText);

    speech.lang = detectedLanguage || "en-IN";

    speech.rate = 0.85;
    speech.pitch = 1;
    speech.volume = 1;

    const voices = window.speechSynthesis.getVoices();

    const languagePrefix = speech.lang
        .split("-")[0]
        .toLowerCase();

    const matchingVoice = voices.find(voice =>
        voice.lang.toLowerCase().startsWith(languagePrefix)
    );

    if (matchingVoice) {

        speech.voice = matchingVoice;
        speech.lang = matchingVoice.lang;

        console.log(
            "Selected voice:",
            matchingVoice.name,
            matchingVoice.lang
        );

    } else {

        console.warn(
            "No installed voice available for:",
            speech.lang
        );

    }

    // Show Stop Speaking button when speech starts
    speech.onstart = function () {

        if (stopButton) {
            stopButton.style.display = "inline-block";
        }

    };

    // Hide button when speech finishes
    speech.onend = function () {

        if (stopButton) {
            stopButton.style.display = "none";
        }

    };

    // Hide button if speech encounters an error
    speech.onerror = function () {

        if (stopButton) {
            stopButton.style.display = "none";
        }

    };

    window.speechSynthesis.speak(speech);

}


// ==========================================
// DETECT TEXT LANGUAGE BY SCRIPT
// ==========================================

function detectTextLanguage(text) {

    if (/[\u0C80-\u0CFF]/.test(text)) return "kn-IN";
    if (/[\u0C00-\u0C7F]/.test(text)) return "te-IN";
    if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN";
    if (/[\u0D00-\u0D7F]/.test(text)) return "ml-IN";
    if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
    if (/[\u0980-\u09FF]/.test(text)) return "bn-IN";
    if (/[\u0A00-\u0A7F]/.test(text)) return "pa-IN";
    if (/[\u0A80-\u0AFF]/.test(text)) return "gu-IN";
    if (/[\u0600-\u06FF]/.test(text)) return "ur-IN";

    return "en-IN";

}


// ==========================================
// IMAGE UPLOAD AND PREVIEW
// ==========================================

function previewSelectedImage(event) {

    const file = event.target.files[0];

    if (!file) return;

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
        alert("Please select a JPG, PNG or WEBP image.");
        event.target.value = "";
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        alert("Image size must be less than 5 MB.");
        event.target.value = "";
        return;
    }

    const reader = new FileReader();

    reader.onload = function() {

        selectedImage = {
            mimeType: file.type,
            data: reader.result.split(",")[1],
            preview: reader.result,
            name: file.name
        };

        document.getElementById("imagePreview").src =
            reader.result;

        document.getElementById("imagePreviewContainer").style.display =
            "block";

    };

    reader.onerror = function() {
        alert("Unable to read the image. Please try again.");
    };

    reader.readAsDataURL(file);

}


// ==========================================
// REMOVE SELECTED IMAGE
// ==========================================

function removeSelectedImage() {

    selectedImage = null;

    const imageInput = document.getElementById("imageInput");
    const imagePreview = document.getElementById("imagePreview");
    const previewContainer = document.getElementById(
        "imagePreviewContainer"
    );

    if (imageInput) imageInput.value = "";
    if (imagePreview) imagePreview.src = "";
    if (previewContainer) previewContainer.style.display = "none";

}


// ==========================================
// SAVE CONVERSATIONS
// ==========================================

function saveConversations() {

    try {

        localStorage.setItem(
            chatStorageKey,
            JSON.stringify(conversations)
        );

    } catch (error) {

        console.error("Chat storage error:", error);

    }

}


// ==========================================
// NEW CHAT
// ==========================================

function newChat() {

    currentChatId = Date.now();

   conversations.unshift({
    id: currentChatId,
    title: "New Chat",
    messages: []
});

    saveConversations();

    displayHistory();

    document.getElementById("messagesContainer").innerHTML = "";

    document.getElementById("welcomeSection").style.display = "block";

    document.getElementById("userMessage").value = "";

    removeSelectedImage();

}


// ==========================================
// DISPLAY CHAT HISTORY
// ==========================================

function displayHistory() {

    const history = document.getElementById("chatHistory");

    if (!history) return;

    history.innerHTML = "";

    if (conversations.length === 0) {

        history.innerHTML =
            '<p class="history-empty">Your conversations will appear here.</p>';

        return;

    }

    conversations.forEach(chat => {

        const row = document.createElement("div");

        row.className = "history-row";

        if (chat.id === currentChatId) {
            row.classList.add("active");
        }

        // Open conversation
        const openButton = document.createElement("button");

        openButton.className = "history-item";
        openButton.textContent = chat.title;
        openButton.title = chat.title;
        openButton.onclick = () => openChat(chat.id);

        // Three-dot menu
        const menuButton = document.createElement("button");

        menuButton.className = "history-menu-btn";
        menuButton.textContent = "⋯";
        menuButton.title = "More options";

        // Dropdown
        const dropdown = document.createElement("div");

        dropdown.className = "history-dropdown";

        // Rename
        const renameButton = document.createElement("button");

        renameButton.innerHTML = `
            <span>✏️</span>
            <span>Rename</span>
        `;

        renameButton.onclick = function(event) {

            event.stopPropagation();

            dropdown.classList.remove("show");

            renameChat(chat.id);

        };

        // Delete
        const deleteButton = document.createElement("button");

        deleteButton.className = "delete-option";

        deleteButton.innerHTML = `
            <span>🗑️</span>
            <span>Delete</span>
        `;

        deleteButton.onclick = function(event) {

            event.stopPropagation();

            dropdown.classList.remove("show");

            deleteChat(chat.id);

        };

        dropdown.appendChild(renameButton);
        dropdown.appendChild(deleteButton);

        // Toggle menu
        menuButton.onclick = function(event) {

            event.stopPropagation();

            document.querySelectorAll(".history-dropdown").forEach(menu => {

                if (menu !== dropdown) {
                    menu.classList.remove("show");
                }

            });

            dropdown.classList.toggle("show");

        };

        row.appendChild(openButton);
        row.appendChild(menuButton);
        row.appendChild(dropdown);

        history.appendChild(row);

    });

}


// ==========================================
// RENAME CONVERSATION
// ==========================================

function renameChat(id) {

    const chat = conversations.find(item => item.id === id);

    if (!chat) return;

    const newName = prompt(
        "Enter a new conversation name:",
        chat.title
    );

    if (newName === null) return;

    const trimmedName = newName.trim();

    if (trimmedName === "") {
        alert("Conversation name cannot be empty.");
        return;
    }

    chat.title = trimmedName.substring(0, 50);

    saveConversations();

    displayHistory();

}


// ==========================================
// DELETE CONVERSATION
// ==========================================

function deleteChat(id) {

    const chat = conversations.find(item => item.id === id);

    if (!chat) return;

    const confirmDelete = confirm(
        `Are you sure you want to delete "${chat.title}"?`
    );

    if (!confirmDelete) return;

    conversations = conversations.filter(
        item => item.id !== id
    );

    if (currentChatId === id) {

        currentChatId = null;

        document.getElementById("messagesContainer").innerHTML = "";

        document.getElementById("welcomeSection").style.display = "block";

        document.getElementById("userMessage").value = "";

        removeSelectedImage();

    }

    saveConversations();

    displayHistory();

}


// ==========================================
// OPEN EXISTING CHAT
// ==========================================

function openChat(id) {

    currentChatId = id;

    const chat = conversations.find(item => item.id === id);

    if (!chat) return;

    removeSelectedImage();

    const container = document.getElementById("messagesContainer");

    container.innerHTML = "";

    document.getElementById("welcomeSection").style.display = "none";

    chat.messages.forEach(message => {

        addMessage(message.text, message.sender);

    });

    displayHistory();

    const content = document.querySelector(".chat-content");

    if (content) {
        content.scrollTop = content.scrollHeight;
    }

}


// ==========================================
// SAFE HTML FORMATTING
// ==========================================

function escapeHTML(text) {

    return String(text).replace(/[&<>"']/g, character => {

        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return entities[character];

    });

}


// ==========================================
// FORMAT AI RESPONSE
// ==========================================

function formatAIResponse(text) {

    const lines = escapeHTML(text).split("\n");

    let html = "";

    let listType = null;

    function closeList() {

        if (listType) {

            html += `</${listType}`;

            html += ">";

            listType = null;

        }

    }

    function formatInline(text) {

        return text
            .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.*?)\*/g, "<em>$1</em>")
            .replace(/`(.*?)`/g, "<code>$1</code>");

    }

    lines.forEach(line => {

        line = line.trim();

        if (!line) {

            closeList();

            return;

        }

        if (line.startsWith("### ")) {

            closeList();

            html += `<h3>${formatInline(line.substring(4))}</h3>`;

        } else if (line.startsWith("## ")) {

            closeList();

            html += `<h2>${formatInline(line.substring(3))}</h2>`;

        } else if (line.startsWith("# ")) {

            closeList();

            html += `<h2>${formatInline(line.substring(2))}</h2>`;

        } else if (/^\d+[\.)]\s/.test(line)) {

            if (listType !== "ol") {

                closeList();

                html += "<ol>";

                listType = "ol";

            }

            html += `<li>${formatInline(
                line.replace(/^\d+[\.)]\s/, "")
            )}</li>`;

        } else if (/^[-*•]\s/.test(line)) {

            if (listType !== "ul") {

                closeList();

                html += "<ul>";

                listType = "ul";

            }

            html += `<li>${formatInline(
                line.replace(/^[-*•]\s/, "")
            )}</li>`;

        } else {

            closeList();

            html += `<p>${formatInline(line)}</p>`;

        }

    });

    closeList();

    return html;

}


// ==========================================
// IMAGE SEARCH HELPERS
// ==========================================

function cleanImageSearchText(question) {

    return question
        .replace(/\btamato\b/gi, "tomato")
        .replace(/\btomatto\b/gi, "tomato")
        .replace(/\btomatos\b/gi, "tomatoes")
        .replace(/\bpic\b/gi, "picture")
        .replace(/\bpics\b/gi, "pictures")
        .replace(/\bshow me\b/gi, "")
        .replace(/\bgive me\b/gi, "")
        .replace(/\bfind me\b/gi, "")
        .replace(/\bdisplay\b/gi, "")
        .replace(/\bprovide\b/gi, "")
        .replace(/\bsearch for\b/gi, "")
        .replace(/\bsend me\b/gi, "")
        .replace(/\bget me\b/gi, "")
        .replace(/\bimages?\b/gi, "")
        .replace(/\bphotos?\b/gi, "")
        .replace(/\bpictures?\b/gi, "")
        .replace(/\bphotographs?\b/gi, "")
        .replace(/\bof\b/gi, "")
        .replace(/\bplease\b/gi, "")
        .replace(/\breal life\b/gi, "")
        .replace(/\breal-life\b/gi, "")
        .replace(/\s+/g, " ")
        .trim();

}


// ==========================================
// SEARCH AND DISPLAY RELEVANT IMAGES
// ==========================================

async function displayDiseaseImages(userQuestion) {

    const container = document.getElementById("messagesContainer");

    if (!container) return;

    const searchTopic = cleanImageSearchText(userQuestion);

    if (!searchTopic) {

        addMessage("Please specify what images you want.", "ai");

        return;

    }

    const isBiologicalRequest =
        /\b(biological|biology|cell|anatomy|microscope|histology|diagram|structure)\b/i.test(userQuestion);

    let searchQuery;

    if (isBiologicalRequest) {

        searchQuery = `${searchTopic} biological diagram`;

    } else {

        searchQuery =
            `${searchTopic} photograph plant crop -diagram -illustration -drawing -chart -textbook -painting -map`;

    }

    try {

        const url = new URL(
            "https://commons.wikimedia.org/w/api.php"
        );

        url.search = new URLSearchParams({

            action: "query",
            generator: "search",
            gsrsearch: searchQuery,
            gsrnamespace: "6",
            gsrlimit: "20",
            prop: "imageinfo",
            iiprop: "url",
            iiurlwidth: "500",
            format: "json",
            origin: "*"

        });

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Image search failed.");
        }

        const data = await response.json();

        const pages = Object.values(data.query?.pages || {});

        const blockedWords = isBiologicalRequest
            ? /porn|explicit/i
            : /diagram|illustration|drawing|chart|graph|textbook|painting|map|nervous system|family tree/i;

        const validImages = pages.filter(page => {

            const title = page.title || "";

            const info = page.imageinfo?.[0];

            return (
                info?.thumburl &&
                info?.descriptionurl &&
                !blockedWords.test(title)
            );

        }).slice(0, 4);

        if (validImages.length === 0) {

            addMessage(
                "Sorry, I couldn't find suitable images. Please try another search phrase.",
                "ai"
            );

            return;

        }

        const section = document.createElement("div");

        section.className = "disease-image-results";

        const heading = document.createElement("h3");

        heading.textContent = isBiologicalRequest
            ? "🔬 Biological Reference Images"
            : "📷 Relevant Reference Photographs";

        section.appendChild(heading);

        const grid = document.createElement("div");

        grid.className = "disease-image-grid";

        validImages.forEach(page => {

            const info = page.imageinfo[0];

            const card = document.createElement("div");

            card.className = "disease-image-card";

            const image = document.createElement("img");

            image.src = info.thumburl;

            image.alt = page.title.replace("File:", "");

            image.loading = "lazy";

            image.onerror = function() {
                card.remove();
            };

            const caption = document.createElement("p");

            caption.textContent = page.title.replace("File:", "");

            const source = document.createElement("a");

            source.href = info.descriptionurl;

            source.textContent = "View original image";

            source.target = "_blank";

            source.rel = "noopener noreferrer";

            card.appendChild(image);
            card.appendChild(caption);
            card.appendChild(source);

            grid.appendChild(card);

        });

        section.appendChild(grid);

        const note = document.createElement("small");

        note.textContent = isBiologicalRequest
            ? "Biological reference images. Check the original source for details."
            : "Reference photographs only. They may not show the exact symptoms of your crop.";

        section.appendChild(note);

        container.appendChild(section);

        const content = document.querySelector(".chat-content");

        if (content) {
            content.scrollTop = content.scrollHeight;
        }

    } catch (error) {

        console.error("Image search error:", error);

        addMessage(
            "Unable to load images right now. Please check your internet connection and try again.",
            "ai"
        );

    }

}


// ==========================================
// ADD MESSAGE
// ==========================================

function addMessage(text, sender, imagePreview = null) {

    const container = document.getElementById("messagesContainer");

    const message = document.createElement("div");

    message.className =
        "chat-message " +
        (sender === "user" ? "user-message" : "ai-message");

    if (sender === "user") {

        message.textContent = text;

        if (imagePreview) {

            const image = document.createElement("img");

            image.src = imagePreview;

            image.alt = "Uploaded crop image";

            image.style.display = "block";
            image.style.maxWidth = "220px";
            image.style.maxHeight = "180px";
            image.style.objectFit = "cover";
            image.style.borderRadius = "10px";
            image.style.marginTop = "10px";

            message.appendChild(image);

        }

    } else {

        message.innerHTML = formatAIResponse(text);

    }

    container.appendChild(message);

    const content = document.querySelector(".chat-content");

    if (content) {
        content.scrollTop = content.scrollHeight;
    }

    return message;

}


// ==========================================
// USE SUGGESTION
// ==========================================

function useSuggestion(text) {

    document.getElementById("userMessage").value = text;

    sendMessage();

}


// ==========================================
// CHECK IMAGE REQUEST
// ==========================================

function isDirectImageRequest(text) {

    const hasImageWord =
        /\b(images?|photos?|pictures?|photographs?|pics)\b/i.test(text);

    const hasRequestWord =
        /\b(show|give|display|find|send|get|provide|search|need|want)\b/i.test(text);

    return hasImageWord && hasRequestWord;

}

// ==========================================
// GET LIVE WEATHER INFORMATION
// ==========================================

function getWeatherContext() {
    try {
        const savedWeather = localStorage.getItem("smartFarmerWeather");

        if (!savedWeather) {
            return null;
        }

        return JSON.parse(savedWeather);

    } catch (error) {
        console.error("Unable to read saved weather:", error);
        return null;
    }
}

// ==========================================
// SEND MESSAGE TO GEMINI AI
// ==========================================

async function sendMessage() {

    const input = document.getElementById("userMessage");

    const sendButton = document.querySelector(".send-btn");

    if (!input || !sendButton) return;

    if (input.disabled) return;

    const text = input.value.trim();

    const imageToSend = selectedImage;

    const hasImage = imageToSend !== null;

    if (text === "" && !hasImage) return;

    const messageText = text || (
        hasImage
            ? "Please analyze this crop image. Identify possible diseases, symptoms and safe management steps."
            : ""
    );

    // Create chat if needed
    if (!currentChatId) {

        currentChatId = Date.now();

      conversations.unshift({

    id: currentChatId,
    title: "New Chat",
    messages: []

});

    }

    const chat = conversations.find(
        item => item.id === currentChatId
    );

    if (!chat) return;

    document.getElementById("welcomeSection").style.display = "none";

    // Display user message
    addMessage(
        messageText,
        "user",
        imageToSend ? imageToSend.preview : null
    );

    // Save user message
    chat.messages.push({

        text: messageText,
        sender: "user"

    });

    // Create title
    if (chat.title === "New Chat") {

        chat.title = hasImage && !text
            ? "Crop Image Analysis"
            : messageText.substring(0, 30);

    }

    input.value = "";

    input.disabled = true;

    sendButton.disabled = true;

    saveConversations();

    displayHistory();


    // ======================================
    // DIRECT IMAGE REQUEST
    // ======================================

    if (isDirectImageRequest(messageText) && !hasImage) {

        const reply = "📷 Here are the images you requested:";

        addMessage(reply, "ai");

        chat.messages.push({

            text: reply,
            sender: "ai"

        });

        saveConversations();

        try {

            await displayDiseaseImages(messageText);

        } finally {

            input.disabled = false;

            sendButton.disabled = false;

            input.focus();

        }

        return;

    }


    // ======================================
    // NORMAL GEMINI AI REQUEST
    // ======================================

   const loadingMessage = document.createElement("div");

loadingMessage.className = "chat-message ai-message loading";

loadingMessage.innerHTML = `
    <div class="typing-indicator">
        <span class="typing-icon"></span>
        <span class="typing-text">Smart Farmer AI is thinking</span>
        <div class="typing-dots">
            <span></span>
            <span></span>
            <span></span>
        </div>
    </div>
`;

document.getElementById("messagesContainer")
    .appendChild(loadingMessage);

    try {

        const messages = chat.messages.map(msg => ({

            role: msg.sender === "user" ? "user" : "assistant",

            content: msg.text

        }));

        // Backend will use its system instruction to answer appropriately.
        // Do not add a fixed language selection instruction here.

       const response = await fetch(
    "http://localhost:5000/api/ai-chat",
    {
        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({

            messages: messages,

            image: imageToSend ? {
                mimeType: imageToSend.mimeType,
                data: imageToSend.data
            } : null,

            weather: getWeatherContext()

        })
    }
);

        const data = await response.json();

        if (!response.ok) {

            throw new Error(
                data.message || "AI request failed."
            );

        }

        if (!data.reply) {

            throw new Error("AI returned an empty response.");

        }

        loadingMessage.remove();

        // Display AI response
        addMessage(data.reply, "ai");


        // Save AI response
        chat.messages.push({

            text: data.reply,
            sender: "ai"

        });

        saveConversations();

        // Clear image after successful response
        if (imageToSend && selectedImage === imageToSend) {

            removeSelectedImage();

        }

    } catch (error) {

        loadingMessage.remove();

        addMessage(
            "Sorry! Smart Farmer AI is temporarily unavailable. Please try again.",
            "ai"
        );

        console.error("AI Connection Error:", error);

    } finally {

        input.disabled = false;

        sendButton.disabled = false;

        input.focus();

    }

}


// ==========================================
// ENTER KEY
// ==========================================

function handleEnter(event) {

    if (event.key === "Enter" && !event.shiftKey) {

        event.preventDefault();

        sendMessage();

    }

}


// ==========================================
// SIDEBAR TOGGLE
// ==========================================

function toggleSidebar() {

    document.getElementById("aiSidebar").classList.toggle("show");

}


// ==========================================
// LOAD CHAT HISTORY
// ==========================================

displayHistory();

createVoiceControls();


// ==========================================
// CLOSE CONVERSATION MENUS
// ==========================================

document.addEventListener("click", function() {

    document.querySelectorAll(".history-dropdown").forEach(menu => {

        menu.classList.remove("show");

    });

});


console.log("Smart Farmer AI JavaScript loaded successfully.");

function stopAISpeaking() {
    window.speechSynthesis.cancel();

    document.getElementById("stopSpeakingButton").style.display = "none";
}