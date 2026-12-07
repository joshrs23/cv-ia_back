const express = require('express');
const cors = require('cors');
const fs = require('fs');
const https = require('https');
const http = require('http');
require('dotenv').config();
require('./models/db');
const { Server } = require('socket.io');

const app = express();
app.set('trust proxy', 1);

const userRoutes = require('./routes/users');
const entryRoutes = require('./routes/entries');
const gptRoutes = require('./routes/gpt');

// Middleware para parsear JSON en solicitudes
app.use(express.json());

const allowedOrigins = [
  'https://my-cv-ai.web.app',
  'https://my-cv-ai.firebaseapp.com'
  // si luego usas dominio propio, agrégalo aquí
];

// Configuración de CORS
const corsOptions = {
    //origin: '*', // Reemplaza con el origen de tu frontend
    origin: function (origin, callback) {
        // Permite requests sin origin (curl/postman) y los de la lista
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Not allowed by CORS: ' + origin));
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    optionsSuccessStatus: 204
};

app.use(cors(corsOptions));

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true, service: 'cv-ai-backend' });
});

//user
app.use('/api/users', userRoutes);
//entry
app.use('/api/entries', entryRoutes);
//gpt
app.use('/api/gpt', gptRoutes);

// Middleware de manejo de errores
app.use((err, req, res, next) => {

    console.error(`[ERROR] ${err.message}`); 

    const statusCode = err.status || 500;

    res.status(statusCode).json({
        success: false,
        message: err.message || 'Internal Server Error',
        stack: undefined // ver errores con err.stack
    });

});
// end Middleware de manejo de errores

const port = process.env.PORT || process.env.EPORT || 8080;

//moving to cloud run
app.listen(port, () => {
    console.log(`Server HTTP is listening to the port ${port}`);
});
