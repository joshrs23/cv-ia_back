const jwt = require('jsonwebtoken');
const secretKey = process.env.JWT_SECRET;
const Users = require('../models/users'); 

async function authenticate(req, res, next) {

    const token = req.header('Authorization');

    if (!token) {
        return res.json({success: false,message: "Missing token",});
    }

    if (!token.startsWith("Bearer ")) {
        return res.json({ success: false, message: "Invalid token format" });
    }

    try {

        const decodedToken = jwt.verify(token.split(' ')[1], secretKey);

        if (!decodedToken || !decodedToken.userId) {
            return res.json({ success: false, message: "Invalid token" });
        }

        const user = await Users.findById(decodedToken.userId).select("active");

        if (!user) {
            return res.json({ success: false, message: "User not found." });
        }

        if (!user.active) {
            return res.json({ success: false, message: "User account is not active." });
        }

        req.user = decodedToken;
        
        next();

    } catch (error) {

        console.error("Error en authenticate:", error);
        return res.json({success: false,message: "Token expired or invalid",});

    }
}

module.exports = authenticate;