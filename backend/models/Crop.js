const mongoose = require("mongoose");

const cropSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },

        price: {
            type: Number,
            required: true,
            min: 0
        },

        quantity: {
            type: Number,
            required: true,
            min: 0
        },

        category: {
            type: String,
            required: true,
            trim: true
        },

        farmerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        icon: {
            type: String,
            default: "🌾"
        },

        market: {
            type: String,
            default: "Local Market"
        },

        location: {
            type: String,
            default: "India"
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("Crop", cropSchema);