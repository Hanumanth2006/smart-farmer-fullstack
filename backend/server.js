// ==========================================
// SMART FARMER - BACKEND SERVER
// ==========================================

// Load environment variables
require("dotenv").config();

// Import packages
const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const jwt = require("jsonwebtoken");

// Create Express application
const app = express();
// JWT AUTHENTICATION MIDDLEWARE
function authenticateToken(req, res, next) {

    const authHeader = req.headers["authorization"];

    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
        return res.status(401).json({
            message: "Access denied. Please login first."
        });
    }

    if (!process.env.JWT_SECRET) {
        return res.status(500).json({
            message: "Authentication configuration error."
        });
    }

    jwt.verify(token, process.env.JWT_SECRET, (error, decoded) => {

        if (error) {
            return res.status(403).json({
                message: "Invalid or expired authentication token."
            });
        }

        req.user = decoded;

        next();
    });
}
const PORT = 5000;

// MongoDB Connection
mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
        console.log("MongoDB connected successfully! 🌾");
        console.log("Connected database:", mongoose.connection.name);
    })
  .catch((error) => {
    console.error("\n========== MONGODB CONNECTION ERROR ==========");

    console.error("Error name:", error.name);
    console.error("Error message:", error.message);

    if (error.reason && error.reason.servers) {
        for (const [address, server] of error.reason.servers) {
            console.error("\nServer:", address);

            if (server.error) {
                console.error("Server error:", server.error.message);
                console.error("Error code:", server.error.code);
            }
        }
    }

    console.error("\n==============================================");
});
// Import crops
const crops = require("./crops");

// Gemini AI setup
const geminiAI = import("@google/genai").then(({ GoogleGenAI }) => {

    if (!process.env.GEMINI_API_KEY) {
        throw new Error("GEMINI_API_KEY is missing from .env file");
    }

    return new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY
    });
});


// ==========================================
// MIDDLEWARE
// ==========================================

app.use(express.json({ limit: "8mb" }));

app.use((req, res, next) => {

    res.header("Access-Control-Allow-Origin", "*");

    res.header(
        "Access-Control-Allow-Headers",
        "Origin, X-Requested-With, Content-Type, Accept, Authorization"
    );

    res.header(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, DELETE, OPTIONS"
    );

    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }

    next();
});


// ==========================================
// DATA STORAGE
// ==========================================

let users = [];
let farmerCrops = [];
let adminActivityLogs = [];

const admin = {
    name: "Smart Farmer Admin",
    email: "admin@smartfarmer.com",
    password: "Admin@123"
};

const adminTokens = new Set();

// ==========================================
// FORMAT WEATHER INFORMATION FOR AI
// ==========================================
function buildWeatherContext(weather) {
    if (!weather || typeof weather !== "object") {
        return "Weather information is not currently available.";
    }

    const forecastText = Array.isArray(weather.forecast)
        ? weather.forecast.map(day =>
            `${day.date}: ${day.condition}, High ${day.maxTemperature}°C, Low ${day.minTemperature}°C, Rainfall ${day.rainfall} mm`
        ).join("\n")
        : String(weather.forecast || "Not available");

    return `
WEATHER INFORMATION PROVIDED BY SMART FARMER:

Location: ${String(weather.location || "Unknown")}
Temperature: ${String(weather.temperature || "Unknown")}
Condition: ${String(weather.condition || "Unknown")}
Humidity: ${String(weather.humidity || "Unknown")}
Wind: ${String(weather.wind || "Unknown")}
Rainfall: ${String(weather.rainfall || "Unknown")}

5-DAY FORECAST:
${forecastText.slice(0, 2000)}

Use this weather information when answering farming questions.
Give irrigation and crop-care advice based on the available weather.
Do not invent weather conditions or forecasts.
If weather information is unavailable, clearly say so.
`;
}
// ==========================================
// ADMIN ACTIVITY
// ==========================================

function addAdminActivity(action, details) {

    adminActivityLogs.unshift({
        action,
        details,
        date: new Date().toLocaleString("en-IN")
    });

    adminActivityLogs = adminActivityLogs.slice(0, 100);
}


