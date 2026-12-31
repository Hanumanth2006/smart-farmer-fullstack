// ==========================================
// SMART FARMER - BACKEND SERVER
// ==========================================

// Load environment variables
require("dotenv").config();

// Import packages
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const Crop = require("./models/Crop");
const jwt = require("jsonwebtoken");
const { rateLimit } = require("express-rate-limit");

// Create Express application
const app = express();
// ==========================================
// JWT AUTHENTICATION + MONGODB USER VERIFICATION
// ==========================================

async function authenticateToken(req, res, next) {

    try {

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

        // Verify JWT token
        let decoded;

        try {

            decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

        } catch (error) {

            return res.status(403).json({
                message: "Invalid or expired authentication token."
            });

        }

        // Verify token contains a valid user ID and role
        if (!decoded.sub || !decoded.role) {
            return res.status(403).json({
                message: "Invalid authentication token."
            });
        }

        // Check whether user still exists in MongoDB
        const user = await User.findById(decoded.sub)
            .select("accountType");

        if (!user) {
            return res.status(401).json({
                message: "Account no longer exists. Please login again."
            });
        }

        // Verify account role against MongoDB
        if (user.accountType !== decoded.role) {
            return res.status(403).json({
                message: "Account permissions have changed. Please login again."
            });
        }

        // Authentication successful
        req.user = decoded;

        next();

    } catch (error) {

        console.error("Authentication error:", error);

        return res.status(500).json({
            message: "Authentication failed due to a server error."
        });

    }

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
// ADMIN JWT AUTHENTICATION
// ==========================================

function verifyAdmin(req, res, next) {

    authenticateToken(req, res, () => {

        if (req.user.role !== "admin") {

            return res.status(403).json({
                message: "Admin access denied."
            });

        }

        next();

    });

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

app.get("/api/crops", async (req, res) => {
    try {
        // Get farmer-uploaded crops from MongoDB
        const farmerCropRecords = await Crop.find()
            .populate("farmerId", "name location")
            .lean();

        // Format farmer crop details for the frontend
        const formattedFarmerCrops = farmerCropRecords.map(crop => ({
            _id: crop._id,
            name: crop.name,
            category: crop.category,
            icon: crop.icon,
            price: crop.price,
            quantity: crop.quantity,
            market: crop.market,
            location: crop.location || crop.farmerId?.location || "India",
            farmer: crop.farmerId?.name || "Farmer"
        }));

        // Combine predefined crops and farmer-uploaded crops
        res.json([...crops, ...formattedFarmerCrops]);

    } catch (error) {
        console.error("Error fetching crops:", error);

        res.status(500).json({
            message: "Unable to load crops."
        });
    }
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

// ==========================================
// INDIVIDUAL ACCOUNT LOGIN RATE LIMITER
// ==========================================

const loginLimiter = rateLimit({

    windowMs: 15 * 60 * 1000, // 15 minutes

    limit: 5, // Maximum 5 failed attempts per account

    keyGenerator: (req) => {

        const email = (req.body.email || "")
            .trim()
            .toLowerCase();

        const accountType = (req.body.accountType || "")
            .trim()
            .toLowerCase();

        // Each email + account type gets its own limit
        return `${accountType}:${email}`;

    },

    standardHeaders: true,

    legacyHeaders: false,

    skipSuccessfulRequests: true,

    message: {
        message: "Too many failed login attempts. This account is temporarily locked. Please try again after 15 minutes."
    }

});
// USER LOGIN
app.post("/api/login", loginLimiter, async (req, res) => {

    try {

        const { email, password, accountType } = req.body;

        if (!email || !password || !accountType) {
            return res.status(400).json({
                message: "Please enter all login details."
            });
        }

      // ==========================================
// ADMIN LOGIN - MONGODB + JWT
// ==========================================

if (accountType === "admin") {

    if (!process.env.JWT_SECRET) {
        return res.status(500).json({
            message: "Authentication configuration error."
        });
    }

    const adminUser = await User.findOne({
        email: email.trim().toLowerCase(),
        accountType: "admin"
    });

    console.log("ADMIN LOGIN DEBUG:", {
    adminFound: Boolean(adminUser),
    enteredEmail: email.trim().toLowerCase(),
    databaseName: mongoose.connection.name
});

    if (!adminUser) {
        return res.status(401).json({
            message: "Invalid admin credentials."
        });
    }

    const passwordMatches = await bcrypt.compare(
        password,
        adminUser.passwordHash
    );
    console.log("ADMIN PASSWORD VALID:", isPasswordValid);

    if (!passwordMatches) {
        return res.status(401).json({
            message: "Invalid admin credentials."
        });
    }

    const token = jwt.sign(
        {
            sub: adminUser._id.toString(),
            role: "admin"
        },
        process.env.JWT_SECRET,
        {
            expiresIn: "15m"
        }
    );

    addAdminActivity(
        "Admin Login",
        "Administrator logged into Smart Farmer"
    );

    return res.json({
        message: "Admin login successful!",
        token,
        user: {
            id: adminUser._id,
            name: adminUser.name,
            email: adminUser.email,
            accountType: "admin"
        }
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

app.put("/api/profile", authenticateToken, async (req, res) => {

    try {

        const { name, phone, location } = req.body;

        // Validate name
        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                message: "Please enter a valid name."
            });
        }

        // Update only the logged-in user's profile
        const updatedUser = await User.findByIdAndUpdate(
            req.user.sub,
            {
                $set: {
                    name: name.trim(),
                    phone: typeof phone === "string" ? phone.trim() : "",
                    location: typeof location === "string" ? location.trim() : ""
                }
            },
            {
                new: true,
                runValidators: true
            }
        ).select("-passwordHash");

        if (!updatedUser) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        res.json({
            message: "Profile updated successfully! 🌾",
            user: updatedUser
        });

    } catch (error) {

        console.error("Profile update error:", error);

        res.status(500).json({
            message: "Unable to update profile."
        });

    }

});


// ==========================================
// ADMIN - GET ALL USERS
// ==========================================

app.get("/api/admin/users", verifyAdmin, async (req, res) => {

    try {

        const allUsers = await User.find()
            .select("-passwordHash")
            .lean();

        res.json(allUsers);

    } catch (error) {

        console.error("Admin users fetch error:", error);

        res.status(500).json({
            message: "Unable to fetch users."
        });

    }

});


// ==========================================
// ADMIN - GET ALL FARMER CROPS
// ==========================================

app.get("/api/admin/crops", verifyAdmin, async (req, res) => {

    try {

        const allCrops = await Crop.find()
            .populate("farmerId", "name email location")
            .lean();

        const formattedCrops = allCrops.map(crop => ({
            ...crop,
            farmerName: crop.farmerId?.name || "Unknown Farmer",
            farmerEmail: crop.farmerId?.email || "",
            farmerLocation: crop.farmerId?.location || ""
        }));

        res.json(formattedCrops);

    } catch (error) {

        console.error("Admin crops fetch error:", error);

        res.status(500).json({
            message: "Unable to fetch farmer crops."
        });

    }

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
    async (req, res) => {

        try {

            const { name, farmerEmail } = req.params;

            // Find farmer
            const farmer = await User.findOne({
                email: farmerEmail.trim().toLowerCase(),
                accountType: "farmer"
            });

            if (!farmer) {
                return res.status(404).json({
                    message: "Farmer not found."
                });
            }

            // Delete crop belonging to that farmer
            const deletedCrop = await Crop.findOneAndDelete({
                name: new RegExp(
                    "^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
                    "i"
                ),
                farmerId: farmer._id
            });

            if (!deletedCrop) {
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

        } catch (error) {

            console.error("Admin crop deletion error:", error);

            res.status(500).json({
                message: "Unable to delete crop."
            });

        }

    }
);


// ==========================================
// ADMIN - DELETE USER
// ==========================================

app.delete(
    "/api/admin/users/:email",
    verifyAdmin,
    async (req, res) => {

        try {

            const email = req.params.email.trim().toLowerCase();

            // Find and delete user from MongoDB
            const deletedUser = await User.findOneAndDelete({
                email: email
            });

            if (!deletedUser) {
                return res.status(404).json({
                    message: "User not found."
                });
            }

            // If the deleted user is a farmer,
            // delete all crops belonging to that farmer
            if (deletedUser.accountType === "farmer") {

                await Crop.deleteMany({
                    farmerId: deletedUser._id
                });

            }

            addAdminActivity(
                "User Deleted",
                `Deleted ${deletedUser.accountType}: ${deletedUser.name} (${email})`
            );

            res.json({
                message: "User and associated data deleted successfully!"
            });

        } catch (error) {

            console.error("Admin user deletion error:", error);

            res.status(500).json({
                message: "Unable to delete user."
            });

        }

    }
);

// ==========================================
// ADMIN DASHBOARD STATISTICS
// ==========================================

app.get("/api/admin/stats", verifyAdmin, async (req, res) => {

    try {

        const totalUsers = await User.countDocuments();

        const totalFarmers = await User.countDocuments({
            accountType: "farmer"
        });

        const totalBuyers = await User.countDocuments({
            accountType: "buyer"
        });

        const farmerUploadedCrops = await Crop.countDocuments();

        const totalCrops = crops.length + farmerUploadedCrops;

        res.json({
            totalUsers,
            totalFarmers,
            totalBuyers,
            totalCrops
        });

    } catch (error) {

        console.error("Admin statistics error:", error);

        res.status(500).json({
            message: "Unable to load dashboard statistics."
        });

    }

});

// ==========================================
// ADD FARMER CROP
// ==========================================

app.post("/api/crops", authenticateToken, async (req, res) => {

    try {

        // Only farmers can add crops
        if (req.user.role !== "farmer") {
            return res.status(403).json({
                message: "Only farmers can add crops."
            });
        }

        const {
            name,
            price,
            quantity,
            category,
            location
        } = req.body;

        // Validate required fields
        if (
            !name?.trim() ||
            price === undefined ||
            quantity === undefined ||
            !category?.trim()
        ) {
            return res.status(400).json({
                message: "Please fill all crop details."
            });
        }

        const cropPrice = Number(price);
        const cropQuantity = Number(quantity);

        if (
            !Number.isFinite(cropPrice) ||
            !Number.isFinite(cropQuantity) ||
            cropPrice <= 0 ||
            cropQuantity <= 0
        ) {
            return res.status(400).json({
                message: "Price and quantity must be valid positive numbers."
            });
        }

        // Save crop in MongoDB
        const newCrop = await Crop.create({

            name: name.trim(),

            price: cropPrice,

            quantity: cropQuantity,

            category: category.trim(),

            farmerId: req.user.sub,

            icon: "🌾",

            market: "Local Market",

            location: location?.trim() || "India"

        });

        res.status(201).json({
            message: "🌾 Crop added successfully!",
            crop: newCrop
        });

    } catch (error) {

        console.error("Error adding farmer crop:", error);

        res.status(500).json({
            message: "Unable to add crop. Please try again."
        });

    }

});


// ==========================================
// GET FARMER'S OWN CROPS
// ==========================================

app.get("/api/farmer-crops", authenticateToken, async (req, res) => {

    try {

        // Only farmers can access this route
        if (req.user.role !== "farmer") {
            return res.status(403).json({
                message: "Only farmers can access their crop listings."
            });
        }

        // Fetch only crops belonging to the logged-in farmer
        const myCrops = await Crop.find({
            farmerId: req.user.sub
        }).lean();

        res.json(myCrops);

    } catch (error) {

        console.error("Error fetching farmer crops:", error);

        res.status(500).json({
            message: "Unable to fetch your crops."
        });

    }

});

// ==========================================
// UPDATE FARMER CROP
// ==========================================

app.put("/api/crops/:name", authenticateToken, async (req, res) => {

    try {

        // Only farmers can update crops
        if (req.user.role !== "farmer") {
            return res.status(403).json({
                message: "Only farmers can update crops."
            });
        }

        const cropName = req.params.name;

        const { price, quantity } = req.body;

        const cropPrice = Number(price);
        const cropQuantity = Number(quantity);

        // Validate input
        if (
            !Number.isFinite(cropPrice) ||
            !Number.isFinite(cropQuantity) ||
            cropPrice <= 0 ||
            cropQuantity <= 0
        ) {
            return res.status(400).json({
                message: "Please enter valid price and quantity."
            });
        }

        // Find crop belonging to the logged-in farmer
        const crop = await Crop.findOne({
            name: new RegExp(
                "^" + cropName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
                "i"
            ),
            farmerId: req.user.sub
        });

        if (!crop) {
            return res.status(404).json({
                message: "Crop not found."
            });
        }

        crop.price = cropPrice;
        crop.quantity = cropQuantity;

        await crop.save();

        res.json({
            message: "🌾 Crop updated successfully!"
        });

    } catch (error) {

        console.error("Error updating farmer crop:", error);

        res.status(500).json({
            message: "Unable to update crop."
        });

    }

});


// ==========================================
// DELETE FARMER CROP
// ==========================================

app.delete("/api/crops/:name", authenticateToken, async (req, res) => {

    try {

        // Only farmers can delete crops
        if (req.user.role !== "farmer") {
            return res.status(403).json({
                message: "Only farmers can delete crops."
            });
        }

        const cropName = req.params.name;

        // Find and delete only the logged-in farmer's crop
        const deletedCrop = await Crop.findOneAndDelete({
            name: new RegExp(
                "^" + cropName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
                "i"
            ),
            farmerId: req.user.sub
        });

        if (!deletedCrop) {
            return res.status(404).json({
                message: "Crop not found."
            });
        }

        res.json({
            message: "🌾 Crop removed successfully!"
        });

    } catch (error) {

        console.error("Error deleting farmer crop:", error);

        res.status(500).json({
            message: "Unable to delete crop."
        });

    }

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