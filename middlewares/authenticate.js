const jwt = require('jsonwebtoken');
const secretKey = process.env.JWT_SECRET;
const Users = require('../models/users'); 
const { resolveFirebaseUser } = require('../utils/firebaseIdentity');

async function authenticate(req, res, next) {

    const token = req.header('Authorization');

    if (!token) {
        return res.status(401).json({success: false,message: "Missing token",});
    }

    if (!token.startsWith("Bearer ")) {
        return res.status(401).json({ success: false, message: "Invalid token format" });
    }

    try {

        const rawToken = token.split(' ')[1];
        let decodedToken;
        try {
            decodedToken = jwt.verify(rawToken, secretKey);
        } catch (error) {
            decodedToken = await resolveFirebaseUser(rawToken);
        }

        if (!decodedToken || !decodedToken.userId) {
            return res.status(401).json({ success: false, message: "Invalid token" });
        }

        if (decodedToken.type && decodedToken.type !== 'access') {
            return res.status(401).json({ success: false, message: "Invalid token type" });
        }

        const user = await Users.findById(decodedToken.userId).select("active");

        if (!user) {
            return res.status(401).json({ success: false, message: "User not found." });
        }

        if (!user.active) {
            return res.status(401).json({ success: false, message: "User account is not active." });
        }

        req.user = decodedToken;
        
        next();

    } catch (error) {

        console.error("Error en authenticate:", error);
        return res.status(401).json({success: false,message: "Token expired or invalid",});

    }
}

module.exports = authenticate;
