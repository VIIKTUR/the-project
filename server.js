require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { GoogleAIFileManager } = require("@google/generative-ai/server");
const { create } = require('youtube-dl-exec');
const axios = require('axios');
const fs = require('fs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('./models/User');
const Analysis = require('./models/Analysis');

const youtubedl = create(path.join(__dirname, 'yt-dlp.exe'));

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey123';

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const fileManager = new GoogleAIFileManager(process.env.GEMINI_API_KEY);

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// MongoDB Connection
(async () => {
    try {
        let uri = process.env.MONGODB_URI;
        if (!uri) {
            console.log('No MONGODB_URI provided, starting in-memory MongoDB...');
            const mongoServer = await MongoMemoryServer.create();
            uri = mongoServer.getUri();
        }
        await mongoose.connect(uri);
        console.log('MongoDB connected successfully at', uri);
    } catch (err) {
        console.error('MongoDB connection error:', err);
    }
})();


// Middleware to verify JWT
const authMiddleware = (req, res, next) => {
    const token = req.header('x-auth-token');
    if (!token) {
        return res.status(401).json({ message: 'No token, authorization denied' });
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded.user;
        next();
    } catch (err) {
        res.status(401).json({ message: 'Token is not valid' });
    }
};

// Routes

// Get Current User
app.get('/api/me', authMiddleware, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('-password');
        res.json(user);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
});

// Get User History
app.get('/api/history', authMiddleware, async (req, res) => {
    try {
        const history = await Analysis.find({ user: req.user.id }).sort({ createdAt: -1 });
        res.json(history);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
});

// Save Analysis History
app.post('/api/history', authMiddleware, async (req, res) => {
    try {
        const { url, platform, credibility, summary } = req.body;

        const newAnalysis = new Analysis({
            user: req.user.id,
            url,
            platform,
            credibility,
            summary
        });

        const analysis = await newAnalysis.save();
        res.json(analysis);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
});

// Sign-up Route
app.post('/api/signup', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Basic validation
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        // Check if user already exists
        let user = await User.findOne({ email });
        if (user) {
            return res.status(400).json({ message: 'User already exists' });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Create new user
        user = new User({
            email,
            password: hashedPassword
        });
        await user.save();

        res.status(201).json({ message: 'User created successfully' });
    } catch (err) {
        console.error('Signup error:', err);
        res.status(500).json({ message: 'Server error during signup' });
    }
});

// Login Route
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Basic validation
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        // Check user exists
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        // Compare passwords
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        // Create JWT payload
        const payload = {
            user: {
                id: user.id
            }
        };

        jwt.sign(
            payload,
            JWT_SECRET,
            { expiresIn: 3600 }, // 1 hour token
            (err, token) => {
                if (err) throw err;
                res.json({ token, message: 'Login successful' });
            }
        );

    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ message: 'Server error during login' });
    }
});

// Analyze Video Route
app.post('/api/analyze', authMiddleware, async (req, res) => {
    const { url } = req.body;
    const timestamp = Date.now();
    const tempDir = path.join(__dirname, 'temp_audio');

    // Ensure folder exists
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);
    const outputBase = path.join(tempDir, `audio_${timestamp}`);

    try {
        console.log("Step 1: Extracting Audio...");
        try {
            // Using absolute path for yt-dlp usually solves "File not found" on Windows
            await youtubedl(url, {
                extractAudio: true,
                audioFormat: 'mp3',
                output: `${outputBase}.%(ext)s`,
                noCheckCertificates: true,
                noWarnings: true,
                // Tells yt-dlp to use your local Node to bypass signature checks
                jsRuntimes: `node:${process.execPath}`
            });
        } catch (e) {
            console.log("Download command finished. Checking folder for output...");
        }

        // Wait for Windows to finalize the file on disk
        await new Promise(r => setTimeout(r, 2000));

        const files = fs.readdirSync(tempDir);
        const downloadedFile = files.find(f => f.startsWith(`audio_${timestamp}`));

        if (!downloadedFile) {
            console.error("Debug - Files found:", files);
            throw new Error("Audio extraction failed. Please check if yt-dlp is working.");
        }

        const actualPath = path.join(tempDir, downloadedFile);
        console.log(`File found: ${downloadedFile}. Proceeding to Gemini...`);

        console.log("Step 2: Transcribing with Gemini...");
        const uploadResult = await fileManager.uploadFile(actualPath, {
            mimeType: "audio/mpeg",
            displayName: "VideoAnalysis",
        });

        const model = genAI.getGenerativeModel({ model: "models/gemini-2.5-flash" });
        const result = await model.generateContent([
            { fileData: { fileUri: uploadResult.file.uri, mimeType: uploadResult.file.mimeType } },
            { text: "Transcribe this audio. If it's Hindi or Malayalam, provide English translation." },
        ]);
        const transcript = result.response.text();

        console.log("Step 3: Ollama Analysis (Summary + Fraud Check)...");
        const analysisPrompt = `
            Analyze the following transcript:

            "${transcript.substring(0, 1000)}"

            Give output STRICTLY in this JSON format:

            {
            "summary": "2-3 line summary here",
            "fraud_score": number from 0 to 100,
            "verdict": "Trustable" OR "Partially Trustable" OR "Fake"
            }

            Rules:
            - fraud_score = 0 means completely safe
            - fraud_score = 100 means definitely fake/scam
            - No extra text, ONLY JSON
            `;

        console.log("Sending prompt to Ollama running locally (Mistral)...");
        const ollamaResponse = await axios.post('http://127.0.0.1:11434/api/generate', {
            model: "mistral",
            prompt: analysisPrompt,
            stream: false,
            format: "json"
        });

        let parsed;
        try {
            parsed = JSON.parse(ollamaResponse.data.response);
        } catch (e) {
            console.error("JSON parsing failed:", ollamaResponse.data.response);
            throw new Error("AI returned invalid format");
        }

        // Cleanup local storage (Commented out to keep audio files for the user)
        // if (fs.existsSync(actualPath)) fs.unlinkSync(actualPath);

        // Determine badge color (No longer needed, taken from parsed JSON)

        // Map results to your existing script.js keys
        res.json({
            summary: parsed.summary,
            fraudScore: parsed.fraud_score,
            verdict: parsed.verdict
        });

        console.log("Success! Results sent to UI.");

    } catch (error) {
        console.error("BACKEND ERROR:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