// ==========================================
// ADMIN AUTHENTICATION
// ==========================================

function verifyAdmin(req, res, next) {

    const token = req.headers.authorization;

    if (!token || !token.startsWith("Bearer ")) {

        return res.status(403).json({
            message: "Admin access denied."
        });
    }

    const actualToken = token.split(" ")[1];

    if (!adminTokens.has(actualToken)) {

        return res.status(403).json({
            message: "Invalid Admin token."
        });
    }

    next();
}


// ==========================================
// HOME ROUTE
// ==========================================

app.get("/", (req, res) => {

    res.send("Smart Farmer Backend is Running 🌾");
});


// ==========================================
// TEST API
// ==========================================

app.get("/api/test", (req, res) => {

    res.json({
        message: "Smart Farmer Backend is Connected! 🌾"
    });
});


// ==========================================
// GET ALL CROPS
// ==========================================

app.get("/api/crops", (req, res) => {

    res.json([...crops, ...farmerCrops]);
});


// USER REGISTRATION
app.post("/api/register", async (req, res) => {

    try {
        console.log("Registration route reached!");
        const {
            name,
            email,
            phone,
            location,
            password,
            accountType
        } = req.body;

        // Validate required fields
        if (
            !name?.trim() ||
            !email?.trim() ||
            !password ||
            !accountType
        ) {
            return res.status(400).json({
                message: "Please fill all required details."
            });
        }

        // Validate account type
        if (!["farmer", "buyer"].includes(accountType)) {
            return res.status(400).json({
                message: "Invalid account type."
            });
        }

        // Validate password
        if (typeof password !== "string" || password.length < 8) {
            return res.status(400).json({
                message: "Password must contain at least 8 characters."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // Check existing user in MongoDB
        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(400).json({
                message: "Email already registered. Please login."
            });
        }

        // Securely hash password
        const passwordHash = await bcrypt.hash(password, 12);

        // Save user in MongoDB
        await User.create({
            name: name.trim(),
            email: normalizedEmail,
            phone: phone || "",
            location: location || "",
            passwordHash,
            accountType
        });

        res.status(201).json({
            message: "Registration successful! 🌾"
        });
        console.log("New user saved in MongoDB!");

    } catch (error) {

        if (error.code === 11000) {
            return res.status(400).json({
                message: "Email already registered. Please login."
            });
        }

        console.error("Registration error:", error);

        res.status(500).json({
            message: "Registration failed. Please try again."
        });
    }
});

// USER LOGIN
app.post("/api/login", async (req, res) => {

    try {

        const { email, password, accountType } = req.body;

        if (!email || !password || !accountType) {
            return res.status(400).json({
                message: "Please enter all login details."
            });
        }

        // ADMIN LOGIN - Existing logic preserved for now
        if (accountType === "admin") {

            if (
                email.trim().toLowerCase() === admin.email &&
                password === admin.password
            ) {

                const token = crypto.randomBytes(32).toString("hex");

                adminTokens.add(token);

                addAdminActivity(
                    "Admin Login",
                    "Administrator logged into Smart Farmer"
                );

                return res.json({
                    message: "Admin login successful!",
                    token,
                    user: {
                        name: admin.name,
                        email: admin.email,
                        accountType: "admin"
                    }
                });
            }

            return res.status(401).json({
                message: "Invalid admin credentials."
            });
        }

        // VALIDATE FARMER OR BUYER
        if (!["farmer", "buyer"].includes(accountType)) {
            return res.status(400).json({
                message: "Invalid account type."
            });
        }

        // CHECK JWT SECRET
        if (!process.env.JWT_SECRET) {
            return res.status(500).json({
                message: "Authentication configuration error."
            });
        }

        // FIND USER IN MONGODB
        const user = await User.findOne({
            email: email.trim().toLowerCase(),
            accountType
        });

        if (!user) {
            return res.status(401).json({
                message: "Invalid email, password, or account type."
            });
        }

        // VERIFY PASSWORD
        const passwordMatches = await bcrypt.compare(
            password,
            user.passwordHash
        );

        if (!passwordMatches) {
            return res.status(401).json({
                message: "Invalid email, password, or account type."
            });
        }

        // GENERATE JWT TOKEN
        const token = jwt.sign(
            {
                sub: user._id.toString(),
                role: user.accountType
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "15m"
            }
        );

        // SUCCESSFUL LOGIN
        return res.json({

            message: "Login successful! 🌾",

            token,

            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone,
                location: user.location,
                accountType: user.accountType
            }

        });

    } catch (error) {

        console.error("Login error:", error);

        res.status(500).json({
            message: "Login failed. Please try again."
        });

    }

});


// ==========================================
// UPDATE PROFILE
// ==========================================

app.put("/api/profile", (req, res) => {

    const { email, name, phone, location } = req.body;

    const user = users.find(u => u.email === email);

    if (!user) {

        return res.status(404).json({
            message: "User not found."
        });
    }

    user.name = name;
    user.phone = phone;
    user.location = location;

    res.json({
        message: "Profile updated successfully! 🌾"
    });
});


// ==========================================
// ADMIN - GET ALL USERS
// ==========================================

app.get("/api/admin/users", verifyAdmin, (req, res) => {

    const allUsers = users.map(user => ({
        name: user.name,
        email: user.email,
        phone: user.phone,
        location: user.location,
        accountType: user.accountType
    }));

    res.json(allUsers);
});


// ==========================================
// ADMIN - GET ALL FARMER CROPS
// ==========================================

app.get("/api/admin/crops", verifyAdmin, (req, res) => {

    res.json(farmerCrops);
});


// ==========================================
// ADMIN - ACTIVITY LOGS
// ==========================================

app.get("/api/admin/activity", verifyAdmin, (req, res) => {

    res.json(adminActivityLogs);
});


// ==========================================
// ADMIN - DELETE FARMER CROP
// ==========================================

app.delete(
    "/api/admin/crops/:name/:farmerEmail",
    verifyAdmin,
    (req, res) => {

        const { name, farmerEmail } = req.params;

        const originalLength = farmerCrops.length;

        farmerCrops = farmerCrops.filter(
            crop =>
                !(
                    crop.name === name &&
                    crop.farmerEmail === farmerEmail
                )
        );

        if (farmerCrops.length === originalLength) {

            return res.status(404).json({
                message: "Crop not found."
            });
        }

        addAdminActivity(
            "Crop Deleted",
            `Deleted crop: ${name} by farmer: ${farmerEmail}`
        );

        res.json({
            message: "Crop deleted successfully!"
        });
    }
);


// ==========================================
// ADMIN - DELETE USER
// ==========================================

app.delete("/api/admin/users/:email", verifyAdmin, (req, res) => {

    const email = req.params.email;

    const userIndex = users.findIndex(
        user => user.email === email
    );

    if (userIndex === -1) {

        return res.status(404).json({
            message: "User not found."
        });
    }

    const deletedUser = users[userIndex];

    users.splice(userIndex, 1);

    addAdminActivity(
        "User Deleted",
        `Deleted ${deletedUser.accountType}: ${deletedUser.name} (${email})`
    );

    if (deletedUser.accountType === "farmer") {

        farmerCrops = farmerCrops.filter(
            crop => crop.farmerEmail !== email
        );
    }

    res.json({
        message: "User deleted successfully!"
    });
});


// ==========================================
// ADMIN DASHBOARD STATISTICS
// ==========================================

app.get("/api/admin/stats", verifyAdmin, (req, res) => {

    const totalUsers = users.length;

    const totalFarmers = users.filter(
        user => user.accountType === "farmer"
    ).length;

    const totalBuyers = users.filter(
        user => user.accountType === "buyer"
    ).length;

    const totalCrops = crops.length + farmerCrops.length;

    res.json({
        totalUsers,
        totalFarmers,
        totalBuyers,
        totalCrops
    });
});


// ==========================================
// ADD FARMER CROP
// ==========================================

app.post("/api/crops", (req, res) => {

    const {
        name,
        price,
        quantity,
        category,
        farmerEmail
    } = req.body;

    if (!name || !price || !quantity || !category) {

        return res.status(400).json({
            message: "Please fill all crop details."
        });
    }

    farmerCrops.push({
        name,
        farmerEmail,
        price: Number(price),
        quantity: Number(quantity),
        category,
        icon: "🌾",
        market: "Local Market",
        location: "India",
        farmer: "Farmer"
    });

    res.json({
        message: "🌾 Crop added successfully!"
    });
});


// ==========================================
// GET FARMER CROPS
// ==========================================

app.get("/api/farmer-crops", (req, res) => {

    const farmerEmail = req.query.email;

    const myCrops = farmerCrops.filter(
        crop => crop.farmerEmail === farmerEmail
    );

    res.json(myCrops);
});


// ==========================================
// UPDATE FARMER CROP
// ==========================================

app.put("/api/crops/:name", (req, res) => {

    const cropName = req.params.name;
    const farmerEmail = req.query.email;

    const { price, quantity } = req.body;

    const crop = farmerCrops.find(
        crop =>
            crop.name.trim().toLowerCase() ===
                cropName.trim().toLowerCase() &&
            crop.farmerEmail === farmerEmail
    );

    if (!crop) {

        return res.status(404).json({
            message: "Crop not found."
        });
    }

    crop.price = Number(price);
    crop.quantity = Number(quantity);

    res.json({
        message: "🌾 Crop updated successfully!"
    });
});


// ==========================================
// DELETE FARMER CROP
// ==========================================

app.delete("/api/crops/:name", (req, res) => {

    const cropName = req.params.name;
    const farmerEmail = req.query.email;

    const oldLength = farmerCrops.length;

    farmerCrops = farmerCrops.filter(
        crop =>
            !(
                crop.name === cropName &&
                crop.farmerEmail === farmerEmail
            )
    );

    if (farmerCrops.length === oldLength) {

        return res.status(404).json({
            message: "Crop not found."
        });
    }

    res.json({
        message: "🌾 Crop removed successfully!"
    });
});


// ==========================================
// SMART FARMER AI - GEMINI API
// TEXT + CROP IMAGE ANALYSIS
// ==========================================

app.post("/api/ai-chat", async (req, res) => {

    try {

       const { messages, image, weather } = req.body;

const weatherContext = buildWeatherContext(weather);

        if (!Array.isArray(messages) || messages.length === 0) {

            return res.status(400).json({
                message: "Please enter a message."
            });
        }

        const validMessages = messages
            .filter(msg =>
                ["user", "assistant"].includes(msg.role) &&
                typeof msg.content === "string" &&
                msg.content.trim() !== ""
            )
            .slice(-12);

        if (validMessages.length === 0) {

            return res.status(400).json({
                message: "Invalid messages."
            });
        }

        // Prepare Gemini conversation
        const contents = validMessages.map(msg => ({
            role: msg.role === "assistant" ? "model" : "user",
            parts: [
                { text: msg.content }
            ]
        }));


        // ==================================
        // CROP IMAGE VALIDATION
        // ==================================

        if (image) {

            const allowedTypes = [
                "image/jpeg",
                "image/png",
                "image/webp"
            ];

            if (
                !allowedTypes.includes(image.mimeType) ||
                typeof image.data !== "string" ||
                !/^[A-Za-z0-9+/]*={0,2}$/.test(image.data)
            ) {

                return res.status(400).json({
                    message: "Invalid image format or image data."
                });
            }

            const imageBuffer = Buffer.from(
                image.data,
                "base64"
            );

            if (imageBuffer.length > 5 * 1024 * 1024) {

                return res.status(400).json({
                    message: "Image must be smaller than 5 MB."
                });
            }

            const lastUserMessage = [...contents]
                .reverse()
                .find(msg => msg.role === "user");

            if (lastUserMessage) {

                lastUserMessage.parts.push({

                    inlineData: {
                        mimeType: image.mimeType,
                        data: image.data
                    }

                });
            }
        }


        // ==================================
        // GEMINI AI CONNECTION
        // ==================================

        const ai = await geminiAI;

        let response = null;

        for (let attempt = 1; attempt <= 3; attempt++) {

            try {

                response = await ai.models.generateContent({

                    model: "gemini-3.5-flash-lite",

                    contents: contents,

                    config: {

                        systemInstruction: `

                            You are Smart Farmer AI.

                            You are an agricultural assistant.

                              ${weatherContext}

    WEATHER-BASED FARMING GUIDANCE:

    1. Use the supplied weather information when answering
       weather-related questions.

    2. Give irrigation suggestions based on rainfall,
       temperature and crop requirements.

    3. Explain how rain and wind may affect pesticide
       and fertilizer applications.

    4. Suggest suitable crop protection measures
       during extreme weather.

    5. Consider the 5-day forecast when suggesting
       farming activities.

    6. Never assume that rainfall or temperature
       will be the same for every location.

    7. If weather data is unavailable, ask the farmer
       to check the weather forecast.

    8. Never recommend pesticide application without
       considering the product label and safety instructions.

                            Help farmers with:

                            1. Agriculture
                            2. Crop production
                            3. Plant diseases
                            4. Seeds and fertilizers
                            5. Crop protection
                            6. Farming technology
                            7. Irrigation
                            8. Soil management

                            IMAGE ANALYSIS:

                            When a farmer uploads a crop image:

                            1. Examine the image carefully.
                            2. Identify the crop if possible.
                            3. Identify possible plant diseases.
                            4. Explain visible symptoms.
                            5. Explain possible causes.
                            6. Suggest prevention methods.
                            7. Suggest appropriate treatment options.

                            IMPORTANT:

                            - Never claim a disease is confirmed
                              from an image alone.
                            - If the image is unclear, say so.
                            - Do not invent chemical product names.
                            - Recommend only crop-specific,
                              locally registered and label-approved treatments.
                            - Explain safety precautions.
                            - Tell farmers to follow the product label.
                            - Recommend consulting a local agriculture expert
                              for serious or uncertain diseases.

                            GENERAL RULES:

                            - Use simple English.
                            - Give clear explanations.
                            - Use headings and numbered steps.
                            - Never invent live market prices.
                            - Never claim a product is in stock
                              without verified shop information.

                        `
                    }

                });

                break;

            } catch (error) {

                console.error(
                    `Gemini attempt ${attempt} failed:`,
                    error.message
                );

                const temporaryError = [
                    429, 500, 502, 503, 504
                ].includes(error.status);

                if (!temporaryError || attempt === 3) {
                    throw error;
                }

                console.log(
                    `Retrying Gemini in ${attempt * 3} seconds...`
                );

                await new Promise(resolve =>
                    setTimeout(resolve, attempt * 3000)
                );
            }
        }


        // ==================================
        // SEND AI RESPONSE
        // ==================================

        if (!response || !response.text) {

            throw new Error("Gemini returned an empty response.");
        }

        res.json({
            reply: response.text
        });

    } catch (error) {

        console.error("Gemini AI Error:", error);

        res.status(500).json({
            message: "Smart Farmer AI is temporarily unavailable. Please try again."
        });
    }
});

// ==========================================
// SMART FARMER AI - MULTILINGUAL VOICE API
// ==========================================

app.post("/api/ai-voice", async (req, res) => {

    try {

       const { audio, messages = [], weather } = req.body;

const weatherContext = buildWeatherContext(weather);

        // Validate audio
        if (!audio || !audio.data || !audio.mimeType) {
            return res.status(400).json({
                message: "Audio recording is missing."
            });
        }

        const allowedAudioTypes = [
            "audio/webm",
            "audio/webm;codecs=opus",
            "audio/mp4",
            "audio/mpeg",
            "audio/mp3",
            "audio/wav",
            "audio/ogg"
        ];

        if (!allowedAudioTypes.includes(audio.mimeType)) {
            return res.status(400).json({
                message: "Unsupported audio format."
            });
        }

        // Validate audio size
        const audioSize = Buffer.from(audio.data, "base64").length;

        if (audioSize > 5 * 1024 * 1024) {
            return res.status(400).json({
                message: "Audio must be smaller than 5 MB."
            });
        }

        // Prepare previous conversation
        const previousMessages = messages
            .filter(message =>
                ["user", "assistant"].includes(message.role) &&
                typeof message.content === "string"
            )
            .slice(-10)
            .map(message => ({
                role: message.role === "assistant"
                    ? "model"
                    : "user",

                parts: [
                    {
                        text: message.content
                    }
                ]
            }));

        // Instructions for multilingual voice
       const voiceInstruction = `
You are Smart Farmer AI, an intelligent agricultural assistant.

${weatherContext}

WEATHER-BASED FARMING GUIDANCE:

- Use the supplied weather information for farming suggestions.
- Consider temperature, humidity, wind and rainfall.
- Use the 5-day forecast when relevant.
- Give practical irrigation and crop-protection advice.
- Consider weather conditions before suggesting spraying.
- Never invent weather information.
- If weather data is unavailable, say so.
- Answer in the same language spoken by the user.

Listen carefully to the uploaded audio.

Your tasks:

1. Identify the language spoken by the user automatically.
2. Transcribe the user's speech accurately in its original language.
3. Understand the user's question.
4. Answer in the SAME language spoken by the user, using that language's native script.
5. Give simple, clear and useful agricultural advice.
6. If the user speaks Kannada, answer in natural Kannada script.
7. Do not translate the user's question into English unless requested.
8. Never invent current market prices or agricultural information.

LANGUAGE DETECTION RULES:
- Detect the language from the CURRENT AUDIO, not previous messages.
- Detect the spoken language, regardless of the script used.
- If the user speaks Hindi using English letters (Romanized Hindi), such as "Mera naam Hanumantha hai", classify it as "hi-IN".
- For Hindi speech, always reply in natural Hindi using Devanagari script.
- If the user speaks Kannada, reply in Kannada.
- If the user speaks Telugu, reply in Telugu.
- If the user speaks English, reply in English.
- Previous messages are only for conversation context. Never use their language to decide the current reply language.

SCRIPT RULES:
- Hindi replies MUST use Devanagari script (हिंदी).
- Kannada replies MUST use Kannada script (ಕನ್ನಡ).
- Telugu replies MUST use Telugu script (తెలుగు).
- Tamil replies MUST use Tamil script (தமிழ்).
- English replies MUST use English alphabet.
- Never write Hindi, Kannada, Telugu or Tamil using English letters.

Return ONLY valid JSON in this format:

{
  "transcript": "Exact words spoken by the user",
  "reply": "Your answer in the same language",
  "language": "Detected language code"
}

Language code examples:
Kannada: kn-IN
Hindi: hi-IN
Telugu: te-IN
Tamil: ta-IN
Malayalam: ml-IN
English: en-IN
`;

        // Add audio to Gemini request
        const contents = [

            ...previousMessages,

            {
                role: "user",

                parts: [
                    {
                        inlineData: {
                            mimeType: audio.mimeType,
                            data: audio.data
                        }
                    },
                    {
                        text: voiceInstruction
                    }
                ]
            }

        ];

  // Generate response with automatic retry
const ai = await geminiAI;

let result = null;

for (let attempt = 1; attempt <= 3; attempt++) {

    try {

        result = await ai.models.generateContent({

            model: "gemini-3.5-flash-lite",

            contents: contents,

            config: {
                responseMimeType: "application/json"
            }

        });

        break;

    } catch (error) {

        console.error(
            `Voice Gemini attempt ${attempt} failed:`,
            error.message
        );

        const temporaryError = [
            429, 500, 502, 503, 504
        ].includes(error.status);

        if (!temporaryError || attempt === 3) {
            throw error;
        }

        console.log(
            `Retrying voice API in ${attempt * 3} seconds...`
        );

        await new Promise(resolve =>
            setTimeout(resolve, attempt * 3000)
        );

    }
}

// Read Gemini response
let responseText = result.text;

responseText = responseText
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

const parsedResponse = JSON.parse(responseText);

if (!parsedResponse.transcript || !parsedResponse.reply) {
    throw new Error("Incomplete voice response from Gemini.");
}

// Send response to frontend
res.json({
    transcript: parsedResponse.transcript,
    reply: parsedResponse.reply,
    language: parsedResponse.language || "en-IN"
});

    } catch (error) {

        console.error("Voice API Error:", error);

        res.status(500).json({

            message: "Unable to process your voice. Please try again."

        });

    }

});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, () => {

    console.log(`Server running on http://localhost:${PORT}`);

});