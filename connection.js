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
//app.use(cors());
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

//app.use(cors(corsOptions));

/*app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', '*');
    next();
});*/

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
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined // Oculta el stack en producción
    });

});
// end Middleware de manejo de errores

const port = process.env.PORT;

if (process.env.NODE_ENV === 'production') {

    const sslKey = process.env.SSL_KEY;
    const sslCert = process.env.SSL_CRT;

    // Configuración de HTTPS para producción
    const options = {
        key: fs.readFileSync(sslKey),
        cert: fs.readFileSync(sslCert)
    };

    const server = https.createServer(options, app);

    server.listen(port, () => {
        console.log(`Server HTTPS is listening to the port ${port}`);
    }).on('error', (err) => {
        console.error('Failed to start server:', err);
    });

} else {

    // Configuración de HTTP para desarrollo local
    app.listen(port, () => {
        console.log(`Server HTTP is listening to the port ${port}`);
    });

}
